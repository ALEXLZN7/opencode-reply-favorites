"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.optionsKey = optionsKey;
exports.dragGroup = dragGroup;
exports.renderRow = renderRow;
const format_1 = require("./format");
const messages_1 = require("./messages");
function optionsKey(item) {
    return `favorite-${item.id}-options`;
}
function dragGroup(item) {
    return "fav-" + item.sessionID + (item.pinned ? "-pinned" : "-normal");
}
function renderRow(ui, item, opts) {
    const { compact, canDrag, selected, onOpen, onMenu } = opts;
    const disabled = !opts.onToggle && opts.alive === false;
    const key = `favorite-${item.id}`;
    const title = item.title || item.preview;
    return ui.row({
        key, w: "full", align: "center", gap: 7, px: 6, py: compact ? 3 : 6, radius: 6,
        hoverGroup: !opts.pickerOpen, hover: opts.pickerOpen ? undefined : "surface-hover",
        fill: selected ? "surface-selected" : undefined,
    }, [
        canDrag && ui.dragItem({
            key: key + "-grip", group: dragGroup(item), data: item.id, cursor: "grab", pad: 3,
        }, [ui.icon("reply-favorites:grip", { size: 15, color: "icon-weak" })]),
        item.pinned && ui.icon("reply-favorites:pushpin", { size: 16, color: "icon-weak" }),
        opts.dotColor && ui.box({ w: 8, h: 8, radius: 4, fill: opts.dotColor }),
        ui.col({
            key: key + "-open", grow: 1, shrink: true, minW: 0, minH: compact ? 24 : 48,
            justify: "center", gap: 3, role: "button", label: title, disabled, focusable: !disabled,
            opacity: disabled ? 0.5 : 1, cursor: disabled ? "not-allowed" : "pointer",
            onPress: disabled ? undefined : opts.onToggle ?? onOpen,
        }, [
            ui.text(title, {
                color: opts.titleColor, hoverGroupColor: opts.hoverTitleColor, weight: "medium", size: 13,
                noWrap: compact, wrap: !compact, maxLines: compact ? 1 : 2, truncate: true,
            }),
            !compact && ui.text((0, format_1.previewOf)(item.preview), { size: 12, maxLines: 2, wrap: true, truncate: true }),
            !compact && ui.text((0, format_1.relativeTime)(item.createdAt, Date.now()), { size: 12, color: "text-weak" }),
        ]),
        opts.onToggle && ui.checkbox({
            key: key + "-check", text: "", label: (0, messages_1.t)("row.select", { title }), checked: selected, onChange: opts.onToggle,
        }),
        !opts.onToggle && ui.iconButton({ key: key + "-view", icon: "eye", label: (0, messages_1.t)("row.view"), size: "small", variant: "ghost-muted", onPress: onOpen }),
        !opts.onToggle && ui.iconButton({
            key: optionsKey(item), icon: "reply-favorites:options", label: (0, messages_1.t)("row.more"), size: "small",
            variant: "ghost-muted", disabled: opts.menuDisabled, onPress: onMenu,
        }),
    ]);
}
