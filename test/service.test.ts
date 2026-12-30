import { expect, test } from "vitest"
import type { Entry, Groups } from "../src/gui/types"
import { createService, type Live } from "../src/server/service"
import type { FavoritesStore } from "../src/server/store/types"
import { applySessionRenamed } from "../src/server/groups"
import plugin from "../src/server/index"
import type { handlers, ReplyFavorites } from "../src/server/rpc"

const input = { sessionID: "s", messageID: "a" }

function fixture(onEmit?: () => void) {
  const entries = new Map<string, Entry>()
  let groups: Groups = { projects: {} }
  const store: FavoritesStore = {
    getGroups: async () => structuredClone(groups),
    setGroups: async value => { groups = structuredClone(value) },
    getEntry: async id => structuredClone(entries.get(id)),
    putEntry: async entry => { entries.set(entry.id, structuredClone(entry)) },
    deleteEntry: async id => { entries.delete(id) },
    listEntries: async () => [...entries.values()],
    findByMessage: async (s, m) => [...entries.values()].find(e => e.sessionID === s && e.messageID === m),
  }
  let serial = 0, emits = 0, reads = 0
  const project = { id: "p", canonical: "/work/example" }
  // The default live view mirrors the stored groups, so list reconciliation changes nothing
  // until a test swaps it out for a stale or failing listing.
  let live = async (): Promise<Live> => {
    const current = await store.getGroups()
    return {
      projects: Object.entries(current.projects).filter(([, group]) => group.alive)
        .map(([id, group]) => ({ id, canonical: group.path, name: group.name })),
      sessions: Object.entries(current.projects).flatMap(([projectID, group]) => group.alive
        ? Object.entries(group.sessions).filter(([, session]) => session.alive)
          .map(([id, session]) => ({ id, projectID, title: session.title }))
        : []),
    }
  }
  const setLive = (next: () => Promise<Live>) => { live = next }
  const make = (compacted = false) => createService({
    store, now: () => 10, newId: () => String(++serial),
    emit: () => { emits++; return onEmit?.() },
    live: () => live(),
    read: async () => {
      reads++
      return {
        projectID: "p", project, title: "Original",
        // Each reply sits in its own turn; a turn is a run of assistant steps between user messages.
        messages: (compacted ? ["summary"] : ["a", "b", "c", "pending", "huge", "user"]).flatMap(id => {
          if (id === "user") return [{ id, type: "user", text: "question" }]
          const message = {
            id, type: "assistant",
            time: id === "pending" ? {} : { completed: 1 },
            content: [{ type: "text", text: id === "huge" ? "x".repeat(2100000) : "First\n  " + id.repeat(200) }],
          }
          return [{ id: "question-" + id, type: "user", text: "question" }, message]
        }),
      }
    },
  })
  return { service: make(), make, store, project, setLive, emits: () => emits, reads: () => reads }
}

test("concurrent adds across services and a later retry use one snapshot and one notification", async () => {
  const { service, make, emits, reads } = fixture()
  const [first, second] = await Promise.all([service.add(input), make().add(input)])
  expect(first.created).toBe(true)
  expect(second).toEqual({ created: false, entry: first.entry })
  expect(await service.add(input)).toEqual(second)
  const { entries } = await service.list({})
  expect(entries).toHaveLength(1)
  expect(entries[0]).toMatchObject({ title: "First", preview: "First " + "a".repeat(154) })
  expect(entries[0]).not.toHaveProperty("parts")
  expect(entries[0]).not.toHaveProperty("text")
  expect(emits()).toBe(1)
  expect(reads()).toBe(1)
})

test.each([["pending", "not_completed"], ["huge", "too_large"], ["user", "not_assistant"], ["missing", "not_found"]])(
  "rejects %s without writes", async (messageID, kind) => {
    const { service, store, emits } = fixture()
    await expect(service.add({ ...input, messageID })).rejects.toMatchObject({ kind })
    expect(await store.listEntries()).toEqual([])
    expect(await store.getGroups()).toEqual({ projects: {} })
    expect(emits()).toBe(0)
  },
)

test("a saved reply survives a compacted context containing only a summary", async () => {
  const { service, make, reads } = fixture()
  const { entry } = await service.add(input)
  const after = make(true)
  expect((await after.get({ entryID: entry.id })).entry).toEqual(entry)
  expect(reads()).toBe(1)
})

test("metadata edits preserve exact snapshot bytes", async () => {
  const { service, emits } = fixture()
  const { entry } = await service.add(input)
  const before = JSON.stringify([entry.parts, entry.text])
  const patch = { title: "edited", color: "blue", pinned: true, order: 2 } as const
  await service.update({ entryID: entry.id, ...patch })
  const { entry: saved } = await service.get({ entryID: entry.id })
  expect(saved).toMatchObject(patch)
  expect(JSON.stringify([saved.parts, saved.text])).toBe(before)
  expect(emits()).toBe(2)
})

test("batch counts unique selected entries and emits once per write", async () => {
  const { service, emits } = fixture()
  const ids = await Promise.all(["a", "b", "c"].map(async messageID =>
    (await service.add({ ...input, messageID })).entry.id))
  const entryIDs = [ids[0]!, ids[1]!, ids[0]!]
  expect(await service.batch({ entryIDs, color: "red" })).toEqual({ updated: 2, removed: 0 })
  expect((await service.list({})).entries.map(e => e.color)).toEqual(["red", "red", null])
  expect(emits()).toBe(4)
  expect(await service.batch({ entryIDs, remove: true })).toEqual({ updated: 0, removed: 2 })
  expect((await service.list({})).entries.map(e => e.id)).toEqual([ids[2]])
  expect(emits()).toBe(5)
  const target = { entryID: ids[2]! }
  await service.remove(target)
  await expect(service.remove(target)).rejects.toMatchObject({ kind: "not_found" })
  await expect(service.get(target)).rejects.toMatchObject({ kind: "not_found" })
  expect(emits()).toBe(6)
})

test("sync retains the original title after deletion", async () => {
  const { service, emits, project, setLive } = fixture()
  await service.add(input)
  expect((await service.list({})).groups.projects.p?.sessions.s).toEqual({ title: "Original", alive: true })
  setLive(async () => ({ projects: [project], sessions: [] }))
  await service.sync({})
  expect((await service.list({})).groups.projects.p?.sessions.s).toEqual({ title: "Original", alive: false })
  expect(emits()).toBe(2)
})

test("list corrects stale group data from live and emits once", async () => {
  const { service, emits, setLive } = fixture()
  await service.add(input)
  setLive(async () => ({
    projects: [{ id: "p", canonical: "/work/moved", name: "Moved" }],
    sessions: [{ id: "s", projectID: "p", title: "Renamed" }],
  }))
  const { groups } = await service.list({})
  expect(groups.projects.p).toMatchObject({ name: "Moved", path: "/work/moved", alive: true })
  expect(groups.projects.p?.sessions.s).toEqual({ title: "Renamed", alive: true })
  expect(emits()).toBe(2)
  // The second list finds nothing to correct and stays silent.
  await service.list({})
  expect(emits()).toBe(2)
})

test("list does not write groups or emit when live matches the stored groups", async () => {
  const { service, store, emits } = fixture()
  await service.add(input)
  const stored = await store.getGroups()
  const setGroups = store.setGroups
  let groupWrites = 0
  store.setGroups = async value => { groupWrites++; await setGroups(value) }
  const { groups } = await service.list({})
  expect(groups).toEqual(stored)
  expect(groupWrites).toBe(0)
  expect(emits()).toBe(1)
})

test("a failed live lookup leaves list returning the stored groups, and the next list recovers", async () => {
  const { service, store, emits, setLive } = fixture()
  const { entry } = await service.add(input)
  const stored = await store.getGroups()
  setLive(async () => { throw new Error("session list offline") })
  const result = await service.list({})
  expect(result.groups).toEqual(stored)
  expect(result.entries.map(e => e.id)).toEqual([entry.id])
  expect(emits()).toBe(1)
  setLive(async () => ({
    projects: [{ id: "p", canonical: "/work/example" }],
    sessions: [{ id: "s", projectID: "p", title: "Recovered" }],
  }))
  const recovered = await service.list({})
  expect(recovered.groups.projects.p?.sessions.s).toEqual({ title: "Recovered", alive: true })
  expect(emits()).toBe(2)
})

test("a failed entry write leaves no group row behind", async () => {
  const { service, store, emits } = fixture()
  const putEntry = store.putEntry
  store.putEntry = async () => { throw new Error("storage offline") }
  await expect(service.add(input)).rejects.toThrow("storage offline")
  expect(await store.getGroups()).toEqual({ projects: {} })
  expect(await store.listEntries()).toEqual([])
  expect(emits()).toBe(0)
  store.putEntry = putEntry
  await service.add(input)
  expect((await service.list({})).entries).toHaveLength(1)
})

test("unrelated events do not trigger writes, renames survive concurrent adds", async () => {
  const { service, make, emits } = fixture()
  const rename = (sessionID: string) => service.changeGroups(groups =>
    applySessionRenamed(groups, { sessionID, title: "Renamed" }))
  await rename("other")
  expect(emits()).toBe(0)
  await service.add(input)
  await Promise.all([make().add({ ...input, messageID: "b" }), rename("s")])
  expect((await service.list()).groups.projects.p?.sessions.s?.title).toBe("Renamed")
  expect(emits()).toBe(3)
})

test.each([false, true])("partial batch notifies once and preserves storage error (emit fails: %s)", async failEmit => {
  let batching = false
  const { service, store, emits } = fixture(async () => {
    if (batching && failEmit) throw new Error("notification failed")
  })
  const a = await service.add(input)
  const b = await service.add({ ...input, messageID: "b" })
  const failure = new Error("second write failed")
  const put = store.putEntry
  store.putEntry = async entry => {
    if (entry.id === b.entry.id) throw failure
    await put(entry)
  }
  batching = true
  const entryIDs = [a.entry.id, b.entry.id]
  await expect(service.batch({ entryIDs, color: "green" })).rejects.toBe(failure)
  expect((await service.list()).entries.map(e => e.color)).toEqual(["green", null])
  expect(emits()).toBe(3)
})

async function registered() {
  const data = new Map<string, unknown>()
  const events: unknown[][] = []
  let rpc!: ReturnType<typeof handlers>
  let contract!: typeof ReplyFavorites
  const dispose = async () => {}
  const cleanup = await plugin.setup({
    location: { project: { id: "p", canonical: "/example" } },
    storage: {
      get: async (key: string) => data.get(key),
      set: async (key: string, value: unknown) => data.set(key, value),
      scan: async () => ({ entries: [] }),
    },
    session: {
      get: async () => ({ id: "s", title: "Before" }),
      context: async () => [{
        id: "a", type: "assistant", time: { completed: 1 },
        content: [{ type: "text", text: "🐟".repeat(200) }],
      }],
      list: async ({ cursor }: { cursor?: string }) => cursor
        ? { data: [{ id: "s", title: "After" }], cursor: { next: null } }
        : { data: [], cursor: { next: "page2" } },
    },
    rpc: {
      register: async (definition: typeof contract, impl: typeof rpc) => {
        contract = definition
        rpc = impl
        return { dispose, events: { emit: async (...args: unknown[]) => { events.push(args) } } }
      },
    },
    event: { subscribe: async function* () {} },
    tool: { transform: async () => ({ dispose }) },
  } as unknown as Parameters<typeof plugin.setup>[0])
  return { rpc, contract, events, cleanup }
}

test("registered RPC declares and emits favorites.updated exactly once with empty data", async () => {
  const { rpc, contract, events, cleanup } = await registered()
  try {
    await rpc.add(input, { error: () => { throw new Error("unexpected RPC error") } })
    expect(Object.keys(contract.events)).toEqual(["favorites.updated"])
    expect(events).toEqual([["favorites.updated", {}]])
  } finally {
    await cleanup?.()
  }
})

test("reader and paginated sync use current project when projectID is missing", async () => {
  const { rpc, cleanup } = await registered()
  try {
    await rpc.add(input, { error: () => { throw new Error("unexpected RPC error") } })
    expect((await rpc.sync()).groups.projects.p?.sessions.s).toEqual({ alive: true, title: "After" })
  } finally {
    await cleanup?.()
  }
})

test("default title is bounded to 80 Unicode code points without changing custom titles", async () => {
  const { service, store } = fixture()
  const { entry } = await service.add(input)
  await store.putEntry({ ...entry, text: "🐟".repeat(200) })
  expect((await service.list()).entries[0]?.title).toBe("🐟".repeat(80))
  const title = "X".repeat(100)
  await service.update({ entryID: entry.id, title })
  expect((await service.list()).entries[0]?.title).toBe(title)
})

test("a second add through another step of the same turn reuses the snapshot", async () => {
  const entries = new Map<string, Entry>()
  let groups: Groups = { projects: {} }
  let emits = 0
  const store: FavoritesStore = {
    getGroups: async () => structuredClone(groups),
    setGroups: async value => { groups = structuredClone(value) },
    getEntry: async id => structuredClone(entries.get(id)),
    putEntry: async entry => { entries.set(entry.id, structuredClone(entry)) },
    deleteEntry: async id => { entries.delete(id) },
    listEntries: async () => [...entries.values()],
    findByMessage: async (s, m) => [...entries.values()].find(e => e.sessionID === s && e.messageID === m),
  }
  const messages = [
    { id: "q", type: "user", text: "question" },
    { id: "step-1", type: "assistant", time: { completed: 1 }, content: [{ type: "tool" }] },
    { id: "step-2", type: "assistant", time: { completed: 2 }, content: [{ type: "text", text: "final answer" }] },
  ]
  const service = createService({
    store, now: () => 10, newId: () => "fav-1", emit: () => { emits++ },
    live: async () => ({ projects: [], sessions: [] }),
    read: async () => ({ messages, projectID: "p", title: "title", project: { id: "p", canonical: "/work" } }),
  })
  const first = await service.add({ sessionID: "s", messageID: "step-1" })
  expect(first).toMatchObject({ created: true, entry: { messageID: "step-1", text: "final answer" } })
  const second = await service.add({ sessionID: "s", messageID: "step-2" })
  expect(second).toEqual({ created: false, entry: first.entry })
  expect(emits).toBe(1)
  expect(entries.size).toBe(1)
})
