import { expect, test, vi } from "vitest"
import { registerMenus } from "../src/gui/menus"
import { registerPanel } from "../src/gui/panel"
import type { Client } from "../src/gui/client"
import { inkFor, palette } from "../src/gui/colors"
import { setLanguage } from "../src/gui/messages"
import { swatches } from "../src/gui/swatches"

setLanguage("zh")

function host() {
  const ui = {
    button: vi.fn(), checkbox: vi.fn(), dragItem: vi.fn(), dropZone: vi.fn(),
    frame: vi.fn(), row: vi.fn(), box: vi.fn(), text: vi.fn(), icon: vi.fn(), hex: (s: string) => s,
    col: vi.fn(), iconButton: vi.fn(), collapsible: vi.fn(), virtualList: vi.fn(),
  }
  const AddPopover = vi.fn(), AddPanel = vi.fn()
  const Popover = { Open: vi.fn(), Close: vi.fn(), IsOpen: () => true }
  const Dialog = { PromptAsync: vi.fn(), ConfirmAsync: vi.fn() }
  const CopyText = vi.fn(), Show = vi.fn()
  let revision = 0
  const avatar: Record<string, string> = {
    "avatar-cyan": "#46def1ff", "avatar-blue": "#81adffff", "avatar-yellow": "#b8a300ff",
    "avatar-red": "#ff736cff", "avatar-orange": "#ffab40ff", "avatar-green": "#7bdc85ff",
    "avatar-purple": "#bd95ffff", "avatar-pink": "#ff88c8ff",
  }
  const ctx = {
    AddPopover, AddPanel, CreateSignal: () => ({ Version: () => revision, Fire: () => revision++ }),
    services: {
      Popover, Dialog, Toast: { Show }, System: { CopyText }, Layout: { Focus: vi.fn() },
      Store: { Value: () => ({ Get: () => null, Version: () => 0 }) },
      Server: { OnEvent: () => ({ Connect: vi.fn() }) },
      Theme: { IsDark: () => true, Resolve: (token: string) => avatar[token] ?? "#161616ff" },
    },
  }
  const render = () => AddPopover.mock.calls[0][0].render({}, Popover.Open.mock.calls.at(-1)![0])
  const row = (label: string) => ui.row.mock.calls.filter(([p]) => p.label === label).at(-1)![0]
  return { ctx: ctx as unknown as WindowContext, lib: ui as unknown as UiLibrary, ui, Popover, Dialog,
    render, row, AddPopover, AddPanel, CopyText, Show, version: () => revision }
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

async function listHost(tied = false) {
  const h = host()
  let pref = { filter: "all", sort: "newest", compact: false }
  const save = vi.fn(value => { pref = value })
  Object.assign(h.ctx.services.Store, { Value: () => ({ Get: () => pref, Set: save, Version: () => save.mock.calls.length }) })
  const entries = ["a", "b", "c"].map((id, i) => ({ id, projectID: "p", sessionID: "s", createdAt: i + 1,
    messageID: id, preview: id, title: id, order: tied ? 0 : i, pinned: false, color: id === "c" ? "green" : "red" }))
  const client = {
    list: vi.fn(async () => ({ groups: { projects: {} }, entries: entries.map(e => ({ ...e })) })),
    update: vi.fn(async ({ entryID, order }) => { entries.find(e => e.id === entryID)!.order = order }),
    batch: vi.fn(async ({ entryIDs, color, remove }) => {
      for (const id of entryIDs) {
        const index = entries.findIndex(e => e.id === id)
        if (index < 0) continue
        if (remove) entries.splice(index, 1)
        else entries[index].color = color
      }
    }),
  }
  registerPanel(h.ctx, h.lib, client as unknown as Client)
  const render = () => h.AddPanel.mock.calls[0][0].render({ Memo: (_: string, __: string, build: () => unknown) => build() })
  const button = (text: string) => h.ui.button.mock.calls.findLast(([p]) => p.text === text)![0]
  const filter = (name: string) => h.ui.box.mock.calls.findLast(([p]) => p.key === "filter-" + name)![0]
  const menu = (label: string) => {
    render()
    h.ui.iconButton.mock.calls.at(-1)![0].onPress()
    h.render()
    h.row(label).onPress()
  }
  const draw = () => {
    render()
    const list = h.ui.virtualList.mock.calls.at(-1)![0]
    for (let i = 0; i < list.count; i++) list.renderRow(i)
    return list
  }
  render()
  await Promise.resolve()
  render()
  function selectAll() {
    menu("多选")
    render()
    button("全选").onPress()
    render()
  }
  function blue() {
    button("批量着色").onPress()
    render()
    return h.ui.box.mock.calls.findLast(([p]) => p.label === "蓝色")![0].onPress()
  }
  async function settle() {
    render()
    await Promise.resolve()
    h.ui.checkbox.mockClear()
    h.ui.button.mockClear()
    return draw()
  }
  return { ...h, entries, client, render, draw, menu, button, filter, selectAll, blue, settle, pref: () => pref }
}

test("panel preferences, manual drop with tied orders and selection controls", async () => {
  const h = await listHost(true)
  const { button, filter, menu, pref, draw, render } = h
  expect(filter("all")).toMatchObject({ fill: "surface-selected", label: "全部，已选中，3 条" })
  expect(h.ui.box.mock.calls.some(([p]) => p.fill === "avatar-red" && p.radius === 4)).toBe(true)
  filter("red").onPress()
  menu("紧凑视图")
  menu("手动")
  expect(pref()).toEqual({ filter: "red", sort: "manual", compact: true })
  const list = draw()
  expect(list.count).toBe(2)
  expect(list.estimatedRowHeight).toBe(30)
  const drop = h.ui.dropZone.mock.calls[1][0]
  expect(drop.group).toBe("fav-s-normal")
  expect(h.ui.dragItem.mock.calls[0][0].group).toBe(drop.group)
  await drop.onDrop({ data: list.rowKey(0), placement: "after" })
  render()
  await Promise.resolve()
  expect(draw().rowKey(0)).toBe(list.rowKey(1))
  menu("多选")
  h.ui.dropZone.mockClear()
  h.ui.dragItem.mockClear()
  h.ui.iconButton.mockClear()
  draw()
  expect(h.ui.iconButton.mock.calls.map(([p]) => p.icon)).toEqual(["reply-favorites:options"])
  expect(h.ui.dropZone).not.toHaveBeenCalled()
  expect(h.ui.dragItem).not.toHaveBeenCalled()
  h.ui.checkbox.mock.calls[0][0].onChange()
  draw()
  expect(h.ui.checkbox.mock.calls.slice(-2).map(([p]) => p.checked)).toEqual([true, false])
  button("全选").onPress()
  render()
  button("取消全选").onPress()
  render()
  expect(button("批量着色").disabled).toBe(true)
})

test("bulk color skips replaced rows and exits selection even when colored rows stay visible", async () => {
  const h = await listHost()
  h.selectAll()
  h.entries[0].createdAt++
  await h.blue()
  const list = await h.settle()
  expect(h.client.batch).toHaveBeenCalledWith({ entryIDs: ["b", "c"], color: "blue" })
  expect(h.filter("blue")).toMatchObject({ label: "蓝色，2 条" })
  expect(list.count).toBe(3)
  expect(h.client.list).toHaveBeenCalledTimes(3)
  expect(h.Show).not.toHaveBeenCalled()
  expect(h.ui.checkbox).not.toHaveBeenCalled()
})

test("filtered removal skips hidden colors and entries replaced during confirmation", async () => {
  const h = await listHost()
  h.filter("red").onPress()
  h.selectAll()
  h.Dialog.ConfirmAsync.mockImplementation(async () => { h.entries[1].createdAt++; return true })
  await h.button("批量移除").onPress()
  const list = await h.settle()
  expect(h.client.batch).toHaveBeenCalledWith({ entryIDs: ["a"], remove: true })
  expect(h.entries.map(e => e.id)).toEqual(["b", "c"])
  expect(list.count).toBe(1)
  expect(list.rowKey(0)).toBe("b")
  expect(h.ui.checkbox).not.toHaveBeenCalled()
  expect(h.client.list).toHaveBeenCalledTimes(3)
})

test.each(["批量着色", "批量移除"])("%s rejection keeps selection and only reads for preflight", async action => {
  const h = await listHost()
  h.selectAll()
  h.Dialog.ConfirmAsync.mockResolvedValue(true)
  h.client.batch.mockRejectedValueOnce(new Error("offline"))
  await (action === "批量着色" ? h.blue() : h.button(action).onPress())
  await h.settle()
  expect(h.Show.mock.calls).toEqual([[{ title: "批量修改收藏失败" }]])
  expect(h.ui.checkbox.mock.calls.map(([p]) => p.checked)).toEqual([true, true, true])
  expect(h.button(action).disabled).toBe(false)
  expect(h.client.list).toHaveBeenCalledTimes(2)
})

test.each([1, 2])("manual order write %i fails: only partial writes need resync", async failure => {
  const h = await listHost()
  h.menu("手动")
  h.draw()
  if (failure === 2) h.client.update.mockImplementationOnce(h.client.update.getMockImplementation()!)
  h.client.update.mockRejectedValueOnce(new Error("offline"))
  await h.ui.dropZone.mock.calls[2][0].onDrop({ data: "a", placement: "after" })
  const list = await h.settle()
  expect(h.client.update).toHaveBeenCalledTimes(failure)
  expect(h.client.list).toHaveBeenCalledTimes(failure === 1 ? 1 : 2)
  expect([0, 1, 2].map(i => list.rowKey(i))).toEqual(failure === 1 ? ["a", "b", "c"] : ["b", "a", "c"])
  expect(h.Show.mock.calls).toEqual([[{ title: failure === 1 ? "收藏排序保存失败" : "收藏排序可能只保存了一部分" }]])
})

function panelHost(color: string | null = "cyan") {
  const h = host()
  let item = { id: "e", projectID: "p", sessionID: "s", preview: "内容", title: "标题",
    createdAt: 1, pinned: false, color }
  let removed = false
  const client = {
    list: vi.fn(async () => ({ entries: removed ? [] : [{ ...item }], groups: { projects: {} } })),
    get: vi.fn(async () => ({ entry: { text: "完整内容" } })),
    update: vi.fn(async ({ entryID, ...patch }: { entryID: string } & Partial<typeof item>) => {
      if (entryID === item.id) item = { ...item, ...patch, title: patch.title ?? ("title" in patch ? "默认标题" : item.title) }
    }),
    remove: vi.fn(async ({ entryID }: { entryID: string }) => { removed = entryID === item.id }),
  }
  registerPanel(h.ctx, h.lib, client as unknown as Client)
  const cache = new Map<string, unknown>()
  const panel = () => h.AddPanel.mock.calls[0][0].render({
    Memo(key: string, revision: string, build: () => unknown) {
      const id = `${key}:${revision}`
      if (!cache.has(id)) cache.set(id, build())
      return cache.get(id)
    },
  })
  async function settle() {
    panel()
    await Promise.resolve()
    panel()
  }
  async function draw() {
    await settle()
    h.ui.box.mockClear()
    h.ui.text.mockClear()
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
  return { ...h, client, draw, press, settle }
}

test("row writes refresh without server events, cancelled dialogs do not write, picker can clear", async () => {
  const h = panelHost()
  const { press, draw, client } = h
  await press("复制")
  expect(h.CopyText).toHaveBeenCalledWith("完整内容")
  expect(h.ui.box).toHaveBeenCalledWith(expect.objectContaining({ w: 8, h: 8, radius: 4, fill: "avatar-cyan" }))
  h.Dialog.PromptAsync.mockResolvedValueOnce(null).mockResolvedValueOnce("新标题")
  h.Dialog.ConfirmAsync.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  await press("改名")
  await press("移除")
  expect(h.Show).not.toHaveBeenCalled()
  expect(client.update).not.toHaveBeenCalled()
  expect(client.remove).not.toHaveBeenCalled()
  const before = h.version()
  await press("置顶")
  expect(h.version()).toBeGreaterThan(before)
  await press("改名")
  expect(h.ui.row.mock.calls.some(([p]) => p.label === "取消置顶")).toBe(true)
  expect(client.list).toHaveBeenCalledTimes(2)
  expect(h.Dialog.PromptAsync).toHaveBeenCalledWith({ title: "改名", initial: "标题", placeholder: "内容", confirmLabel: "保存" })
  await press("颜色")
  await draw()
  expect(h.ui.text.mock.calls[0][0]).toBe("新标题")
  const buttons = h.ui.box.mock.calls.filter(([p]) => p.role === "button" && String(p.key).startsWith("favorite-"))
  expect(buttons).toHaveLength(9)
  expect(h.ui.icon).toHaveBeenCalledWith("check", expect.anything())
  await buttons[8][0].onPress()
  await press("颜色")
  await draw()
  expect(h.ui.box.mock.calls.filter(([p]) => p.role === "button" && String(p.key).startsWith("favorite-"))).toHaveLength(8)
  expect(h.ui.box.mock.calls.some(([p]) => p.label === "清除颜色")).toBe(false)
  await h.ui.box.mock.calls.find(([p]) => p.label === "蓝色")![0].onPress()
  expect(client.update.mock.calls).toEqual([
    [{ entryID: "e", pinned: true }], [{ entryID: "e", title: "新标题" }],
    [{ entryID: "e", color: null }], [{ entryID: "e", color: "blue" }],
  ])
  await press("移除")
  expect(h.ui.text.mock.calls[0][1].color).toBe("#81adffff")
  await h.settle()
  expect(h.ui.text.mock.calls.at(-1)![0]).toBe("还没有收藏的回复")
  expect(h.Dialog.ConfirmAsync).toHaveBeenCalledWith(expect.objectContaining({ destructive: true, confirmLabel: "移除" }))
  expect(client.remove.mock.calls).toEqual([[{ entryID: "e" }]])
})

test("blank rename clears the override and renders the new server summary", async () => {
  const h = panelHost()
  h.Dialog.PromptAsync.mockResolvedValueOnce("   ")
  await h.press("改名")
  expect(h.client.update).toHaveBeenCalledWith({ entryID: "e", title: null })
  await h.draw()
  expect(h.ui.text.mock.calls[0][0]).toBe("默认标题")
})

test.each(["改名", "移除"])("%s dialog rejection is reported without writing or refreshing", async label => {
  const h = panelHost()
  await h.draw()
  const before = h.version()
  h.Dialog.PromptAsync.mockRejectedValueOnce(new Error("dialog"))
  h.Dialog.ConfirmAsync.mockRejectedValueOnce(new Error("dialog"))
  await h.press(label)
  await h.draw()
  expect(h.Show).toHaveBeenCalledOnce()
  expect(h.client.update).not.toHaveBeenCalled()
  expect(h.client.remove).not.toHaveBeenCalled()
  expect(h.client.list).toHaveBeenCalledOnce()
  expect(h.version()).toBe(before)
})

test.each(["置顶", "移除"])("%s RPC rejection leaves the cached list intact", async label => {
  const h = panelHost()
  await h.draw()
  const before = h.version()
  h.Dialog.ConfirmAsync.mockResolvedValueOnce(true)
  h.client.update.mockRejectedValueOnce(new Error("rpc"))
  h.client.remove.mockRejectedValueOnce(new Error("rpc"))
  await h.press(label)
  await h.draw()
  expect(h.Show).toHaveBeenCalledOnce()
  expect(h.client.list).toHaveBeenCalledOnce()
  expect(h.version()).toBe(before)
  expect(h.ui.text.mock.calls[0][0]).toBe("标题")
})

test("hover uses composited ink and expanded picker paints the overlay only once", async () => {
  const h = panelHost("yellow")
  h.ctx.services.Theme.IsDark = () => false
  const base = "#b8a300ff"
  h.ctx.services.Theme.Resolve = token =>
    token === "surface-hover" ? "#0000000a" : token === "avatar-yellow" ? base : "#e4e4e4ff"
  const dot = () => h.ui.box.mock.calls.filter(([p]) => p.w === 8 && p.h === 8).at(-1)![0].fill
  await h.draw()
  const normal = inkFor(base, "#e4e4e4")
  const hover = inkFor(base, "#dbdbdb")
  expect(h.ui.text.mock.calls[0][1]).toMatchObject({ color: normal, hoverGroupColor: hover })
  expect(h.ui.row.mock.calls.at(-1)![0]).toMatchObject({ hoverGroup: true, hover: "surface-hover" })
  // The dot shows OpenCode's built-in avatar swatch, away from the surface-corrected title ink.
  expect(dot()).toBe(palette.yellow)
  expect(hover).not.toBe(palette.yellow)
  await h.press("颜色")
  await h.draw()
  expect(h.ui.col.mock.calls.at(-1)![0].fill).toBe("surface-hover")
  expect(h.ui.row.mock.calls.at(-1)![0].hover).toBeUndefined()
  expect(h.ui.text.mock.calls[0][1].color).toBe(hover)
  // Hover ink changes the title but never the dot.
  expect(dot()).toBe(palette.yellow)
  expect(h.ui.box.mock.calls.some(([p]) => p.w === 16 && p.fill === palette.yellow)).toBe(true)
})

test("five argument swatches can pick without a theme or cancel handler", () => {
  const h = host()
  const pick = vi.fn()
  swatches(h.lib, [{ color: null }], "trigger", null, pick)
  h.ui.box.mock.calls.find(([p]) => p.label === "青色")![0].onPress()
  expect(pick).toHaveBeenCalledWith("cyan")
})
