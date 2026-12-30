"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerMenus = registerMenus;
const messages_1 = require("./messages");
function registerMenus(ctx, ui) {
    const { Popover, Layout, Sessions } = ctx.services;
    const id = "favorites-menu";
    let serial = 0;
    let active;
    function close() {
        active = undefined;
        if (Popover.IsOpen(id))
            Popover.Close();
    }
    function open(anchorKey, menu, valid) {
        if (!valid())
            return;
        active = { serial: ++serial, menu, valid };
        Popover.Open({ id, anchorKey, triggerKey: anchorKey, align: "end", data: { serial } });
        const first = menu.sections.flatMap(s => s.items).find(item => item.enabled !== false);
        if (first)
            Layout.Focus(`${id}-${first.id}`);
    }
    function action(request, item) {
        const enabled = item.enabled !== false;
        const key = `${id}-${item.id}`;
        const current = () => active === request && Popover.IsOpen(id);
        return ui.row({
            key, role: "button", label: item.title + (item.checked ? (0, messages_1.t)("selected") : ""),
            w: "full", h: 28, px: 12, gap: 8, radius: 4, align: "center",
            disabled: !enabled, focusable: enabled, opacity: enabled ? 1 : 0.45,
            hover: enabled ? "surface-hover" : undefined, press: enabled ? "surface-press" : undefined,
            onHover: enabled ? e => { if (e.entered && current())
                Layout.Focus(key); } : undefined,
            onPress: enabled ? () => {
                if (!current())
                    return;
                close();
                if (request.valid())
                    return item.run();
            } : undefined,
        }, [
            ui.icon(item.icon, { size: 16, color: item.danger ? "status-danger" : "icon-weak" }),
            ui.text(item.title, { grow: 1, color: item.danger ? "status-danger" : "text-base" }),
            item.checked && item.icon !== "check" && ui.icon("check", { size: 16, color: "icon-base" }),
        ]);
    }
    ctx.AddPopover({
        id,
        render(_view, props) {
            const request = active;
            if (!request || props.data?.serial !== request.serial || !request.valid())
                return null;
            const { menu } = request;
            return ui.frame({
                key: id, role: "list", label: menu.title, focusGroup: true, direction: "col",
                w: menu.width, pad: 2, radius: 6, fill: "surface-1", shadow: "floating",
            }, menu.sections.flatMap((section, index) => [
                index > 0 && ui.box({ w: "full", h: 1, my: 2, fill: "border-weak" }),
                section.title && ui.text(section.title, { role: "heading", size: 11, color: "text-faint", px: 12, py: 4 }),
                ...section.items.map(item => action(request, item)),
            ]));
        },
    });
    Sessions?.RoutedChanged?.Connect(close);
    return { open, close };
}
