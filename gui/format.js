"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.previewOf = previewOf;
exports.relativeTime = relativeTime;
const messages_1 = require("./messages");
function previewOf(text, max = 160) {
    if (max <= 0)
        return "";
    const clean = text.trim().replace(/\s+/g, " ");
    const points = Array.from(clean);
    return points.length <= max ? clean : points.slice(0, max - 1).join("") + "…";
}
function relativeTime(ms, now) {
    const minutes = Math.floor((now - ms) / 60000);
    if (minutes < 1)
        return (0, messages_1.t)("time.justNow");
    if (minutes < 60)
        return (0, messages_1.t)("time.minutesAgo", { count: minutes });
    if (minutes < 1440)
        return (0, messages_1.t)("time.hoursAgo", { count: Math.floor(minutes / 60) });
    if (minutes < 30 * 1440)
        return (0, messages_1.t)("time.daysAgo", { count: Math.floor(minutes / 1440) });
    const date = new Date(ms);
    const pad = (n) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
