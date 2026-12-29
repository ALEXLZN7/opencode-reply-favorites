import { expect, test } from "vitest"
import { applyProjectUpdated, applySessionDeleted, applySessionRenamed, displayName, reconcile } from "../src/server/groups"

function fixture() {
  return {
    projects: {
      a: { name: "one", path: "/one", alive: true, sessions: { x: { title: "X", alive: true } } },
      b: {
        name: "two", path: "/two", alive: true,
        sessions: { y: { title: "Y", alive: true }, z: { title: "Z", alive: true } },
      },
    },
  }
}

test("displayName prefers a nonempty name and handles both path separators", () => {
  expect(displayName({ name: "Custom", canonical: "/work/foo" })).toBe("Custom")
  expect(displayName({ canonical: "C:\\Users\\HP\\foo" })).toBe("foo")
  expect(displayName({ name: "", canonical: "/work/bar/" })).toBe("bar")
})

test("rename finds a session across projects and changes only its title", () => {
  const groups = fixture()
  const expected = fixture()
  expected.projects.b.sessions.y.title = "New"
  expect(applySessionRenamed(groups, { sessionID: "y", title: "New" })).toEqual(expected)
  expect(groups).toEqual(fixture())
})

test("unknown events return a new table without adding groups", () => {
  const groups = fixture()
  for (const next of [
    applySessionRenamed(groups, { sessionID: "unknown", title: "New" }),
    applySessionDeleted(groups, { sessionID: "unknown" }),
    applyProjectUpdated(groups, { projectID: "unknown", canonical: "/new" }),
  ]) {
    expect(next === groups).toBe(false)
    expect(next).toEqual(fixture())
  }
})

test("deletion keeps the title and marks only the matching session dead", () => {
  const groups = fixture()
  const expected = fixture()
  expected.projects.b.sessions.z.alive = false
  expect(applySessionDeleted(groups, { sessionID: "z" })).toEqual(expected)
  expect(groups).toEqual(fixture())
})

test("project update preserves sessions and follows a directory move without a name", () => {
  const groups = fixture()
  const named = applyProjectUpdated(groups, { projectID: "b", name: "Custom", canonical: "/new" })
  expect(named.projects.b).toEqual({ ...fixture().projects.b, name: "Custom", path: "/new" })
  const moved = applyProjectUpdated(named, { projectID: "b", canonical: "D:\\moved" })
  const expected = fixture()
  expected.projects.b.name = "moved"
  expected.projects.b.path = "D:\\moved"
  expect(moved).toEqual(expected)
  expect(groups).toEqual(fixture())
})

test("reconcile refreshes tracked groups, preserves missing names and ignores live-only records", () => {
  const groups = fixture()
  groups.projects.b.alive = false
  groups.projects.b.sessions.y.alive = false
  const before = structuredClone(groups)
  const next = reconcile(groups, {
    projects: [{ id: "b", canonical: "/moved" }, { id: "c", canonical: "/extra" }],
    sessions: [
      { id: "y", projectID: "b", title: "New" },
      { id: "extra", projectID: "b", title: "Extra" },
      { id: "z", projectID: "c", title: "Other project" },
    ],
  })
  expect(next.projects).toEqual({
    a: { name: "one", path: "/one", alive: false, sessions: { x: { title: "X", alive: false } } },
    b: {
      name: "moved", path: "/moved", alive: true,
      sessions: { y: { title: "New", alive: true }, z: { title: "Z", alive: false } },
    },
  })
  expect(groups).toEqual(before)
})

test("reconcile keeps distinct project IDs with the same display name", () => {
  const next = reconcile(fixture(), {
    projects: [{ id: "a", canonical: "/one", name: "Same" }, { id: "b", canonical: "/two", name: "Same" }],
    sessions: [],
  })
  expect(next.projects.a?.name).toBe("Same")
  expect(next.projects.b?.name).toBe("Same")
  expect(next.projects.a?.path).toBe("/one")
  expect(next.projects.b?.path).toBe("/two")
})
