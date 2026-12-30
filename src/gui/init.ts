import plugin = require("@opencode/plugin")
import ui = require("@opencode/ui")

import { registerActions } from "./actions"
import { createClient } from "./client"
import { setLanguage, t } from "./messages"
import { registerPanel } from "./panel"

export = plugin.defineWindow(ctx => {
  const { Server, Layout, Sessions, I18n } = ctx.services
  const useInterfaceLanguage = () => setLanguage(I18n?.Locale?.().tag ?? I18n?.Locale?.().id)
  useInterfaceLanguage()
  const client = createClient(Server)
  const signal = registerPanel(ctx, ui, client)
  registerActions(ctx, ui, client, signal)
  I18n?.Changed?.Connect(() => {
    useInterfaceLanguage()
    signal.Fire()
  })
  const run = () => Layout.OpenPanel("favorites", { sessionId: Sessions.Routed()?.id })
  ctx.AddCommand({ id: "open", title: t("command.open"), group: t("plugin.name"), bind: "ctrl+shift+f", run })
  ctx.AddTitlebarItem({
    id: "open",
    show: () => ({ icon: "reply-favorites:bookmark", label: t("plugin.name") }),
    run,
  })
})
