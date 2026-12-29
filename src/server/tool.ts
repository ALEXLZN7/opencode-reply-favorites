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
  not_found: "在当前会话中找不到这条消息。",
  not_assistant: "只能收藏助手回复。",
  not_completed: "这条助手回复尚未完成或没有正文。",
  too_large: "这条回复超过 2 MiB，无法收藏。",
}

export function registerFavoriteTool(ctx: Pick<Plugin.Context, "tool">, service: Service) {
  return ctx.tool.transform(editor => {
    editor.namespace({ name: "favorites", description: "收藏助手回复。" })
    editor.add({
      name: "favorite_reply",
      description: "收藏当前会话的助手回复。省略 messageID 时收藏最近一条已完成的助手回复。",
      input: { type: "object", properties: { messageID: { type: "string" } }, additionalProperties: false },
      options: { namespace: "favorites", codemode: true },
      async execute(input, { sessionID }) {
        try {
          const { messageID } = input as { messageID?: string }
          const id = messageID ?? latestReply((await service.read(sessionID)).messages)
          if (id === undefined) return { content: "当前会话没有已完成的助手回复。" }
          const { entry, created } = await service.add({ sessionID, messageID: id })
          const title = entry.title || entry.text.trim().split(/\r?\n/, 1)[0]
          return { content: `${created ? "已收藏" : "已在收藏夹"}：${title}` }
        } catch (error) {
          if (!(error instanceof FavoriteError)) throw error
          return { content: errors[error.kind] }
        }
      },
    })
  })
}
