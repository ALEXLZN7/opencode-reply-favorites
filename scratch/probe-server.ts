import { Plugin } from "@opencode/plugin"
import { Rpc } from "@opencode/plugin/rpc"
import { existsSync, readFileSync, writeFileSync } from "node:fs"

const LOG = "C:\\Users\\HP\\opencode-favorites\\scratch\\probe-log.json"

function read(): Record<string, unknown>[] {
  try {
    return existsSync(LOG) ? JSON.parse(readFileSync(LOG, "utf8")) : []
  } catch {
    return []
  }
}

function push(rec: Record<string, unknown>) {
  const all = read()
  all.push({ at: Date.now(), ...rec })
  writeFileSync(LOG, JSON.stringify(all, null, 2))
}

const Probe = Rpc.define({
  id: "probe",
  methods: {
    ping: {
      input: { type: "object", additionalProperties: false },
      output: {
        type: "object",
        properties: { pong: { type: "boolean" } },
        required: ["pong"],
        additionalProperties: false,
      },
    },
    report: {
      input: {
        type: "object",
        properties: {
          contract: { type: "string" },
          rpcOk: { type: "boolean" },
          copyText: { type: "string" },
          note: { type: "string" },
        },
        additionalProperties: false,
      },
      output: { type: "object", additionalProperties: false },
    },
  },
  events: {},
})

export default Plugin.define({
  id: "reply-favorites-probe",
  async setup(ctx) {
    push({
      kind: "setup",
      version: ctx.app?.version,
      location: ctx.location,
    })

    try {
      const written = { projectID: ctx.location?.project?.id ?? null, at: Date.now() }
      await ctx.storage.set("probe", written)
      const back = await ctx.storage.get("probe")
      push({ kind: "storage-immediate", written, back })
      const page = await ctx.storage.scan({ prefix: "probe", limit: 10 })
      push({ kind: "storage-scan", entries: page.entries })
      setTimeout(async () => {
        try {
          const later = await ctx.storage.get("probe")
          push({ kind: "storage-delayed", back: later })
        } catch (err) {
          push({ kind: "storage-delayed", error: String(err) })
        }
      }, 4000)
    } catch (err) {
      push({ kind: "storage-error", error: String(err) })
    }

    const controller = new AbortController()
    void (async () => {
      try {
        for await (const event of ctx.event.subscribe({ signal: controller.signal })) {
          const type = (event as { type?: string }).type ?? ""
          const interesting =
            type === "session.created" ||
            type === "session.renamed" ||
            type === "session.deleted" ||
            type === "project.updated"
          if (interesting) {
            push({
              kind: "event",
              type,
              location: (event as { location?: unknown }).location,
              data: (event as { data?: unknown }).data,
            })
          }
        }
      } catch (err) {
        push({ kind: "event-stream-error", error: String(err) })
      }
    })()

    try {
      await ctx.rpc.register(Probe, {
        ping: async () => ({ pong: true }),
        report: async (input) => {
          push({ kind: "gui-report", ...(input as Record<string, unknown>) })
          return {}
        },
      })
      push({ kind: "rpc-registered", ok: true })
    } catch (err) {
      push({ kind: "rpc-register-error", error: String(err) })
    }

    return () => controller.abort()
  },
})
