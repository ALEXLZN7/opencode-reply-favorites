import type { Plugin } from "@opencode/plugin/promise/index"
import { createKVStore } from "./kv"
import type { FavoritesStore } from "./types"

type PluginContext = Pick<Plugin.Context, "storage">

// Locations share storage, so all store instances share one write queue.
let tail = Promise.resolve()

function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const result = tail.then(fn)
  // Only the caller receives the error; the next write can still run.
  tail = result.then(() => undefined, () => undefined)
  return result
}

export function createStore(ctx: PluginContext): FavoritesStore {
  const kv = createKVStore(ctx.storage)
  return {
    ...kv,
    putEntry: entry => withLock(() => kv.putEntry(entry)),
    deleteEntry: id => withLock(() => kv.deleteEntry(id)),
    setGroups: groups => withLock(() => kv.setGroups(groups)),
  }
}
