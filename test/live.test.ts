import { expect, test, vi } from "vitest"
import type { Groups } from "../src/gui/types"
import { reconcile } from "../src/server/groups"
import { createLive } from "../src/server/live"

type Context = Parameters<typeof createLive>[0]

const current = { id: "p1", canonical: "C:\\work\\current" }
const done = (data: unknown[] = [], next: string | null = null) => ({ data, cursor: { next } })
const sess = (id: string, title?: string, projectID?: string) => ({
  id,
  ...(title === undefined ? {} : { title }),
  ...(projectID === undefined ? {} : { projectID }),
})

function host(pages: Record<string, (cursor: string | undefined) => unknown>) {
  const list = vi.fn(async ({ project, cursor }: { project?: string; cursor?: string }) => {
    const page = pages[project ?? ""]
    return page ? page(cursor) : done()
  })
  const groups: Groups = {
    projects: {
      p1: { name: "Current", path: "C:\\work\\current", alive: true, sessions: { s1: { title: "one", alive: true } } },
      p2: {
        name: "Other", path: "C:\\work\\other", alive: true,
        sessions: { s2: { title: "two", alive: true }, s3: { title: "three", alive: true } },
      },
    },
  }
  const ctx = { location: { project: current }, session: { list } } as unknown as Context
  const live = createLive(ctx, { getGroups: async () => structuredClone(groups) })
  return { list, live, groups }
}

test("the current project stays live even when it lists no sessions", async () => {
  const { live, list, groups } = host({ p1: () => done() })
  const result = await live()
  expect(result.projects).toEqual([{ id: "p1", canonical: "C:\\work\\current", name: "Current" }])
  expect(result.sessions).toEqual([])
  // The other project lists successfully empty too, and is dropped rather than kept alive.
  expect(list.mock.calls).toEqual([
    [{ project: "p1", limit: 100, cursor: undefined }],
    [{ project: "p2", limit: 100, cursor: undefined }],
  ])
  const next = reconcile(groups, result)
  expect(next.projects.p1?.alive).toBe(true)
  expect(next.projects.p1?.sessions.s1?.alive).toBe(false)
})

test("a project that still lists its saved sessions stays live with its fresh titles", async () => {
  const { live, list, groups } = host({
    p1: () => done(),
    p2: () => done([
      sess("s2", "Renamed two", "p2"),
      sess("s3", undefined, "p2"),
      sess("extra", "New session", "p2"),
      sess("s9", "Missing project"),
    ]),
  })
  const result = await live()
  expect(result.projects).toEqual([
    { id: "p1", canonical: "C:\\work\\current", name: "Current" },
    { id: "p2", canonical: "C:\\work\\other", name: "Other" },
  ])
  expect(result.sessions).toEqual([
    { id: "s2", projectID: "p2", title: "Renamed two" },
    { id: "s3", projectID: "p2", title: "three" },
  ])
  expect(list.mock.calls).toContainEqual([{ project: "p2", limit: 100, cursor: undefined }])
  const next = reconcile(groups, result)
  expect(next.projects.p2?.sessions.s2).toEqual({ title: "Renamed two", alive: true })
  expect(next.projects.p2?.sessions.s3).toEqual({ title: "three", alive: true })
})

test("a project that lists successfully without any saved session is dropped so reconcile marks it dead", async () => {
  const { live, groups } = host({
    p1: () => done(),
    p2: () => done([sess("extra", "New session", "p2")]),
  })
  const result = await live()
  expect(result.projects.map(project => project.id)).toEqual(["p1"])
  const next = reconcile(groups, result)
  expect(next.projects.p1?.alive).toBe(true)
  expect(next.projects.p2?.alive).toBe(false)
  expect(next.projects.p2?.sessions.s2?.alive).toBe(false)
  expect(next.projects.p2?.sessions.s3?.alive).toBe(false)
})

test("a failed listing retains the last known project and session state", async () => {
  const { live, groups } = host({
    p1: () => done(),
    p2: () => { throw new Error("offline") },
  })
  const result = await live()
  expect(result.projects).toEqual([
    { id: "p1", canonical: "C:\\work\\current", name: "Current" },
    { id: "p2", canonical: "C:\\work\\other", name: "Other" },
  ])
  expect(result.sessions).toEqual([
    { id: "s2", projectID: "p2", title: "two" },
    { id: "s3", projectID: "p2", title: "three" },
  ])
  expect(reconcile(groups, result).projects.p2?.alive).toBe(true)
})

test("a failure on a later page does not adopt the partial listing", async () => {
  const { live } = host({
    p1: () => done(),
    p2: cursor => {
      if (cursor === undefined) return { data: [sess("s2", "Changed", "p2")], cursor: { next: "page2" } }
      throw new Error("second page failed")
    },
  })
  const result = await live()
  expect(result.projects.map(project => project.id)).toEqual(["p1", "p2"])
  expect(result.sessions).toEqual([
    { id: "s2", projectID: "p2", title: "two" },
    { id: "s3", projectID: "p2", title: "three" },
  ])
})

test("listing follows the cursor until it ends", async () => {
  const { live, list } = host({
    p1: () => done(),
    p2: cursor => cursor === undefined
      ? { data: [sess("s2", "two", "p2")], cursor: { next: "c2" } }
      : { data: [sess("s3", "three renamed", "p2")], cursor: { next: null } },
  })
  const result = await live()
  expect(result.sessions).toEqual([
    { id: "s2", projectID: "p2", title: "two" },
    { id: "s3", projectID: "p2", title: "three renamed" },
  ])
  expect(list.mock.calls).toEqual([
    [{ project: "p1", limit: 100, cursor: undefined }],
    [{ project: "p2", limit: 100, cursor: undefined }],
    [{ project: "p2", limit: 100, cursor: "c2" }],
  ])
})
