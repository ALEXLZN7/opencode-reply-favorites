// The GUI tsconfig maps the bare package name to the window API.
import { Plugin } from "@opencode/plugin/promise/index"
import { applyProjectUpdated, applySessionDeleted, applySessionRenamed } from "./groups"
import { handlers, ReplyFavorites } from "./rpc"
import { createService, FavoriteError, type Live } from "./service"
import { createStore } from "./store"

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

async function live(ctx: Plugin.Context, store: ReturnType<typeof createStore>): Promise<Live> {
  const result: Live = { projects: [], sessions: [] }
  const { projects } = await store.getGroups()
  for (const [id, group] of Object.entries(projects)) {
    const current = ctx.location.project
    const canonical = id === current.id ? current.canonical : group.path
    const sessions: Live["sessions"] = []
    try {
      // Filter by project so sessions in nested directories are included.
      type Page = Awaited<ReturnType<typeof ctx.session.list>>
      let cursor: NonNullable<Page["cursor"]["next"]> | undefined
      do {
        const page: Page = await ctx.session.list({ project: id as typeof current.id, limit: 100, cursor })
        for (const session of page.data) {
          const projectID = session.projectID ?? current.id
          if (projectID !== id || !Object.hasOwn(group.sessions, session.id)) continue
          sessions.push({ id: session.id, projectID: id, title: session.title ?? group.sessions[session.id]!.title })
        }
        cursor = page.cursor.next ?? undefined
      } while (cursor !== undefined)
      if (group.alive || id === current.id || sessions.length) result.projects.push({ id, canonical, name: group.name })
      result.sessions.push(...sessions)
    } catch {
      // A partial page set cannot establish deletion. Retain the last known state.
      if (group.alive) result.projects.push({ id, canonical: group.path, name: group.name })
      for (const [sessionID, session] of Object.entries(group.sessions)) {
        if (session.alive) result.sessions.push({ id: sessionID, projectID: id, title: session.title })
      }
    }
  }
  return result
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
    const service = createService({
      store, read: reader(ctx), now: Date.now, newId: () => crypto.randomUUID(),
      live: () => live(ctx, store),
      emit: async () => { await reg.events.emit("favorites.updated", {}) },
    })
    const reg = await ctx.rpc.register(ReplyFavorites, handlers(service))
    // Task 7 replaces this placeholder with registerFavoriteTool(ctx, service).
    const tool = await ctx.tool.transform(editor => {
      editor.add({
        name: "favorite_reply", options: { namespace: "favorites" },
        description: "收藏回复（暂未启用）",
        input: { type: "object", properties: { messageID: { type: "string" } }, additionalProperties: false },
        execute: async () => ({ content: "收藏工具暂未启用。" }),
      })
    })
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
