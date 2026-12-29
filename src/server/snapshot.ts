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

export async function buildEntry(
  input: { sessionID: string; messageID: string },
  deps: { read: MessageReader; now: () => number; newId: () => string },
): Promise<{ ok: true; entry: Entry } | { ok: false; error: SnapshotError }> {
  const { messages, projectID } = await deps.read(input.sessionID)
  const message = messages.find(item => record(item) && item.id === input.messageID)
  if (!record(message)) return { ok: false, error: { kind: "not_found" } }
  if (message.type !== "assistant") return { ok: false, error: { kind: "not_assistant" } }

  const completed = record(message.time) ? message.time.completed : undefined
  const parts = Array.isArray(message.content) ? message.content.filter(isPart) : []
  const texts = parts.filter(part => part.type === "text").map(part => typeof part.text === "string" ? part.text : "")
  if (typeof completed !== "number" || !Number.isFinite(completed) || !texts.at(-1)?.trim()) {
    return { ok: false, error: { kind: "not_completed" } }
  }

  // Use the shortest possible generated fields to reject oversized input without allocating an ID.
  const entry: Entry = {
    id: "",
    projectID: typeof message.projectID === "string" ? message.projectID : projectID,
    sessionID: input.sessionID,
    messageID: input.messageID,
    createdAt: 0,
    parts,
    text: texts.join("\n\n"),
    title: null,
    pinned: false,
    color: null,
    order: 0,
  }
  if (record(message.model)) {
    if (typeof message.model.id === "string") entry.model = message.model.id
    if (typeof message.model.providerID === "string") entry.provider = message.model.providerID
  }
  if (typeof message.cost === "number") entry.cost = message.cost
  if (record(message.tokens)) {
    entry.tokens = {}
    for (const key of ["input", "output", "reasoning"] as const) {
      const count = message.tokens[key]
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
