import type { Plugin } from "@opencode/plugin/promise/index"
import { expect, test } from "vitest"
import type { Entry, Groups } from "../src/gui/types"
import { createStore } from "../src/server/store"

type Storage = Plugin.Context["storage"]

function memory(): Storage {
  const data = new Map<string, Parameters<Storage["set"]>[1]>()
  let writing = false
  async function write(change: () => void) {
    if (writing) throw new Error("overlapping writes")
    writing = true
    try {
      await Promise.resolve()
      change()
    } finally {
      writing = false
    }
  }
  return {
    get: async key => data.get(key),
    set: (key, value) => write(() => data.set(key, value)),
    remove: key => write(() => data.delete(key)),
    async scan({ prefix, after, limit = 2 }) {
      const keys = [...data.keys()].filter(key => key.startsWith(prefix)).sort()
      const start = after === undefined ? 0 : Number(after)
      const end = start + Math.min(2, limit)
      const entries = keys.slice(start, end).map(key => ({ key, value: data.get(key)! }))
      return { entries, next: end < keys.length ? String(end) : undefined }
    },
  }
}

function entry(id: string): Entry {
  return {
    id, projectID: "p", sessionID: "s", messageID: `m${id}`, createdAt: 1,
    parts: [{ type: "text", text: "reply" }], text: "reply",
    title: null, pinned: false, color: null, order: 0,
  }
}

test("persists a snapshot by entry ID and lists it", async () => {
  const storage = memory()
  await createStore({ storage }).putEntry(entry("1"))
  const store = createStore({ storage })
  expect(await storage.get("fav/entry/1")).toEqual(entry("1"))
  expect(await store.getEntry("1")).toEqual(entry("1"))
  expect(await store.listEntries()).toEqual([entry("1")])
})

test("queued updates to the same ID edit metadata but preserve the first snapshot", async () => {
  const storage = memory()
  const store = createStore({ storage })
  const metadata = { title: "edited", pinned: true, color: "blue", order: 3 } as const
  await Promise.all([
    store.putEntry(entry("1")),
    createStore({ storage }).putEntry({
      ...entry("1"), ...metadata, parts: [{ type: "text", text: "replacement" }], text: "replacement",
    }),
  ])
  expect(await store.getEntry("1")).toEqual({ ...entry("1"), ...metadata })
})

test("deletes an entry", async () => {
  const store = createStore({ storage: memory() })
  await store.putEntry(entry("1"))
  await store.deleteEntry("1")
  expect(await store.getEntry("1")).toBeUndefined()
})

test("matches both session and message across pages", async () => {
  const store = createStore({ storage: memory() })
  for (const id of ["1", "2", "3"]) await store.putEntry(entry(id))
  expect(await store.findByMessage("s", "m3")).toEqual(entry("3"))
  expect(await store.findByMessage("other", "m3")).toBeUndefined()
})

test("follows scan cursors and excludes groups", async () => {
  const store = createStore({ storage: memory() })
  await store.setGroups({ projects: {} })
  const rows = ["1", "2", "3", "4", "5"].map(entry)
  for (const row of rows) await store.putEntry(row)
  expect(await store.listEntries()).toEqual(rows)
})

test("a null scan cursor ends the scan instead of being sent back", async () => {
  const storage = memory()
  const store = createStore({ storage: {
    ...storage,
    async scan(input) {
      if ((input.after as unknown) === null) throw new Error("null cursor")
      const page = await storage.scan(input)
      return { entries: page.entries, next: (page.next ?? null) as unknown as string | undefined }
    },
  } })
  const rows = ["1", "2", "3"].map(entry)
  for (const row of rows) await store.putEntry(row)
  expect(await store.listEntries()).toEqual(rows)
  expect(await store.findByMessage("s", "m1")).toEqual(entry("1"))
})

test("serializes writes across stores sharing storage", async () => {
  const storage = memory()
  const stores = [createStore({ storage }), createStore({ storage })]
  await Promise.all(Array.from({ length: 20 }, (_, i) => stores[i % 2].putEntry(entry(String(i)))))
  expect(await stores[0].listEntries()).toHaveLength(20)
  await Promise.all([stores[0].putEntry(entry("x")), stores[1].setGroups({ projects: {} }), stores[0].deleteEntry("x")])
  expect(await stores[1].getEntry("x")).toBeUndefined()
})

test("propagates failed writes without blocking queued writes", async () => {
  const storage = memory()
  const store = createStore({ storage: { ...storage, remove: async () => { throw new Error("offline") } } })
  const failed = store.deleteEntry("1")
  const queued = store.putEntry(entry("2"))
  await expect(failed).rejects.toThrow("offline")
  await queued
  expect(await store.getEntry("2")).toEqual(entry("2"))
})

test("defaults to empty groups and persists the group table", async () => {
  const storage = memory()
  const store = createStore({ storage })
  expect(await store.getGroups()).toEqual({ projects: {} })
  const groups: Groups = {
    projects: { p: { name: "project", path: "/p", alive: true, sessions: { s: { title: "session", alive: true } } } },
  }
  await store.setGroups(groups)
  expect(await storage.get("fav/groups")).toEqual(groups)
  expect(await store.getGroups()).toEqual(groups)
})
