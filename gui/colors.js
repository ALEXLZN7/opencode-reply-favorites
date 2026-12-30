"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.palette = exports.bookmarkColors = void 0;
exports.composite = composite;
exports.checkInk = checkInk;
exports.inkFor = inkFor;
exports.bookmarkColors = ["red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink"];
// OpenCode's built-in avatar colors, the set the project color picker draws its swatches with.
// They are theme tokens, so the swatches follow the active theme without resolving hex values.
exports.palette = {
    red: "avatar-red", orange: "avatar-orange", yellow: "avatar-yellow", green: "avatar-green",
    cyan: "avatar-cyan", blue: "avatar-blue", purple: "avatar-purple", pink: "avatar-pink",
};
function rgb(hex) {
    return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
}
function toHex(channels) {
    return "#" + channels.map(c => Math.round(c).toString(16).padStart(2, "0")).join("");
}
function composite(base, overlay) {
    const background = rgb(base);
    const alpha = overlay.length === 9 ? parseInt(overlay.slice(7), 16) / 255 : 1;
    return toHex(rgb(overlay).map((c, i) => background[i] * (1 - alpha) + c * alpha));
}
function luminance(hex) {
    const [r, g, b] = rgb(hex).map(channel => {
        const x = channel / 255;
        return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function checkInk(surface) {
    const l = luminance(surface) + 0.05;
    return 1.05 / l > l / 0.05 ? "#ffffff" : "#000000";
}
/** The lightest or darkest variant of `base` that reaches 4.5:1 on `surface`. */
function inkFor(base, surface) {
    const bg = luminance(surface) + 0.05;
    function readable(hex) {
        const fg = luminance(hex) + 0.05;
        return Math.max(fg, bg) / Math.min(fg, bg) >= 4.5;
    }
    if (readable(base))
        return base;
    const channels = rgb(base);
    let best = checkInk(surface);
    const target = best === "#ffffff" ? 255 : 0;
    let low = 0, high = 1;
    // Test the rounded output, retaining a known passing endpoint.
    for (let i = 0; i < 8; i++) {
        const t = (low + high) / 2;
        const hex = toHex(channels.map(c => c + (target - c) * t));
        if (readable(hex)) {
            high = t;
            best = hex;
        }
        else
            low = t;
    }
    return best;
}
