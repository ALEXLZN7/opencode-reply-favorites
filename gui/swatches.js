"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.colorName = colorName;
exports.swatches = swatches;
const colors_1 = require("./colors");
const messages_1 = require("./messages");
function colorName(color) {
    return (0, messages_1.t)(`color.${color}`);
}
function swatches(ui, items, triggerKey, current, onPick, cancel) {
    function button(color, label, child) {
        return ui.box({
            key: `${triggerKey}-${color ?? "reset"}`, role: "button", focusable: true, cursor: "pointer",
            label: label + (color && current === color ? (0, messages_1.t)("selected") : ""), help: label,
            w: 26, h: 26, radius: 6, center: true, hover: "surface-selected", press: "surface-press",
            onPress: () => onPick(color),
        }, [child]);
    }
    return ui.frame({
        key: `${triggerKey}-picker`, role: "group", label: (0, messages_1.t)("swatches.group"), direction: "row", w: "full",
        wrap: true, gap: 2, pl: 12, pr: 4, pb: 10, focusGroup: true, focusReturn: triggerKey,
        keys: ["Escape"], onKey: cancel,
    }, [
        ...colors_1.bookmarkColors.map(color => button(color, colorName(color), ui.box({
            w: 16, h: 16, radius: 4, center: true, fill: colors_1.palette[color],
        }, [color === current && ui.icon("check", { size: 16, color: "avatar-text" })]))),
        items.some(item => item.color) && button(null, (0, messages_1.t)("swatches.clear"), ui.icon("reset", { size: 14, color: "icon-base" })),
    ]);
}
