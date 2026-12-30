import { expect, test } from "vitest"
import plugin from "../src/server/index"
import type { handlers } from "../src/server/rpc"

type Tool = {
  execute(input: { messageID?: string }, context: { sessionID: string }): Promise<{ content: string }>
}

async function fixture() {
  let tool!: Tool, namespace: unknown, rpc!: ReturnType<typeof handlers>
  const data = new Map<string, unknown>()
  const dispose = async () => {}
  const cleanup = await plugin.setup({
    location: { project: { id: "p", canonical: "/example" } },
    storage: {
      get: async (key: string) => data.get(key),
      set: async (key: string, value: unknown) => data.set(key, value),
      scan: async ({ prefix }: { prefix: string }) => ({
        entries: [...data].filter(([key]) => key.startsWith(prefix)).map(([key, value]) => ({ key, value })),
      }),
    },
    session: {
      get: async () => ({ projectID: "p" }),
      context: async ({ sessionID }: { sessionID: string }) => {
        const reply = (id: string, text: string) => ({
          id, type: "assistant", time: { completed: 1 }, content: [{ type: "text", text }],
        })
        const pending = { ...reply("pending", "正在生成"), time: {} }
        const user = (id: string) => ({ id, type: "user", text: "提问" })
        return sessionID === "empty" ? [pending] : [
          reply("old", "旧回复"), user("question-old"),
          reply("latest", `${sessionID} 首行\n第二行`), user("user"),
          reply("blank", " "), pending,
        ]
      },
    },
    rpc: { register: async (_definition: unknown, impl: typeof rpc) => {
      rpc = impl
      return { dispose, events: { emit: dispose } }
    } },
    event: { subscribe: async function* () {} },
    tool: { transform: async (edit: (editor: unknown) => void) => {
      edit({ namespace: (value: unknown) => { namespace = value }, add: (value: Tool) => { tool = value } })
      return { dispose }
    } },
  } as unknown as Parameters<typeof plugin.setup>[0])
  return { tool, namespace, list: rpc.list, cleanup }
}

test("registers favorite_reply with only an optional messageID", async ({ onTestFinished }) => {
  const { tool, namespace, cleanup } = await fixture()
  onTestFinished(async () => { await cleanup?.() })
  expect(namespace).toMatchObject({ name: "favorites" })
  expect(tool).toMatchObject({ name: "favorite_reply", options: { namespace: "favorites", codemode: true } })
  expect(tool).toHaveProperty("input", {
    type: "object", properties: { messageID: { type: "string" } }, additionalProperties: false,
  })
})

test("defaults to the last completed assistant reply in each execution session", async ({ onTestFinished }) => {
  const { tool, list, cleanup } = await fixture()
  onTestFinished(async () => { await cleanup?.() })
  for (const sessionID of ["first", "second"]) {
    expect(await tool.execute({}, { sessionID })).toEqual({ content: `Saved: ${sessionID} 首行` })
  }
  expect((await list()).entries).toMatchObject([
    { sessionID: "first", messageID: "latest" }, { sessionID: "second", messageID: "latest" },
  ])
})

test("explains invalid selections without adding a favorite", async ({ onTestFinished }) => {
  const { tool, list, cleanup } = await fixture()
  onTestFinished(async () => { await cleanup?.() })
  expect((await tool.execute({ messageID: "user" }, { sessionID: "s" })).content).toContain("assistant")
  expect((await tool.execute({}, { sessionID: "empty" })).content).toContain("no finished")
  expect((await list()).entries).toHaveLength(0)
})

test("explicit messageID overrides latest and retries do not duplicate entries", async ({ onTestFinished }) => {
  const { tool, list, cleanup } = await fixture()
  onTestFinished(async () => { await cleanup?.() })
  const run = () => tool.execute({ messageID: "old" }, { sessionID: "s" })
  expect(await run()).toEqual({ content: "Saved: 旧回复" })
  expect((await run()).content).toContain("Already saved")
  expect((await list()).entries).toMatchObject([{ sessionID: "s", messageID: "old" }])
})
