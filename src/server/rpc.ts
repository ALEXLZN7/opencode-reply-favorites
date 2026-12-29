import { Rpc } from "@opencode/plugin/rpc"
import { FavoriteError, type createService } from "./service"

function object(properties: Record<string, object>, required = Object.keys(properties)) {
  return { type: "object" as const, properties, required, additionalProperties: false }
}

const empty = object({})
const string = { type: "string" }
const number = { type: "number" }
const boolean = { type: "boolean" }
const metadata = {
  title: { type: ["string", "null"] },
  pinned: boolean,
  color: { enum: ["red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink", null] },
  order: number,
}
const common = {
  id: string, projectID: string, sessionID: string, messageID: string, createdAt: number, ...metadata,
}
const summary = object({ ...common, model: string, title: string, preview: string }, [...Object.keys(common), "preview"])
const entry = object({
  ...common, model: string, provider: string, cost: number,
  tokens: object({ input: number, output: number, reasoning: number }, []),
  text: string,
  parts: { type: "array", items: {
    type: "object", properties: { type: { enum: ["text", "reasoning", "tool"] } }, required: ["type"],
  } },
}, [...Object.keys(common), "text", "parts"])
const sessions = { type: "object", additionalProperties: object({ title: string, alive: boolean }) }
const groups = object({
  projects: { type: "object", additionalProperties: object({ name: string, path: string, alive: boolean, sessions }) },
})
const target = object({ entryID: string })
const errors = { not_found: empty }

export const ReplyFavorites = Rpc.define({
  id: "reply-favorites",
  methods: {
    add: {
      input: object({ sessionID: string, messageID: string }),
      output: object({ entry, created: boolean }),
      errors: { ...errors, not_assistant: empty, not_completed: empty, too_large: empty },
    },
    remove: { input: target, output: empty, errors },
    update: { input: object({ entryID: string, ...metadata }, ["entryID"]), output: object({ entry }), errors },
    batch: {
      input: object({ entryIDs: { type: "array", items: string }, color: metadata.color, remove: boolean }, ["entryIDs"]),
      output: object({ updated: number, removed: number }),
    },
    list: { input: empty, output: object({ groups, entries: { type: "array", items: summary } }) },
    get: { input: target, output: object({ entry }), errors },
    sync: { input: empty, output: object({ groups }) },
  },
  events: { "favorites.updated": { schema: empty } },
})

// JSON Schema is validated by the host, but handlers receive unknown.
function handler<T>(method: (input: T) => Promise<unknown>) {
  return async (input: unknown, context: { error: (type: "not_found", message: string, data: {}) => unknown }) => {
    try {
      return await method(input as T)
    } catch (error) {
      if (!(error instanceof FavoriteError) || error.kind !== "not_found") throw error
      return context.error(error.kind, error.message, {})
    }
  }
}

export function handlers(service: ReturnType<typeof createService>) {
  return {
    async add(input: unknown, context: { error: Rpc.ErrorFactory<typeof ReplyFavorites.methods.add> }) {
      try {
        return await service.add(input as Parameters<typeof service.add>[0])
      } catch (error) {
        if (!(error instanceof FavoriteError)) throw error
        return context.error(error.kind, error.message, {})
      }
    },
    remove: handler(service.remove),
    update: handler(service.update),
    get: handler(service.get),
    batch: (input: unknown) => service.batch(input as Parameters<typeof service.batch>[0]),
    list: () => service.list(),
    sync: () => service.sync(),
  }
}
