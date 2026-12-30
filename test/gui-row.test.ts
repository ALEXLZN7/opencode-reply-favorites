import { expect, test, vi } from "vitest"
import { renderRow } from "../src/gui/row"
import { setLanguage } from "../src/gui/messages"
import { registerPanel } from "../src/gui/panel"
import type { Client } from "../src/gui/client"
import { defaultView } from "../src/gui/view"

setLanguage("zh")

const item = {
  id: "e", projectID: "p", sessionID: "s", messageID: "m", createdAt: Date.now(),
  title: "标题", preview: "预览", pinned: false, color: null, order: 0,
}
const opts = { compact: false, canDrag: false, selected: false, onOpen: vi.fn(), onMenu: vi.fn() }

function hostUI() {
  const node = vi.fn((props: object, children?: unknown[]) => ({ props, children }))
  const ui = {
    col: node, row: node, box: node, text: vi.fn(), icon: vi.fn(), dragItem: vi.fn(),
    button: vi.fn(), iconButton: vi.fn(), markdown: vi.fn(), collapsible: vi.fn(), virtualList: vi.fn(),
  }
  return { ...ui, lib: ui as unknown as UiLibrary }
}

test("regular row shows title, preview, time and both actions without a grip", () => {
  const ui = hostUI()
  renderRow(ui.lib, item, opts)
  expect(ui.text.mock.calls.map(([s]) => s)).toEqual(["标题", "预览", "刚刚"])
  expect(ui.dragItem).not.toHaveBeenCalled()
  expect(ui.iconButton).toHaveBeenCalledTimes(2)
})

test("compact pinned row has a single unwrapped title, pin and optional grip", () => {
  const ui = hostUI()
  renderRow(ui.lib, { ...item, pinned: true }, { ...opts, compact: true, canDrag: true })
  expect(ui.text.mock.calls).toEqual([["标题", expect.objectContaining({ noWrap: true })]])
  expect(ui.icon.mock.calls.map(([id]) => id)).toContain("reply-favorites:pushpin")
  expect(ui.dragItem).toHaveBeenCalledOnce()
})

test("the color dot paints its own swatch, not the corrected title ink", () => {
  const ui = hostUI()
  renderRow(ui.lib, { ...item, color: "yellow" }, { ...opts, titleColor: "#796400", hoverTitleColor: "#5f4e00", dotColor: "#f1da57" })
  expect(ui.box).toHaveBeenCalledWith({ w: 8, h: 8, radius: 4, fill: "#f1da57" })
})

async function openReader(project: boolean, session: boolean) {
  const ui = hostUI()
  const groups = { projects: { p: { name: "项目", alive: project, sessions: { s: { title: "会话", alive: session } } } } }
  const client = {
    list: vi.fn(async () => ({ groups, entries: [item] })),
    get: vi.fn(async () => ({ entry: { ...item, text: "**全文**" } })),
  }
  const AddPanel = vi.fn()
  const CopyText = vi.fn()
  const Connect = vi.fn()
  const ScrollToMessage = vi.fn(() => false)
  const Turns = vi.fn<() => { messageId: string }[]>(() => [])
  const Show = vi.fn()
  let version = 0
  const ctx = {
    AddPanel, AddPopover: vi.fn(), CreateSignal: () => ({ Version: () => version, Fire: () => { version++ } }),
    services: {
      Store: { Value: () => ({ Get: () => defaultView, Version: () => 0 }) },
      Theme: { IsDark: () => true, Resolve: () => "#161616ff" },
      Server: { OnEvent: () => ({ Connect }) }, System: { CopyText },
      Timeline: { ScrollToMessage, Turns }, Toast: { Show },
    },
  }
  registerPanel(ctx as unknown as WindowContext, ui.lib, client as unknown as Client)
  const cache = new Map<string, unknown>()
  const render = () => AddPanel.mock.calls[0][0].render({
    Memo(key: string, revision: string, build: () => unknown) {
      const id = `${key}:${revision}`
      if (!cache.has(id)) cache.set(id, build())
      return cache.get(id)
    },
  })
  render()
  await Promise.resolve()
  render()
  expect(ui.collapsible.mock.calls.map(([p]) => p.title)).toEqual(expect.arrayContaining(["项目", "会话"]))
  const list = ui.virtualList.mock.calls[0][0]
  expect(list.count).toBe(1)
  expect(list.rowKey(0)).toBe("e")
  list.renderRow(0)
  const main = ui.col.mock.calls.map(([p]) => p)
    .find(p => "role" in p && p.role === "button" && (p as { label?: unknown }).label === "标题") as Parameters<UiLibrary["col"]>[0]
  expect(main).toMatchObject({ disabled: !(project && session) })
  if (project && session) await main!.onPress!({} as UiEvent)
  else {
    expect(main!.onPress).toBeUndefined()
    await ui.iconButton.mock.calls.find(([p]) => p.icon === "eye")![0].onPress()
  }
  render()
  expect(client.get).toHaveBeenCalledWith({ entryID: "e" })
  expect(ui.markdown).toHaveBeenCalledWith(expect.objectContaining({ source: "**全文**", selectable: true }))
  const button = (name: string) => ui.button.mock.calls.filter(([p]) => p.text === name).at(-1)![0]
  expect(button("回跳原消息").disabled).toBe(!(project && session))
  return { ui, client, CopyText, button, render, Connect, ScrollToMessage, Turns, Show }
}

test.each([[false, true], [true, false], [true, true]])("group alive %s/%s controls navigation but preserves reading", async (project, session) => {
  const { ui, client, CopyText, button, render } = await openReader(project, session)
  button("复制").onPress()
  expect(CopyText).toHaveBeenCalledWith("**全文**")
  button("返回").onPress()
  render()
  expect(ui.virtualList).toHaveBeenCalledTimes(2)
  ui.collapsible.mock.calls.find(([p]) => p.title === "项目")![0].onToggle({ open: false })
  render()
  expect(ui.virtualList).toHaveBeenCalledTimes(2)
  expect(client.list).toHaveBeenCalledOnce()
})

test("reader copy failure shows a toast instead of throwing out of the button", async () => {
  const { button, CopyText, Show } = await openReader(true, true)
  CopyText.mockImplementationOnce(() => { throw new Error("clipboard unavailable") })
  expect(() => button("复制").onPress()).not.toThrow()
  expect(CopyText).toHaveBeenCalledWith("**全文**")
  expect(Show.mock.calls).toEqual([[{ title: "复制收藏失败" }]])
})

test("RPC deletion stops a pending jump even if Timeline caches the target", async () => {
  vi.useFakeTimers()
  try {
    const h = await openReader(true, true)
    h.button("回跳原消息").onPress()
    expect(h.ScrollToMessage).toHaveBeenCalledOnce()
    h.client.list.mockResolvedValueOnce({
      entries: [item],
      groups: { projects: { p: { name: "项目", alive: true, sessions: { s: { title: "会话", alive: false } } } } },
    })
    h.Connect.mock.calls[0][0]()
    h.render()
    await Promise.resolve()
    h.render()
    expect(h.button("回跳原消息").disabled).toBe(true)
    h.Turns.mockReturnValue([{ messageId: "m" }])
    vi.runAllTimers()
    expect(h.ScrollToMessage).toHaveBeenCalledOnce()
    expect(h.Show.mock.calls).toEqual([[{ title: "无法定位到原消息，收藏内容仍可查看" }]])
  } finally {
    vi.useRealTimers()
  }
})
