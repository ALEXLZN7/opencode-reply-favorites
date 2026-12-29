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

test("requires an explicit package id even when the package name matches", () => {
  const { name, version } = pkg
  expect(() => validateManifest(manifest, { name, version })).toThrow(/id/)
})

test("rejects matching ids that differ from the server id", () => {
  const probe = manifest.replace(pkg.id, "probe")
  expect(() => validateManifest(probe, { ...pkg, id: "probe" })).toThrow(/id/)
})

test("rejects a manifest id that differs from the fixed package id", () => {
  expect(() => validateManifest(manifest.replace(pkg.id, "probe"), pkg)).toThrow(/id/)
})

test("accepts single-quoted TOML id and version", () => {
  expect(validateManifest(manifest.replaceAll('"', "'"), pkg)).toBe(true)
})
