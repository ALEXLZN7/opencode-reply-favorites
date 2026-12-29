import type { Plugin } from "@opencode/plugin/promise/index"
import type { Entry, Groups } from "../../gui/types"
import type { FavoritesStore } from "./types"

const groupsKey = "fav/groups"
const prefix = "fav/entry/"

function toJson(value: Entry | Groups): Parameters<Plugin.Context["storage"]["set"]>[1] {
  return JSON.parse(JSON.stringify(value))
}

export function createKVStore(storage: Plugin.Context["storage"]): FavoritesStore {
  async function getEntry(id: string): Promise<Entry | undefined> {
    return await storage.get(prefix + id) as unknown as Entry | undefined
  }

  async function* entries() {
    let after: string | undefined
    do {
      const page = await storage.scan({ prefix, after, limit: 100 })
      for (const row of page.entries) yield row.value as unknown as Entry
      after = page.next ?? undefined
    } while (after !== undefined)
  }

  return {
    async getGroups() {
      const value = await storage.get(groupsKey)
      return (value as unknown as Groups | undefined) ?? { projects: {} }
    },
    setGroups: groups => storage.set(groupsKey, toJson(groups)),
    getEntry,
    async putEntry(entry) {
      const current = await getEntry(entry.id)
      const { title, pinned, color, order } = entry
      const next = current ? { ...current, title, pinned, color, order } : entry
      await storage.set(prefix + entry.id, toJson(next))
    },
    deleteEntry: id => storage.remove(prefix + id),
    async listEntries() {
      const result: Entry[] = []
      for await (const entry of entries()) result.push(entry)
      return result
    },
    async findByMessage(sessionID, messageID) {
      for await (const entry of entries()) {
        if (entry.sessionID === sessionID && entry.messageID === messageID) return entry
      }
      return undefined
    },
  }
}
