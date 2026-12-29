"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.optionsKey = optionsKey;
exports.renderRow = renderRow;
const format_1 = require("./format");
function optionsKey(item) {
    return `favorite-${item.id}-options`;
}
function renderRow(ui, item, opts) {
    const { compact, canDrag, selected, onOpen, onMenu } = opts;
    const disabled = opts.alive === false;
    const key = `favorite-${item.id}`;
    const title = item.title || item.preview;
    return ui.row({
        key, w: "full", align: "center", gap: 7, px: 6, py: compact ? 3 : 6, radius: 6,
        hoverGroup: !opts.pickerOpen, hover: opts.pickerOpen ? undefined : "surface-hover",
        fill: selected ? "surface-selected" : undefined,
    }, [
        canDrag && ui.dragItem({
            key: key + "-grip", group: `favorites-${item.sessionID}-${item.pinned}`, data: item.id, cursor: "grab", pad: 3,
        }, [ui.icon("reply-favorites:grip", { size: 15, color: "icon-weak" })]),
        item.pinned && ui.icon("reply-favorites:pushpin", { size: 16, color: "icon-weak" }),
        opts.titleColor && ui.box({ w: 8, h: 8, radius: 4, fill: opts.titleColor }),
        ui.col({
            key: key + "-open", grow: 1, shrink: true, minW: 0, minH: compact ? 24 : 48,
            justify: "center", gap: 3, role: "button", label: title, disabled, focusable: !disabled,
            opacity: disabled ? 0.5 : 1, cursor: disabled ? "not-allowed" : "pointer",
            onPress: disabled ? undefined : onOpen,
        }, [
            ui.text(title, {
                color: opts.titleColor, hoverGroupColor: opts.hoverTitleColor, weight: "medium", size: 13,
                noWrap: compact, wrap: !compact, maxLines: compact ? 1 : 2, truncate: true,
            }),
            !compact && ui.text((0, format_1.previewOf)(item.preview), { size: 12, maxLines: 2, wrap: true, truncate: true }),
            !compact && ui.text((0, format_1.relativeTime)(item.createdAt, Date.now()), { size: 12, color: "text-weak" }),
        ]),
        ui.iconButton({ key: key + "-view", icon: "eye", label: "查看全文", size: "small", variant: "ghost-muted", onPress: onOpen }),
        ui.iconButton({
            key: optionsKey(item), icon: "reply-favorites:options", label: "更多操作", size: "small",
            variant: "ghost-muted", disabled: opts.menuDisabled, onPress: onMenu,
        }),
    ]);
}
