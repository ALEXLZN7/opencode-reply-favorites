// The GUI tsconfig maps the bare package name to the window API.
import { Plugin } from "@opencode/plugin/promise/index"
import { applyProjectUpdated, applySessionDeleted, applySessionRenamed } from "./groups"
import { createLive } from "./live"
import { handlers, ReplyFavorites } from "./rpc"
import { createService, FavoriteError } from "./service"
import { createStore } from "./store"
import { registerFavoriteTool } from "./tool"

function reader(ctx: Plugin.Context) {
  return async (id: string) => {
    const sessionID = id as Parameters<typeof ctx.session.get>[0]["sessionID"]
    const current = ctx.location.project
    try {
      const info = await ctx.session.get({ sessionID })
      const projectID = info.projectID ?? current.id
      const messages = await ctx.session.context({ sessionID })
      return {
        messages: [...messages], projectID, title: info.title,
        project: { id: projectID, canonical: projectID === current.id ? current.canonical : info.location.directory },
      }
    } catch (error) {
      if (/not.?found|404/i.test(String(error))) throw new FavoriteError("not_found")
      throw error
    }
  }
}

async function subscribe(ctx: Plugin.Context, service: ReturnType<typeof createService>, signal: AbortSignal) {
  const events = ctx.event.subscribe({ types: ["session.renamed", "session.deleted", "project.updated"], signal })
  for await (const event of events) {
    try {
      await service.changeGroups(groups => {
        switch (event.type) {
          case "session.renamed": return applySessionRenamed(groups, event.data)
          case "session.deleted": return applySessionDeleted(groups, event.data)
          case "project.updated": return applyProjectUpdated(groups, { ...event.data, projectID: event.data.id })
        }
      })
    } catch (error) {
      if (!signal.aborted) console.error("[reply-favorites] group update failed", error)
    }
  }
}

export default Plugin.define({
  id: "reply-favorites",
  async setup(ctx) {
    const store = createStore(ctx)
    const read = reader(ctx)
    const service = createService({
      store, read, now: Date.now, newId: () => crypto.randomUUID(),
      live: createLive(ctx, store),
      // `reg` is assigned below, before setup returns and any write can emit.
      emit: async () => { await reg.events.emit("favorites.updated", {}) },
    })
    const reg = await ctx.rpc.register(ReplyFavorites, handlers(service))
    const tool = await registerFavoriteTool(ctx, { add: service.add, read })
    const controller = new AbortController()
    const listener = subscribe(ctx, service, controller.signal).catch(error => {
      if (!controller.signal.aborted) console.error("[reply-favorites] subscription failed", error)
    })
    return async () => {
      controller.abort()
      await listener
      await Promise.all([tool.dispose(), reg.dispose()])
    }
  },
})
