"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerPanel = registerPanel;
const view_1 = require("./view");
const icon = "reply-favorites:bookmark";
function registerPanel(ctx, ui, _client) {
    const { Server, Store } = ctx.services;
    const preferences = Store.Value("view", view_1.defaultView);
    const changed = ctx.CreateSignal();
    Server.OnEvent("rpc.reply-favorites.").Connect(() => changed.Fire());
    ctx.AddPanel({
        id: "favorites", title: "收藏夹", icon, width: 424,
        mobile: { kind: "drawer", title: "收藏夹", icon, order: 30 },
        render(view) {
            const version = `${changed.Version()}/${preferences.Version()}`;
            return view.Memo("favorites", version, () => ui.col({ w: "full", h: "full", minH: 0 }, [
                ui.row({ px: 12, py: 10 }, [
                    ui.text("收藏夹", { role: "heading", weight: "semibold" }),
                ]),
                ui.box({ w: "full", h: 1, fill: "border-weak" }),
                ui.col({ grow: 1, center: true, gap: 8, pad: 16 }, [
                    ui.icon(icon, { size: 20, color: "icon-weak" }),
                    ui.text("还没有收藏的回复", { color: "text-weak" }),
                ]),
            ]));
        },
    });
}
