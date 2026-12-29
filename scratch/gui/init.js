"use strict"

const plugin = require("@opencode/plugin")
const ui = require("@opencode/ui")

module.exports = plugin.defineWindow((ctx) => {
  const Server = ctx.GetService("Server")
  const System = ctx.GetService("System")

  ctx.AddPanel({
    id: "probe",
    title: "Probe",
    render: () => {
      task.spawn(async () => {
        const contract = String(plugin.contract)
        let rpcOk = false
        let note = ""
        try {
          const res = await Server.RpcAsync("probe", "ping", {})
          rpcOk = !!(res && res.ok)
          if (res && res.error) note = String(res.error)
        } catch (err) {
          note = String(err)
        }

        let copyText = "missing"
        try {
          if (typeof System.CopyText === "function") {
            System.CopyText("reply-favorites-probe")
            copyText = "ok"
          }
        } catch (err) {
          copyText = "error: " + String(err)
        }

        try {
          await Server.RpcAsync("probe", "report", { contract, rpcOk, copyText, note })
        } catch (err) {
          console.error("[probe] report failed", err)
        }
      })
      return ui.text("probe running")
    },
  })
})
