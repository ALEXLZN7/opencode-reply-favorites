import plugin = require("@opencode/plugin")
import ui = require("@opencode/ui")

import { createClient } from "./client"
import { registerPanel } from "./panel"

export = plugin.defineWindow(ctx => {
  const { Server, Layout, Sessions } = ctx.services
  const client = createClient(Server)
  registerPanel(ctx, ui, client)
  const run = () => Layout.OpenPanel("favorites", { sessionId: Sessions.Routed()?.id })
  ctx.AddCommand({ id: "open", title: "打开收藏夹", group: "收藏夹", bind: "ctrl+shift+f", run })
  ctx.AddTitlebarItem({
    id: "open",
    show: () => ({ icon: "reply-favorites:bookmark", label: "收藏夹" }),
    run,
  })
})
