import type { Plugin } from "@opencode/plugin/promise/index"
import type { Entry, Groups } from "../../gui/types"
import type { FavoritesStore } from "./types"

const groupsKey = "fav/groups"
const prefix = "fav/entry/"

export function createKVStore(storage: Plugin.Context["storage"]): FavoritesStore {
  async function* entries() {
    let after: string | undefined
    do {
      const page = await storage.scan({ prefix, after, limit: 100 })
      for (const row of page.entries) yield row.value as unknown as Entry
      after = page.next
    } while (after !== undefined)
  }

  return {
    async getGroups() {
      const value = await storage.get(groupsKey)
      return (value as unknown as Groups | undefined) ?? { projects: {} }
    },
    setGroups: groups => storage.set(groupsKey, JSON.parse(JSON.stringify(groups))),
    async getEntry(id) {
      return await storage.get(prefix + id) as unknown as Entry | undefined
    },
    putEntry: entry => storage.set(prefix + entry.id, JSON.parse(JSON.stringify(entry))),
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
