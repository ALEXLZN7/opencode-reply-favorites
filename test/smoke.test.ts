import { expect, test } from "vitest"
import { validateManifest } from "../scripts/build.mjs"

const pkg = { id: "reply-favorites", name: "opencode-reply-favorites", version: "0.1.0" }
const manifest = `id = "reply-favorites"
version = "0.1.0"`

test("accepts matching plugin id and version", () => {
  expect(validateManifest(manifest, pkg)).toBe(true)
})

test("rejects a different plugin id", () => {
  expect(() => validateManifest(manifest, { ...pkg, id: "probe" })).toThrow(/id/)
})

test("rejects a different plugin version", () => {
  expect(() => validateManifest(manifest, { ...pkg, version: "0.2.0" })).toThrow(/version/)
})
