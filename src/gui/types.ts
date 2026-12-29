export type EntryColor = "red" | "orange" | "yellow" | "green" | "cyan" | "blue" | "purple" | "pink"

export interface EntryPart {
  type: "text" | "reasoning" | "tool"
  [key: string]: unknown
}

export interface Entry {
  id: string
  projectID: string
  sessionID: string
  messageID: string
  createdAt: number
  model?: string
  provider?: string
  cost?: number
  tokens?: { input?: number; output?: number; reasoning?: number }
  /** 不可变快照 */
  parts: EntryPart[]
  text: string
  /** 可编辑元数据 */
  title: string | null
  pinned: boolean
  color: EntryColor | null
  order: number
}

export interface EntrySummary {
  id: string
  projectID: string
  sessionID: string
  messageID: string
  createdAt: number
  title: string
  preview: string
  model?: string
  pinned: boolean
  color: EntryColor | null
  order: number
}

export interface SessionGroup {
  title: string
  alive: boolean
}

export interface ProjectGroup {
  name: string
  path: string
  alive: boolean
  sessions: Record<string, SessionGroup>
}

export interface Groups {
  projects: Record<string, ProjectGroup>
}
