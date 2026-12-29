import { expect, test } from "vitest"
import { defaultView, readView } from "../src/gui/view"

test("valid filters and sort modes survive storage", () => {
  for (const filter of ["all", "pinned", "red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink"]) {
    for (const sort of ["newest", "conversation", "manual"]) {
      const view = { filter, sort, compact: true }
      expect(readView(view)).toEqual(view)
    }
  }
  expect(readView({ filter: "pink", sort: "manual", compact: false }).filter).toBe("pink")
})

test("missing or invalid preferences reset the entire view", () => {
  expect(defaultView).toEqual({ filter: "all", sort: "newest", compact: false })
  const valid = { filter: "blue", sort: "manual", compact: true }
  for (const raw of [undefined, null, {}, { ...valid, filter: "gray" },
    { ...valid, sort: "oldest" }, { ...valid, compact: 1 }]) {
    expect(readView(raw)).toEqual(defaultView)
  }
})
