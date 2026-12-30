import type { Entry, EntryPart } from "../gui/types"

export type SnapshotError =
  | { kind: "not_found" }
  | { kind: "not_assistant" }
  | { kind: "not_completed" }
  | { kind: "too_large" }

/**
 * Return the session's messages and projectID. The caller must supply
 * ctx.location.project.id when the session metadata lacks projectID.
 */
export interface MessageReader {
  (sessionID: string): Promise<{ messages: unknown[]; projectID: string }>
}

const maxEntryBytes = 2 * 1024 * 1024

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

function isPart(value: unknown): value is EntryPart {
  return record(value) && (value.type === "text" || value.type === "reasoning" || value.type === "tool")
}

function readable(parts: EntryPart[]): string[] {
  return parts.filter(part => part.type === "text").map(part => typeof part.text === "string" ? part.text : "")
}

export async function buildEntry(
  input: { sessionID: string; messageID: string },
  deps: { read: MessageReader; now: () => number; newId: () => string },
): Promise<{ ok: true; entry: Entry } | { ok: false; error: SnapshotError }> {
  const { messages, projectID } = await deps.read(input.sessionID)
  const index = messages.findIndex(item => record(item) && item.id === input.messageID)
  if (index < 0 || !record(messages[index])) return { ok: false, error: { kind: "not_found" } }
  const message = messages[index]
  if (message.type !== "assistant") return { ok: false, error: { kind: "not_assistant" } }

  // One reply in the UI is a turn: consecutive assistant steps, sometimes with system notices in
  // between. The host's message footer passes the turn's first assistant message; other callers
  // (the message menu, the model tool) may pass any step of it. Resolve every message id to the
  // same turn so dedupe and the footer's saved state agree, and snapshot the turn's last step
  // that finished with text.
  let start = index
  for (let j = index - 1; j >= 0; j--) {
    const prev = messages[j]
    if (record(prev) && prev.type === "assistant") start = j
    else if (!record(prev) || prev.type !== "system") break
  }
  let end = index
  for (let j = index + 1; j < messages.length; j++) {
    const next = messages[j]
    if (record(next) && next.type === "assistant") end = j
    else if (!record(next) || next.type !== "system") break
  }

  let chosen: Record<string, unknown> | undefined
  for (let j = end; j >= start; j--) {
    const candidate = messages[j]
    if (!record(candidate) || candidate.type !== "assistant") continue
    const completed = record(candidate.time) ? candidate.time.completed : undefined
    const parts = Array.isArray(candidate.content) ? candidate.content.filter(isPart) : []
    if (typeof completed === "number" && Number.isFinite(completed) && readable(parts).at(-1)?.trim()) {
      chosen = candidate
      break
    }
  }
  if (!chosen) return { ok: false, error: { kind: "not_completed" } }

  const root = messages[start]
  const parts = Array.isArray(chosen.content) ? chosen.content.filter(isPart) : []
  const texts = readable(parts)

  // Use the shortest possible generated fields to reject oversized input without allocating an ID.
  const entry: Entry = {
    id: "",
    projectID: typeof chosen.projectID === "string" ? chosen.projectID : projectID,
    sessionID: input.sessionID,
    messageID: record(root) && typeof root.id === "string" ? root.id : input.messageID,
    createdAt: 0,
    parts,
    text: texts.join("\n\n"),
    title: null,
    pinned: false,
    color: null,
    order: 0,
  }
  if (record(chosen.model)) {
    if (typeof chosen.model.id === "string") entry.model = chosen.model.id
    if (typeof chosen.model.providerID === "string") entry.provider = chosen.model.providerID
  }
  if (typeof chosen.cost === "number") entry.cost = chosen.cost
  if (record(chosen.tokens)) {
    entry.tokens = {}
    for (const key of ["input", "output", "reasoning"] as const) {
      const count = chosen.tokens[key]
      if (typeof count === "number") entry.tokens[key] = count
    }
  }
  if (Buffer.byteLength(JSON.stringify(entry), "utf8") > maxEntryBytes) {
    return { ok: false, error: { kind: "too_large" } }
  }
  entry.id = deps.newId()
  entry.createdAt = deps.now()
  const serialized = JSON.stringify(entry)
  if (Buffer.byteLength(serialized, "utf8") > maxEntryBytes) {
    return { ok: false, error: { kind: "too_large" } }
  }
  return { ok: true, entry: JSON.parse(serialized) }
}
