"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.names = void 0;
exports.swatches = swatches;
const colors_1 = require("./colors");
exports.names = { red: "红", orange: "橙", yellow: "黄", green: "绿", cyan: "青", blue: "蓝", purple: "紫", pink: "粉" };
function swatches(ui, items, triggerKey, current, onPick, theme = { dark: true, surface: "#161616" }, cancel) {
    function button(color, label, child) {
        return ui.box({
            key: `${triggerKey}-${color ?? "reset"}`, role: "button", focusable: true, cursor: "pointer",
            label: label + (color && current === color ? "，已选中" : ""), help: label,
            w: 26, h: 26, radius: 6, center: true, hover: "surface-selected", press: "surface-press",
            onPress: () => onPick(color),
        }, [child]);
    }
    return ui.frame({
        key: `${triggerKey}-picker`, role: "group", label: "颜色", direction: "row", w: "full",
        wrap: true, gap: 2, pl: 12, pr: 4, pb: 10, focusGroup: true, focusReturn: triggerKey,
        keys: ["Escape"], onKey: cancel,
    }, [
        ...colors_1.bookmarkColors.map(color => {
            const ink = (0, colors_1.inkFor)(color, theme);
            return button(color, exports.names[color] + "色", ui.box({ w: 16, h: 16, radius: 8, center: true, fill: ui.hex(ink) }, [
                color === current && ui.icon("check", { size: 16, color: ui.hex((0, colors_1.checkInk)(ink)) }),
            ]));
        }),
        items.some(item => item.color) && button(null, "清除颜色", ui.icon("reset", { size: 14, color: "icon-base" })),
    ]);
}
