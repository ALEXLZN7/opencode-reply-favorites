import { expect, test } from "vitest"
import type { Entry, Groups } from "../src/gui/types"
import { createService } from "../src/server/service"
import type { FavoritesStore } from "../src/server/store/types"
import { applySessionRenamed } from "../src/server/groups"

const input = { sessionID: "s", messageID: "a" }

function fixture() {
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
  const make = () => createService({
    store, now: () => 10, newId: () => String(++serial),
    emit: () => { emits++ },
    live: async () => ({ projects: [project], sessions: [] }),
    read: async () => {
      reads++
      return {
        projectID: "p", project, title: "Original",
        messages: ["a", "b", "c", "pending", "huge", "user"].map(id => ({
          id, type: id === "user" ? "user" : "assistant",
          time: id === "pending" ? {} : { completed: 1 },
          content: [{ type: "text", text: id === "huge" ? "x".repeat(2100000) : "First\n  " + id.repeat(200) }],
        })),
      }
    },
  })
  return { service: make(), make, store, emits: () => emits, reads: () => reads }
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
  const { service, emits } = fixture()
  await service.add(input)
  expect((await service.list({})).groups.projects.p?.sessions.s).toEqual({ title: "Original", alive: true })
  await service.sync({})
  expect((await service.list({})).groups.projects.p?.sessions.s).toEqual({ title: "Original", alive: false })
  expect(emits()).toBe(2)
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
