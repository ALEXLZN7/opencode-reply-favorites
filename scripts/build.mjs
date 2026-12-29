import { existsSync, globSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import ts from "typescript"

/**
 * @param {string} pluginTomlText
 * @param {{ id?: string, name?: string, version: string }} packageJson
 */
export function validateManifest(pluginTomlText, packageJson) {
  const { id, version } = packageJson
  if (id !== "reply-favorites") {
    throw new Error("package.json id must be reply-favorites")
  }
  const header = pluginTomlText.split(/^[ \t]*\[/m, 1)[0]
  for (const [key, expected] of Object.entries({ id, version })) {
    const field = new RegExp(String.raw`^[ \t]*${key}[ \t]*=[ \t]*(["'])([^"'\r\n]+)\1[ \t]*(?:#.*)?$`, "m")
    if (!expected || header.match(field)?.[2] !== expected) {
      throw new Error(`plugin.toml ${key} must match package.json (${expected})`)
    }
  }
  return true
}

function build() {
  const root = dirname(import.meta.dirname)
  const source = join(root, "src/gui")
  const output = join(root, "gui")
  const cache = join(root, "node_modules/.cache/reply-favorites")
  const stage = join(cache, "stage")
  validateManifest(readFileSync(join(output, "plugin.toml"), "utf8"),
    JSON.parse(readFileSync(join(root, "package.json"), "utf8")))

  const files = new Set()
  for (const file of globSync(["**/*.ts", "icons/*.svg"], { cwd: source })) {
    if (file.endsWith(".d.ts")) continue
    const name = file.replace(/\.ts$/, ".js")
    const target = join(stage, name)
    mkdirSync(dirname(target), { recursive: true })
    const input = readFileSync(join(source, file))
    if (file.endsWith(".ts")) {
      const result = ts.transpileModule(input.toString(), {
        fileName: file,
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: false,
          ignoreDeprecations: "6.0",
        },
        reportDiagnostics: true,
      })
      for (const diagnostic of result.diagnostics ?? []) {
        if (diagnostic.category === ts.DiagnosticCategory.Error) {
          throw new Error(`${file}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")}`)
        }
      }
      writeFileSync(target, result.outputText)
    } else {
      writeFileSync(target, input)
    }
    files.add(name)
  }

  // Desktop watches gui/: publish dependencies first and the entry point last.
  if (!files.has("init.js")) throw new Error("Missing src/gui/init.ts")
  mkdirSync(join(output, "icons"), { recursive: true })
  for (const name of [...files].sort((a, b) => Number(a === "init.js") - Number(b === "init.js"))) {
    const target = join(output, name)
    const staged = join(stage, name)
    if (existsSync(target) && readFileSync(target).equals(readFileSync(staged))) continue
    mkdirSync(dirname(target), { recursive: true })
    renameSync(staged, target)
  }
  // Move obsolete generated files out of the watched tree, preserving them in cache.
  for (const name of globSync(["**/*.js", "icons/*.svg"], { cwd: output })) {
    if (files.has(name)) continue
    const archived = join(cache, "obsolete", name)
    mkdirSync(dirname(archived), { recursive: true })
    renameSync(join(output, name), archived)
  }
}

if (import.meta.main) build()
