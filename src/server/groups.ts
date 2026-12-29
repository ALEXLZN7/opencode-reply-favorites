import type { Groups, SessionGroup } from "../gui/types"

type Project = { name?: string; canonical: string }
type LiveSession = { id: string; projectID: string; title: string }

export function displayName(project: Project): string {
  return project.name || project.canonical.split(/[\\/]/).filter(Boolean).pop() || project.canonical
}

function updateSession(groups: Groups, sessionID: string, patch: Partial<SessionGroup>): Groups {
  const next = structuredClone(groups)
  for (const { sessions } of Object.values(next.projects)) {
    if (Object.hasOwn(sessions, sessionID)) Object.assign(sessions[sessionID]!, patch)
  }
  return next
}

export function applySessionRenamed(groups: Groups, e: { sessionID: string; title: string }): Groups {
  return updateSession(groups, e.sessionID, { title: e.title })
}

export function applySessionDeleted(groups: Groups, e: { sessionID: string }): Groups {
  return updateSession(groups, e.sessionID, { alive: false })
}

export function applyProjectUpdated(groups: Groups, e: Project & { projectID: string }): Groups {
  const next = structuredClone(groups)
  if (Object.hasOwn(next.projects, e.projectID)) {
    const project = next.projects[e.projectID]!
    project.name = displayName(e)
    project.path = e.canonical
  }
  return next
}

export function reconcile(
  groups: Groups,
  live: { projects: (Project & { id: string })[]; sessions: LiveSession[] },
): Groups {
  const projects = new Map(live.projects.map(project => [project.id, project]))
  const sessions = new Map<string, Map<string, string>>()
  for (const session of live.sessions) {
    const titles = sessions.get(session.projectID) ?? new Map<string, string>()
    titles.set(session.id, session.title)
    sessions.set(session.projectID, titles)
  }

  const next = structuredClone(groups)
  for (const [projectID, project] of Object.entries(next.projects)) {
    const current = projects.get(projectID)
    project.alive = !!current
    if (current) {
      project.name = displayName(current)
      project.path = current.canonical
    }
    const titles = sessions.get(projectID)
    for (const [sessionID, session] of Object.entries(project.sessions)) {
      const title = titles?.get(sessionID)
      session.alive = title !== undefined
      if (title !== undefined) session.title = title
    }
  }
  return next
}
