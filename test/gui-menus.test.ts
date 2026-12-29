import { expect, test, vi } from "vitest"
import { registerMenus } from "../src/gui/menus"
import { registerPanel } from "../src/gui/panel"
import type { Client } from "../src/gui/client"

function host() {
  const ui = {
    frame: vi.fn(), row: vi.fn(), box: vi.fn(), text: vi.fn(), icon: vi.fn(), hex: (s: string) => s,
    col: vi.fn(), iconButton: vi.fn(), collapsible: vi.fn(), virtualList: vi.fn(),
  }
  const AddPopover = vi.fn(), AddPanel = vi.fn()
  const Popover = { Open: vi.fn(), Close: vi.fn(), IsOpen: () => true }
  const Dialog = { PromptAsync: vi.fn(), ConfirmAsync: vi.fn() }
  const CopyText = vi.fn()
  let revision = 0
  const ctx = {
    AddPopover, AddPanel, CreateSignal: () => ({ Version: () => revision, Fire: () => revision++ }),
    services: {
      Popover, Dialog, System: { CopyText }, Layout: { Focus: vi.fn() },
      Store: { Value: () => ({ Get: () => null, Version: () => 0 }) },
      Server: { OnEvent: () => ({ Connect: vi.fn() }) },
      Theme: { IsDark: () => true, Resolve: () => "#161616ff" },
    },
  }
  const render = () => AddPopover.mock.calls[0][0].render({}, Popover.Open.mock.calls.at(-1)![0])
  const row = (label: string) => ui.row.mock.calls.filter(([p]) => p.label === label).at(-1)![0]
  return { ctx: ctx as unknown as WindowContext, lib: ui as unknown as UiLibrary, ui, Popover, Dialog,
    render, row, AddPopover, AddPanel, CopyText, version: () => revision }
}

test("menu anchors by key, disables unavailable actions, closes before running destructive actions", () => {
  const h = host()
  const menus = registerMenus(h.ctx, h.lib)
  const run = vi.fn()
  const menu = { title: "操作", width: 204, sections: [{ items: [
    { id: "copy", title: "复制", icon: "copy", enabled: false, run },
    { id: "remove", title: "移除", icon: "trash", danger: true, run },
  ] }] }
  let valid = true
  const open = (key: string) => menus.open(key, menu, () => valid)
  open("a")
  h.render()
  const stale = h.row("移除")
  open("b")
  h.render()
  expect(h.Popover.Open.mock.calls.map(([p]) => p)).toMatchObject(["a", "b"].map(anchorKey =>
    ({ id: h.AddPopover.mock.calls[0][0].id, anchorKey, align: "end" })))
  expect(h.row("复制").onPress).toBeUndefined()
  const danger = expect.objectContaining({ color: "status-danger" })
  expect(h.ui.icon).toHaveBeenCalledWith("trash", danger)
  expect(h.ui.text).toHaveBeenCalledWith("移除", danger)
  stale.onPress()
  expect(run).not.toHaveBeenCalled()
  h.row("移除").onPress()
  expect(h.Popover.Close).toHaveBeenCalledBefore(run)
  open("c")
  h.render()
  valid = false
  h.row("移除").onPress()
  expect(run).toHaveBeenCalledOnce()
})

test("row writes refresh without server events, cancelled dialogs do not write, picker can clear", async () => {
  const h = host()
  const item = { id: "e", projectID: "p", sessionID: "s", preview: "内容", title: "标题",
    createdAt: 1, pinned: false, color: "cyan" }
  const client = {
    list: vi.fn(async () => ({ entries: [item], groups: { projects: {} } })),
    get: vi.fn(async () => ({ entry: { text: "完整内容" } })), update: vi.fn(), remove: vi.fn(),
  }
  registerPanel(h.ctx, h.lib, client as unknown as Client)
  const panel = () => h.AddPanel.mock.calls[0][0].render({ Memo: (_: string, __: string, build: () => unknown) => build() })
  async function draw() {
    panel()
    await Promise.resolve()
    panel()
    h.ui.virtualList.mock.calls.at(-1)![0].renderRow(0)
  }
  async function press(label: string) {
    await draw()
    const trigger = h.ui.iconButton.mock.calls.at(-1)![0]
    trigger.onPress()
    expect(h.Popover.Open.mock.calls.at(-1)![0].anchorKey).toBe(trigger.key)
    h.render()
    await h.row(label).onPress()
  }
  await press("复制")
  expect(h.CopyText).toHaveBeenCalledWith("完整内容")
  expect(h.ui.box).toHaveBeenCalledWith(expect.objectContaining({ w: 8, h: 8, radius: 4, fill: "#46def1" }))
  h.Dialog.PromptAsync.mockResolvedValueOnce(null).mockResolvedValueOnce("新标题")
  h.Dialog.ConfirmAsync.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  await press("改名")
  await press("移除")
  expect(client.update).not.toHaveBeenCalled()
  expect(client.remove).not.toHaveBeenCalled()
  const before = h.version()
  await press("置顶")
  expect(h.version()).toBeGreaterThan(before)
  await press("改名")
  expect(client.list).toHaveBeenCalledTimes(2)
  expect(h.Dialog.PromptAsync).toHaveBeenCalledWith({ title: "改名", initial: "标题", placeholder: "内容", confirmLabel: "保存" })
  await press("颜色")
  await draw()
  const buttons = h.ui.box.mock.calls.filter(([p]) => p.role === "button")
  expect(buttons).toHaveLength(9)
  expect(h.ui.icon).toHaveBeenCalledWith("check", expect.anything())
  await buttons[8][0].onPress()
  await press("颜色")
  await draw()
  await h.ui.box.mock.calls.find(([p]) => p.label === "蓝色")![0].onPress()
  expect(client.update.mock.calls).toEqual([
    [{ entryID: "e", pinned: true }], [{ entryID: "e", title: "新标题" }],
    [{ entryID: "e", color: null }], [{ entryID: "e", color: "blue" }],
  ])
  await press("移除")
  expect(h.Dialog.ConfirmAsync).toHaveBeenCalledWith(expect.objectContaining({ destructive: true, confirmLabel: "移除" }))
  expect(client.remove.mock.calls).toEqual([[{ entryID: "e" }]])
})
