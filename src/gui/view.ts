import type { EntryColor } from "./types"

export type View = {
  filter: "all" | "pinned" | EntryColor
  sort: "newest" | "conversation" | "manual"
  compact: boolean
}

export const defaultView: View = { filter: "all", sort: "newest", compact: false }
const filters: View["filter"][] = ["all", "pinned", "red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink"]
const sorts: View["sort"][] = ["newest", "conversation", "manual"]

export function readView(raw: unknown): View {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return defaultView
  const view = raw as View
  if (!filters.includes(view.filter) || !sorts.includes(view.sort) || typeof view.compact !== "boolean") {
    return defaultView
  }
  return view
}
