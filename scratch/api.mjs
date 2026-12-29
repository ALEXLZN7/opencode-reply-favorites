// 一次性 API 调用助手：避开 PowerShell 5.1 传引号给原生程序时的破坏。
// 用法： $env:OC_METHOD="post"; $env:OC_PATH="/api/session"; $env:OC_BODY='{"directory":"C:/Users/HP"}'; node scratch/api.mjs
import { execFileSync } from "node:child_process"

const exe = "C:/Users/HP/AppData/Roaming/npm/node_modules/@opencode/cli/bin/opencode.exe"
const method = process.env.OC_METHOD ?? "get"
const path = process.env.OC_PATH
const body = process.env.OC_BODY
const extra = process.env.OC_EXTRA ? process.env.OC_EXTRA.split(" ").filter(Boolean) : []

const args = ["api", method, path, ...extra]
if (body) args.push("--data", body)

try {
  const out = execFileSync(exe, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
  process.stdout.write(out)
} catch (err) {
  process.stdout.write(String(err.stdout ?? ""))
  process.stderr.write(String(err.stderr ?? ""))
  process.exit(err.status ?? 1)
}
