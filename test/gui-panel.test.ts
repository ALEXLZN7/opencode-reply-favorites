import { expect, test, vi } from "vitest"
import { createClient } from "../src/gui/client"
import { setLanguage } from "../src/gui/messages"
import { registerPanel } from "../src/gui/panel"
import { defaultView } from "../src/gui/view"

setLanguage("zh")

const empty = { entries: [], groups: { projects: {} } }

test("panel distinguishes loading from empty and caches each revision", async () => {
  const container = (type: string) => (props: object, children: unknown[]) => ({ type, props, children })
  const ui = {
    col: container("col"), row: container("row"), box: container("box"),
    icon: (name: string, props: object) => ({ type: "icon", name, props }),
    text: (text: string, props: object) => ({ type: "text", text, props }),
  }
  let revision = 0
  let preferences = 0
  const Value = vi.fn(() => ({ Version: () => preferences, Get: () => defaultView }))
  const Connect = vi.fn<(handler: () => void) => void>()
  const Server = {
    OnEvent: vi.fn(() => ({ Connect })),
    RpcAsync: vi.fn().mockResolvedValue({ ok: true, json: { output: empty } }),
  }
  const AddPanel = vi.fn<(spec: PanelSpec) => void>()
  const ctx = {
    AddPanel, AddPopover: vi.fn(), services: { Server, Store: { Value } },
    CreateSignal: () => ({ Version: () => revision, Fire: () => { revision++ } }),
  }
  registerPanel(ctx as unknown as WindowContext, ui as unknown as UiLibrary, createClient(Server as unknown as ServerService))
  const panel = AddPanel.mock.calls[0][0]
  const icon = "reply-favorites:bookmark"
  expect(panel).toMatchObject({
    id: "favorites", title: "收藏夹", icon, width: 424,
    mobile: { kind: "drawer", title: "收藏夹", icon, order: 30 },
  })
  expect(Value).toHaveBeenCalledWith("view", defaultView)
  expect(Server.OnEvent.mock.calls).toEqual([["rpc.reply-favorites."]])
  expect(Connect).toHaveBeenCalledTimes(1)

  const build = vi.fn((fn: () => unknown) => fn())
  const cache = new Map<string, unknown>()
  const view = {
    Memo(key: string, version: string, fn: () => unknown) {
      const id = `${key}:${version}`
      if (!cache.has(id)) cache.set(id, build(fn))
      return cache.get(id)
    },
  }
  const render = () => panel.render(view as Parameters<PanelSpec["render"]>[0], {} as PanelProps)
  const tree = JSON.stringify(render())
  expect(tree).toContain("收藏夹")
  expect(tree).toContain("加载中")
  expect(tree).not.toContain("还没有收藏")
  render()
  expect(build).toHaveBeenCalledTimes(1)
  await vi.waitFor(() => expect(JSON.stringify(render())).toContain("还没有收藏"))
  expect(build).toHaveBeenCalledTimes(2)
  Connect.mock.calls[0][0]()
  render()
  expect(build).toHaveBeenCalledTimes(3)
  preferences++
  render()
  expect(build).toHaveBeenCalledTimes(4)
})

test("client routes all seven RPCs and unwraps output", async () => {
  const RpcAsync = vi.fn().mockResolvedValue({ ok: true, json: { output: empty } })
  const client = createClient({ RpcAsync } as unknown as ServerService)
  const add = { sessionID: "s", messageID: "m" }
  const target = { entryID: "e" }
  const update = { ...target, pinned: true }
  const batch = { entryIDs: ["e"], color: null }
  expect(await client.list()).toEqual(empty)
  await client.add(add)
  await client.remove(target)
  await client.update(update)
  await client.batch(batch)
  await client.get(target)
  await client.sync()
  expect(RpcAsync.mock.calls).toEqual([
    ["list", {}], ["add", add], ["remove", target], ["update", update],
    ["batch", batch], ["get", target], ["sync", {}],
  ].map(args => ["reply-favorites", ...args]))
})

test("client preserves RPC errors and types transport failures", async () => {
  const error = { type: "not_found", message: "missing" }
  const RpcAsync = vi.fn()
    .mockResolvedValueOnce({ ok: false, json: { _tag: "RpcError", ...error } })
    .mockResolvedValueOnce({ ok: false, error: "offline" })
    .mockRejectedValueOnce(new Error("timeout"))
  const client = createClient({ RpcAsync } as unknown as ServerService)
  await expect(client.get({ entryID: "e" })).rejects.toMatchObject(error)
  await expect(client.list()).rejects.toMatchObject({ type: "rpc_error", message: "offline" })
  await expect(client.sync()).rejects.toMatchObject({ type: "rpc_error", message: "timeout" })
})
