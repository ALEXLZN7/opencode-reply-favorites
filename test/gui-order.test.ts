import { expect, test } from "vitest"
import { filterEntries, moveWithin, sortEntries } from "../src/gui/order"
import type { EntrySummary } from "../src/gui/types"

const a: EntrySummary = { id: "a", projectID: "p", sessionID: "s", messageID: "m2",
  title: "", preview: "", createdAt: 3, pinned: false, color: "red", order: 2 }
const b = { ...a, id: "b", createdAt: 2, messageID: "m1", color: null, order: 1 }
const c = { ...a, id: "c", createdAt: 4, messageID: "m3", order: 0 }
const pin = { ...c, id: "pin", pinned: true, createdAt: 1, order: 5 }
const other = { ...b, id: "other", sessionID: "other" }
const items = [a, b, pin, c]

test("all, pinned and color filters", () => {
  expect(filterEntries(items, "all")).toEqual(items)
  expect(filterEntries(items, "pinned")).toEqual([pin])
  expect(filterEntries(items, "red")).toEqual([a, pin, c])
})

test("every sort keeps pins first without mutating the source", () => {
  expect(sortEntries(items, "newest")).toEqual([pin, c, a, b])
  expect(sortEntries(items, "conversation")).toEqual([pin, b, a, c])
  expect(sortEntries(items, "manual")).toEqual([pin, c, b, a])
  expect(items).toEqual([a, b, pin, c])
})

test("placements only permute matching slots", () => {
  expect(moveWithin(items, "a", "c", "before")).toEqual([b, a, pin, c])
  expect(moveWithin(items, "c", "a", "after")).toEqual([a, c, pin, b])
  expect(moveWithin(items, "a", "c", "inside")).toEqual([b, c, pin, a])
  expect(moveWithin([a, other, b], "b", "a", "inside")).toEqual([b, other, a])
  expect(moveWithin(items, "a", "pin", "after")).toBe(items)
  const sessions = [a, other]
  expect(moveWithin(sessions, "a", "other", "inside")).toBe(sessions)
})
