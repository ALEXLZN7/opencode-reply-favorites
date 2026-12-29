import { expect, test } from "vitest"
import { buildEntry } from "../src/server/snapshot"

const input = { sessionID: "session", messageID: "answer" }
const user = { id: "question", type: "user", text: "hello" }
const text = { type: "text", text: "first" }
const assistant = {
  id: "answer",
  type: "assistant",
  time: { created: 10, completed: 20 },
  content: [text],
}

function snapshot(message: unknown, messageID = input.messageID) {
  return buildEntry({ ...input, messageID }, {
    read: async sessionID => {
      expect(sessionID).toBe("session")
      return { messages: [user, message], projectID: "session-project" }
    },
    now: () => 30,
    newId: () => "favorite",
  })
}

test("copies all supported parts in order and joins only text, with fresh entry defaults", async () => {
  const tool = { type: "tool", id: "call", name: "read", executed: true, state: { output: "original" } }
  const content = [text, { type: "reasoning", text: "thinking" }, tool, { type: "text", text: "second" }]
  const result = await snapshot({
    ...assistant, content, model: { id: "m", providerID: "p" }, cost: 0.012,
    tokens: { input: 0, output: 12, reasoning: 2, cache: { read: 3, write: 4 } },
  })
  expect(result).toEqual({
    ok: true,
    entry: {
      ...input, id: "favorite", createdAt: 30, projectID: "session-project",
      model: "m", provider: "p", cost: 0.012, tokens: { input: 0, output: 12, reasoning: 2 },
      parts: content, text: "first\n\nsecond", title: null, pinned: false, color: null, order: 0,
    },
  })
  tool.state.output = "modified"
  if (result.ok) expect(result.entry.parts[2]?.state).toEqual({ output: "original" })
})

test("prefers the message project over the reader fallback", async () => {
  const result = await snapshot({ ...assistant, projectID: "message-project" })
  expect(result.ok && result.entry.projectID).toBe("message-project")
})

test("rejects missing messages", async () => {
  expect(await snapshot(assistant, "missing")).toEqual({ ok: false, error: { kind: "not_found" } })
})

test("rejects user messages", async () => {
  expect(await snapshot(assistant, "question")).toEqual({ ok: false, error: { kind: "not_assistant" } })
})

for (const completed of [undefined, "20", NaN, Infinity]) {
  test(`rejects completed=${String(completed)} without a finite timestamp`, async () => {
    const result = await snapshot({ ...assistant, time: { created: 10, completed }, finish: "stop" })
    expect(result).toEqual({ ok: false, error: { kind: "not_completed" } })
  })
}

for (const content of [[{ type: "reasoning", text: "only" }], [text, { type: "text", text: "" }],
  [text, { type: "text", text: "  " }]]) {
  test(`rejects missing or blank final text: ${JSON.stringify(content)}`, async () => {
    expect(await snapshot({ ...assistant, content })).toEqual({ ok: false, error: { kind: "not_completed" } })
  })
}

test("allows exactly 2 MB of serialized parts and rejects one more character without an entry", async () => {
  const tool = { type: "tool", state: { output: "" } }
  const content = [tool, text]
  tool.state.output = "中".repeat(2 * 1024 * 1024 - JSON.stringify(content).length)
  expect((await snapshot({ ...assistant, content })).ok).toBe(true)
  tool.state.output += "x"
  expect(await snapshot({ ...assistant, content })).toEqual({ ok: false, error: { kind: "too_large" } })
})
