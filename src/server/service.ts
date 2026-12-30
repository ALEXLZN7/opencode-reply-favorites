import type { Entry, EntrySummary, Groups } from "../gui/types"
import { displayName, reconcile } from "./groups"
import { buildEntry, type MessageReader, type SnapshotError } from "./snapshot"
import type { FavoritesStore } from "./store/types"

export type Live = Parameters<typeof reconcile>[1]
type Source = Awaited<ReturnType<MessageReader>> & {
  project?: Live["projects"][number]
  title?: string
}
type Dependencies = {
  store: FavoritesStore
  read: (sessionID: string) => Promise<Source>
  now: () => number
  newId: () => string
  emit: () => void
  live: () => Promise<Live>
}
type Target = { entryID: string }
type Metadata = Pick<Entry, "title" | "pinned" | "color" | "order">
type Batch = { entryIDs: string[]; color?: Entry["color"]; remove?: boolean }

export class FavoriteError extends Error {
  constructor(readonly kind: SnapshotError["kind"]) {
    super(kind)
  }
}

// Store locks protect individual writes. Also serialize read/modify/write across locations.
let tail = Promise.resolve()
function write<T>(action: () => Promise<T>) {
  const result = tail.then(action)
  tail = result.then(() => undefined, () => undefined)
  return result
}

function summary(e: Entry): EntrySummary {
  const { id, projectID, sessionID, messageID, createdAt, pinned, color, order } = e
  const text = e.text.trim()
  const preview = text.replace(/\s+/gu, " ").match(/^.{0,160}/u)![0]
  return {
    id, projectID, sessionID, messageID, createdAt, pinned, color, order, preview,
    title: e.title || text.match(/^.{0,80}/u)![0],
    ...(e.model !== undefined && { model: e.model }),
  }
}

export function createService(deps: Dependencies) {
  const { store, emit } = deps
  async function get({ entryID }: Target) {
    const entry = await store.getEntry(entryID)
    if (!entry) throw new FavoriteError("not_found")
    return { entry }
  }

  function changeGroups(change: (groups: Groups) => Groups | Promise<Groups>) {
    return write(async () => {
      const before = await store.getGroups()
      const groups = await change(before)
      if (JSON.stringify(groups) === JSON.stringify(before)) return { groups }
      await store.setGroups(groups)
      await emit()
      return { groups }
    })
  }

  // Spec §6.3: list reconciles too, but a failed lookup must never break reading favorites.
  async function refreshGroups() {
    try {
      const before = await store.getGroups()
      const next = reconcile(before, await deps.live())
      if (JSON.stringify(next) === JSON.stringify(before)) return
      await store.setGroups(next)
      await emit()
    } catch {
      // Keep the stored groups; the next list or sync tries again.
    }
  }

  return {
    get, changeGroups,
    add(input: { sessionID: string; messageID: string }) {
      return write(async () => {
        const { sessionID, messageID } = input
        const direct = await store.findByMessage(sessionID, messageID)
        if (direct) return { entry: direct, created: false }
        const source = await deps.read(sessionID)
        const result = await buildEntry(input, { ...deps, read: async () => source })
        if (!result.ok) throw new FavoriteError(result.error.kind)
        const { entry } = result
        // The entry's messageID is the reply's canonical id, so a second add through another step
        // of the same turn finds the one snapshot instead of creating a duplicate.
        const existing = await store.findByMessage(sessionID, entry.messageID)
        if (existing) return { entry: existing, created: false }
        const before = await store.getGroups()
        const id = entry.projectID
        const old = Object.hasOwn(before.projects, id) ? before.projects[id] : undefined
        const project = source.project?.id === id ? source.project : undefined
        const prior = old && Object.hasOwn(old.sessions, sessionID) ? old.sessions[sessionID] : undefined
        const group = {
          name: project?.name || old?.name || (project ? displayName(project) : id),
          path: project?.canonical ?? old?.path ?? "",
          alive: true,
          sessions: { ...old?.sessions, [sessionID]: { title: source.title ?? prior?.title ?? sessionID, alive: true } },
        }
        await store.setGroups({ projects: { ...before.projects, [id]: group } })
        try {
          await store.putEntry(entry)
        } catch (error) {
          // Leave no group row behind when the entry itself could not be stored.
          await store.setGroups(before).catch(() => undefined)
          throw error
        }
        await emit()
        return { entry, created: true }
      })
    },
    remove(target: Target) {
      return write(async () => {
        await get(target)
        await store.deleteEntry(target.entryID)
        await emit()
        return {}
      })
    },
    update(input: Target & Partial<Metadata>) {
      return write(async () => {
        const { entry } = await get(input)
        const { title = entry.title, pinned = entry.pinned, color = entry.color, order = entry.order } = input
        const next = { ...entry, title, pinned, color, order }
        await store.putEntry(next)
        await emit()
        return { entry: next }
      })
    },
    batch({ entryIDs, color, remove }: Batch) {
      return write(async () => {
        let updated = 0, removed = 0
        try {
          for (const id of new Set(entryIDs)) {
            const entry = await store.getEntry(id)
            if (!entry) continue
            if (remove) {
              await store.deleteEntry(id)
              removed++
            } else if (color !== undefined) {
              await store.putEntry({ ...entry, color })
              updated++
            }
          }
        } catch (error) {
          // Already committed rows need a refresh, but keep the storage failure primary.
          if (updated || removed) await Promise.resolve().then(emit).catch(() => undefined)
          throw error
        }
        if (updated || removed) await emit()
        return { updated, removed }
      })
    },
    list(_input: Record<string, never> = {}) {
      return write(async () => {
        await refreshGroups()
        const [groups, entries] = await Promise.all([store.getGroups(), store.listEntries()])
        return { groups, entries: entries.map(summary) }
      })
    },
    sync(_input: Record<string, never> = {}) {
      return changeGroups(async groups => reconcile(groups, await deps.live()))
    },
  }
}
