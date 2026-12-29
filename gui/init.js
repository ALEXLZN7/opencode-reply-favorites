"use strict";
const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");
module.exports = plugin.defineWindow(ctx => ctx.AddPanel({
    id: "favorites",
    title: "收藏夹",
    render: () => ui.text("空"),
}));
