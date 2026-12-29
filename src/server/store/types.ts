import type { Entry, Groups } from "../../gui/types"

export interface FavoritesStore {
  getGroups(): Promise<Groups>
  setGroups(groups: Groups): Promise<void>
  getEntry(id: string): Promise<Entry | undefined>
  /** 已有条目仅更新 title、pinned、color、order，保留首次写入的快照。 */
  putEntry(entry: Entry): Promise<void>
  deleteEntry(id: string): Promise<void>
  listEntries(): Promise<Entry[]>
  findByMessage(sessionID: string, messageID: string): Promise<Entry | undefined>
}
