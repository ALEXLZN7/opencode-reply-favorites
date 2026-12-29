"use strict";
const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");
const client_1 = require("./client");
const panel_1 = require("./panel");
module.exports = plugin.defineWindow(ctx => {
    const { Server, Layout, Sessions } = ctx.services;
    const client = (0, client_1.createClient)(Server);
    (0, panel_1.registerPanel)(ctx, ui, client);
    const run = () => Layout.OpenPanel("favorites", { sessionId: Sessions.Routed()?.id });
    ctx.AddCommand({ id: "open", title: "打开收藏夹", group: "收藏夹", bind: "ctrl+shift+f", run });
    ctx.AddTitlebarItem({
        id: "open",
        show: () => ({ icon: "reply-favorites:bookmark", label: "收藏夹" }),
        run,
    });
});
