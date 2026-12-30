"use strict";
const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");
const actions_1 = require("./actions");
const client_1 = require("./client");
const messages_1 = require("./messages");
const panel_1 = require("./panel");
module.exports = plugin.defineWindow(ctx => {
    const { Server, Layout, Sessions, I18n } = ctx.services;
    const useInterfaceLanguage = () => (0, messages_1.setLanguage)(I18n?.Locale?.().tag ?? I18n?.Locale?.().id);
    useInterfaceLanguage();
    const client = (0, client_1.createClient)(Server);
    const signal = (0, panel_1.registerPanel)(ctx, ui, client);
    (0, actions_1.registerActions)(ctx, ui, client, signal);
    I18n?.Changed?.Connect(() => {
        useInterfaceLanguage();
        signal.Fire();
    });
    const run = () => Layout.OpenPanel("favorites", { sessionId: Sessions.Routed()?.id });
    ctx.AddCommand({ id: "open", title: (0, messages_1.t)("command.open"), group: (0, messages_1.t)("plugin.name"), bind: "ctrl+shift+f", run });
    ctx.AddTitlebarItem({
        id: "open",
        show: () => ({ icon: "reply-favorites:bookmark", label: (0, messages_1.t)("plugin.name") }),
        run,
    });
});
