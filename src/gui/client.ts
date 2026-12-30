import { t } from "./messages"
import type { Entry, EntrySummary, Groups } from "./types"

type Target = { entryID: string }
type Edit = Partial<Pick<Entry, "title" | "pinned" | "color" | "order">>
type ResponseBody<T> = { output?: T; type?: string; message?: string }

export function createClient(server: ServerService) {
  async function call<T>(method: string, input: object): Promise<T> {
    let res: ServerResponse<ResponseBody<T>>
    try {
      res = await server.RpcAsync<ResponseBody<T>>("reply-favorites", method, input)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      throw Object.assign(new Error(message), { type: "rpc_error" })
    }
    const body = res.json
    if (res.ok && body?.output != null) return body.output
    const message = body?.message ?? res.error ?? t("client.rpcFailed", { method, status: res.status })
    throw Object.assign(new Error(message), { type: body?.type ?? "rpc_error" })
  }

  return {
    add: (input: Pick<Entry, "sessionID" | "messageID">) => call<{ entry: Entry; created: boolean }>("add", input),
    remove: (input: Target) => call<Record<string, never>>("remove", input),
    update: (input: Target & Edit) => call<{ entry: Entry }>("update", input),
    batch: (input: { entryIDs: string[]; color?: Entry["color"]; remove?: boolean }) =>
      call<{ updated: number; removed: number }>("batch", input),
    list: () => call<{ groups: Groups; entries: EntrySummary[] }>("list", {}),
    get: (input: Target) => call<{ entry: Entry }>("get", input),
    sync: () => call<{ groups: Groups }>("sync", {}),
  }
}

export type Client = ReturnType<typeof createClient>
