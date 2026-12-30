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

async function snapshot(message: unknown, messageID = input.messageID, expectedCalls = 0) {
  let ids = 0
  let times = 0
  const result = await buildEntry({ ...input, messageID }, {
    read: async sessionID => {
      expect(sessionID).toBe("session")
      return { messages: [user, message], projectID: "session-project" }
    },
    now: () => { times++; return 30 },
    newId: () => { ids++; return "favorite" },
  })
  expect(ids).toBe(result.ok ? 1 : expectedCalls)
  expect(times).toBe(result.ok ? 1 : expectedCalls)
  return result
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

test("counts UTF-8 bytes of the entire entry including metadata at the 2 MiB boundary", async () => {
  const tool = { type: "tool", state: { output: "" } }
  const content = [tool, text]
  const message = { ...assistant, content, model: { id: "模型", providerID: "p" } }
  const entry = {
    ...input, id: "favorite", createdAt: 30, projectID: "session-project", model: "模型", provider: "p",
    parts: content, text: "first", title: null, pinned: false, color: null, order: 0,
  }
  const remaining = 2 * 1024 * 1024 - Buffer.byteLength(JSON.stringify(entry), "utf8")
  tool.state.output = "中".repeat(Math.floor(remaining / 3)) + "x".repeat(remaining % 3)
  expect((await snapshot(message)).ok).toBe(true)
  tool.state.output += "x"
  const result = await snapshot(message, input.messageID, 1)
  expect(result.ok).toBe(false)
  expect(result).toEqual({ ok: false, error: { kind: "too_large" } })
})

test("rejects oversized Chinese tool output before requesting identity or time", async () => {
  const content = [{ type: "tool", state: { output: "中".repeat(800_000) } }, text]
  const result = await snapshot({ ...assistant, content })
  expect(result.ok).toBe(false)
  expect(result).toEqual({ ok: false, error: { kind: "too_large" } })
})

test("counts text stored both in parts and in the preview before requesting identity or time", async () => {
  const content = [{ type: "text", text: "x".repeat(1024 * 1024) }]
  const result = await snapshot({ ...assistant, content })
  expect(result.ok).toBe(false)
  expect(result).toEqual({ ok: false, error: { kind: "too_large" } })
})

// The host's message footer passes the turn's first assistant message, which is often a tool
// step with no text; the snapshot must still come from the turn's final finished text.
function turn(messages: unknown[], messageID: string) {
  return buildEntry({ sessionID: "session", messageID }, {
    read: async () => ({ messages, projectID: "p" }),
    now: () => 30, newId: () => "favorite",
  })
}

test("any step of a turn resolves to the turn's first message and the last finished text", async () => {
  const messages = [
    user,
    { id: "step-1", type: "assistant", time: { completed: 1 }, content: [{ type: "tool" }] },
    { id: "step-2", type: "assistant", time: { completed: 2 }, content: [{ type: "reasoning", text: "think" }, { type: "text", text: "draft" }] },
    { id: "step-3", type: "assistant", time: { completed: 3 }, content: [{ type: "tool" }] },
    { id: "step-4", type: "assistant", time: { completed: 4 }, content: [{ type: "text", text: "final" }] },
    { id: "idle", type: "idle" },
  ]
  for (const id of ["step-1", "step-4"]) {
    const result = await turn(messages, id)
    expect(result.ok && { messageID: result.entry.messageID, text: result.entry.text }).toEqual({ messageID: "step-1", text: "final" })
  }
})

test("a system notice inside a turn does not split it", async () => {
  const messages = [
    user,
    { id: "step-1", type: "assistant", time: { completed: 1 }, content: [{ type: "tool" }] },
    { id: "notice", type: "system", text: "catalog updated" },
    { id: "step-2", type: "assistant", time: { completed: 2 }, content: [{ type: "text", text: "answer" }] },
  ]
  const result = await turn(messages, "step-1")
  expect(result.ok && [result.entry.messageID, result.entry.text]).toEqual(["step-1", "answer"])
})

test("a turn without finished text is rejected even after an earlier reply", async () => {
  const messages = [
    user,
    { id: "answer", type: "assistant", time: { completed: 1 }, content: [{ type: "text", text: "earlier" }] },
    { id: "next", type: "user", text: "more" },
    { id: "tool-only", type: "assistant", time: { completed: 2 }, content: [{ type: "tool" }] },
  ]
  expect(await turn(messages, "tool-only")).toEqual({ ok: false, error: { kind: "not_completed" } })
  expect(await turn(messages, "answer")).toMatchObject({ ok: true, entry: { messageID: "answer", text: "earlier" } })
})
