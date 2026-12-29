import type { Plugin } from "@opencode/plugin/promise/index"
import type { Groups } from "../gui/types"
import type { Live } from "./service"

type Context = Pick<Plugin.Context, "location" | "session">

// Lists what the server can still see so reconcile can correct stored groups without a matching event.
export function createLive(ctx: Context, store: { getGroups(): Promise<Groups> }) {
  return async (): Promise<Live> => {
    const result: Live = { projects: [], sessions: [] }
    const { projects } = await store.getGroups()
    const current = ctx.location.project
    for (const [id, group] of Object.entries(projects)) {
      const canonical = id === current.id ? current.canonical : group.path
      const sessions: Live["sessions"] = []
      try {
        // Filter by project so sessions in nested directories are included.
        type Page = Awaited<ReturnType<Context["session"]["list"]>>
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
        // Only the current project, or one that still lists a saved session, is live.
        // A project whose sessions are all gone (deleted, or zero sessions) is reported dead.
        if (id === current.id || sessions.length) result.projects.push({ id, canonical, name: group.name })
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
}
