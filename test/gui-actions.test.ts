import { expect, test, vi } from "vitest"
import { registerActions } from "../src/gui/actions"
import type { Client } from "../src/gui/client"
import { setLanguage } from "../src/gui/messages"
import { registerPanel } from "../src/gui/panel"

setLanguage("zh-CN")

const message = { sessionId: "s", messageId: "m", role: "assistant" }
const entry = { id: "e", sessionID: "s", messageID: "m" }

async function host(saved = false, panel = false) {
  const AddSlot = vi.fn(), AddMenuItem = vi.fn(), AddPanel = vi.fn()
  const Show = vi.fn(), Connect = vi.fn(), Fire = vi.fn()
  const OnEvent = vi.fn(() => ({ Connect }))
  const ctx = {
    AddSlot, AddMenuItem, AddPanel, AddPopover: vi.fn(),
    services: { Server: { OnEvent }, Toast: { Show }, Store: { Value: () => ({ Version: () => 0 }) } },
    CreateSignal() {
      let version = 0
      return { Fire: () => version++, Version: () => version }
    },
  } as unknown as WindowContext
  const ui = {
    iconButton: (p: object) => p, col: vi.fn(), row: vi.fn(), text: vi.fn(), box: vi.fn(), icon: vi.fn(),
  } as unknown as UiLibrary
  const list = vi.fn().mockResolvedValue({ entries: saved ? [entry] : [] })
  const add = vi.fn().mockResolvedValue({ entry }), remove = vi.fn().mockResolvedValue({})
  const client = { list, add, remove } as unknown as Client
  const signal = panel ? registerPanel(ctx, ui, client) : { Fire }
  registerActions(ctx, ui, client, signal)
  await Promise.resolve()
  const slot = AddSlot.mock.calls[0][0]
  const button = (completed = true, sessionId = "s") => slot.render({}, { ...message, sessionId, completed })
  const menu = (id: string) => AddMenuItem.mock.calls.find(([item]) => item.id === id)![0]
  return { slot, button, menu, Show, Fire, list, add, remove, OnEvent, Connect, AddPanel }
}

test("incomplete replies cannot be favorited", async () => {
  const h = await host()
  expect(h.slot).toMatchObject({ at: "session.message.footer", id: "favorite" })
  expect(h.button(false).disabled).toBe(true)
  await h.button(false).onPress?.()
  expect(h.add).not.toHaveBeenCalled()
})

test("saved footer removes by entry ID and updates without an event", async () => {
  const h = await host(true)
  expect(h.button()).toMatchObject({ label: "已收藏", icon: "reply-favorites:bookmark-filled" })
  await h.button().onPress()
  expect(h.remove.mock.calls).toEqual([[{ entryID: "e" }]])
  expect(h.button().icon).toBe("reply-favorites:bookmark")
  expect(h.Fire).toHaveBeenCalledOnce()
})

test("footer and menu share in-flight writes and ignore stale add actions", async () => {
  const h = await host()
  const press = h.button().onPress
  const add = h.menu("add-favorite")
  await Promise.all([press(), press(), add.run("m", message)])
  await add.run("m", message)
  expect(h.add.mock.calls).toEqual([[{ sessionID: "s", messageID: "m" }]])
  expect(h.remove).not.toHaveBeenCalled()
  expect(h.button().label).toBe("已收藏")
  expect(h.Fire).toHaveBeenCalledOnce()
})

test("assistant-only menus switch after events and after each menu action", async () => {
  const h = await host()
  const add = h.menu("add-favorite"), remove = h.menu("remove-favorite")
  expect(add).toMatchObject({ menu: "session.message", title: "收藏到收藏夹" })
  const visible = (role = "assistant") => [add, remove].map(item => item.when("m", { ...message, role }))
  expect(visible("user")).toEqual([false, false])
  expect(visible()).toEqual([true, false])
  expect(h.OnEvent).toHaveBeenCalledWith("rpc.reply-favorites.")
  h.list.mockResolvedValueOnce({ entries: [entry] })
  await h.Connect.mock.calls[0][0]()
  expect(visible()).toEqual([false, true])
  expect(visible("user")).toEqual([false, false])
  await remove.run("m", message)
  expect(h.remove).toHaveBeenCalledWith({ entryID: "e" })
  expect(visible()).toEqual([true, false])
  await add.run("m", message)
  expect(h.add).toHaveBeenCalledWith({ sessionID: "s", messageID: "m" })
  expect(visible()).toEqual([false, true])
})

test("late lists cannot undo a newer event or an intervening local write", async () => {
  const h = await host()
  const refresh = h.Connect.mock.calls[0][0]
  let resolve!: (result: { entries: typeof entry[] }) => void
  h.list.mockReturnValueOnce(new Promise(done => { resolve = done }))
  const stale = refresh()
  h.list.mockResolvedValueOnce({ entries: [entry] })
  await refresh()
  resolve({ entries: [] })
  await stale
  expect(h.button().label).toBe("已收藏")
  h.list.mockReturnValueOnce(new Promise(done => { resolve = done }))
  const reading = refresh()
  await h.button().onPress()
  resolve({ entries: [entry] })
  await reading
  expect(h.button().icon).toBe("reply-favorites:bookmark")
})

test.each([true, false])("failed write preserves state and allows retry (saved=%s)", async saved => {
  const h = await host(saved)
  const write = saved ? h.remove : h.add
  write.mockRejectedValueOnce(new Error("offline"))
  const before = h.button()
  await before.onPress()
  expect(h.Show).toHaveBeenCalledOnce()
  expect(h.Fire).not.toHaveBeenCalled()
  expect(h.button().label).toBe(before.label)
  await h.button().onPress()
  expect(write).toHaveBeenCalledTimes(2)
})

test("a forked session with the same message id is not favorited by its parent entry", async () => {
  const h = await host(true)
  const child = { ...message, sessionId: "child" }
  expect(h.button(true, "s").label).toBe("已收藏")
  expect(h.button(true, "child").label).toBe("收藏到收藏夹")
  expect(h.button(true, "s").key).not.toBe(h.button(true, "child").key)
  const add = h.menu("add-favorite"), remove = h.menu("remove-favorite")
  expect(add.when("m", child)).toBe(true)
  expect(remove.when("m", child)).toBe(false)
  expect(add.when("m", message)).toBe(false)
  expect(remove.when("m", message)).toBe(true)
  await h.button(true, "child").onPress()
  expect(h.add.mock.calls).toEqual([[{ sessionID: "child", messageID: "m" }]])
  expect(h.remove).not.toHaveBeenCalled()
})

test("removing a favorited child entry targets its own entry ID and leaves the parent saved", async () => {
  const h = await host()
  const childEntry = { id: "e2", sessionID: "child", messageID: "m" }
  h.list.mockResolvedValueOnce({ entries: [entry, childEntry] })
  await h.Connect.mock.calls[0][0]()
  expect(h.button(true, "s").label).toBe("已收藏")
  expect(h.button(true, "child").label).toBe("已收藏")
  await h.button(true, "child").onPress()
  expect(h.remove.mock.calls).toEqual([[{ entryID: "e2" }]])
  expect(h.button(true, "child").label).toBe("收藏到收藏夹")
  expect(h.button(true, "s").label).toBe("已收藏")
})

test("in-flight writes are tracked per session and message", async () => {
  const h = await host()
  let finish!: (result: { entry: typeof entry }) => void
  h.add.mockReturnValueOnce(new Promise(done => { finish = done }))
  const parent = h.button().onPress()
  const child = h.button(true, "child").onPress()
  expect(h.add.mock.calls).toEqual([[{ sessionID: "s", messageID: "m" }], [{ sessionID: "child", messageID: "m" }]])
  finish({ entry })
  await Promise.all([parent, child])
  expect(h.button(true, "s").label).toBe("已收藏")
  expect(h.button(true, "child").label).toBe("已收藏")
})

test("successful action invalidates the panel list without a server event", async () => {
  const h = await host(false, true)
  const render = () => h.AddPanel.mock.calls[0][0].render({ Memo: (_: string, __: string, build: () => unknown) => build() })
  render()
  await Promise.resolve()
  h.list.mockClear()
  await h.button().onPress()
  render()
  expect(h.list).toHaveBeenCalledOnce()
})
