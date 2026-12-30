import type { Plugin } from "@opencode/plugin/promise/index"
import { FavoriteError, type createService } from "./service"
import type { MessageReader } from "./snapshot"

type Service = Pick<ReturnType<typeof createService>, "add"> & { read: MessageReader }

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

function latestReply(messages: unknown[]) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]
    if (!record(message) || message.type !== "assistant" || typeof message.id !== "string") continue
    if (!record(message.time) || !Number.isFinite(message.time.completed) || !Array.isArray(message.content)) continue
    const last = message.content.findLast((part: unknown) => record(part) && part.type === "text")
    if (typeof last?.text === "string" && last.text.trim()) return message.id
  }
}

const errors = {
  not_found: "This message was not found in the current session.",
  not_assistant: "Only assistant replies can be saved.",
  not_completed: "This assistant reply has not finished or has no text.",
  too_large: "This reply is larger than 2 MiB and cannot be saved.",
}

export function registerFavoriteTool(ctx: Pick<Plugin.Context, "tool">, service: Service) {
  return ctx.tool.transform(editor => {
    editor.namespace({ name: "favorites", description: "Save assistant replies." })
    editor.add({
      name: "favorite_reply",
      description: "Save an assistant reply from the current session. Without messageID, saves the latest finished assistant reply.",
      input: { type: "object", properties: { messageID: { type: "string" } }, additionalProperties: false },
      options: { namespace: "favorites", codemode: true },
      async execute(input, { sessionID }) {
        try {
          const { messageID } = input as { messageID?: string }
          const id = messageID ?? latestReply((await service.read(sessionID)).messages)
          if (id === undefined) return { content: "This session has no finished assistant reply yet." }
          const { entry, created } = await service.add({ sessionID, messageID: id })
          const title = entry.title || entry.text.trim().split(/\r?\n/, 1)[0]
          return { content: `${created ? "Saved" : "Already saved"}: ${title}` }
        } catch (error) {
          if (!(error instanceof FavoriteError)) throw error
          return { content: errors[error.kind] }
        }
      },
    })
  })
}
