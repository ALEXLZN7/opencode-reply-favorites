import plugin = require("@opencode/plugin")
import ui = require("@opencode/ui")

export = plugin.defineWindow(ctx => ctx.AddPanel({
  id: "favorites",
  title: "收藏夹",
  render: () => ui.text("空"),
}))
