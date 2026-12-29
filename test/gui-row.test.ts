import { expect, test, vi } from "vitest"
import { renderRow } from "../src/gui/row"
import { registerPanel } from "../src/gui/panel"
import type { Client } from "../src/gui/client"
import { defaultView } from "../src/gui/view"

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

test.each([[false, true], [true, false], [true, true]])("group alive %s/%s controls navigation but preserves reading", async (project, session) => {
  const ui = hostUI()
  const groups = { projects: { p: { name: "项目", alive: project, sessions: { s: { title: "会话", alive: session } } } } }
  const client = {
    list: vi.fn(async () => ({ groups, entries: [item] })),
    get: vi.fn(async () => ({ entry: { ...item, text: "**全文**" } })),
  }
  const AddPanel = vi.fn()
  const CopyText = vi.fn()
  const ctx = {
    AddPanel, CreateSignal: () => ({ Version: () => 0, Fire: vi.fn() }),
    services: {
      Store: { Value: () => ({ Get: () => defaultView, Version: () => 0 }) },
      Server: { OnEvent: () => ({ Connect: vi.fn() }) }, System: { CopyText },
    },
  }
  registerPanel(ctx as unknown as WindowContext, ui.lib, client as unknown as Client)
  const render = () => AddPanel.mock.calls[0][0].render({ Memo: (_k: string, _v: string, build: () => unknown) => build() })
  render()
  await Promise.resolve()
  render()
  expect(ui.collapsible.mock.calls.map(([p]) => p.title)).toEqual(expect.arrayContaining(["项目", "会话"]))
  const list = ui.virtualList.mock.calls[0][0]
  expect(list.count).toBe(1)
  expect(list.rowKey(0)).toBe("e")
  list.renderRow(0)
  const main = ui.col.mock.calls.map(([p]) => p).find(p => "role" in p && p.role === "button") as Parameters<UiLibrary["col"]>[0]
  expect(main).toMatchObject({ disabled: !(project && session) })
  if (project && session) await main!.onPress!({} as UiEvent)
  else {
    expect(main!.onPress).toBeUndefined()
    await ui.iconButton.mock.calls[0][0].onPress()
  }
  render()
  expect(client.get).toHaveBeenCalledWith({ entryID: "e" })
  expect(ui.markdown).toHaveBeenCalledWith(expect.objectContaining({ source: "**全文**", selectable: true }))
  const button = (name: string) => ui.button.mock.calls.find(([p]) => p.text === name)![0]
  expect(button("回跳原消息").disabled).toBe(!(project && session))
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
