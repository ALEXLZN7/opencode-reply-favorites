"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.previewOf = previewOf;
exports.relativeTime = relativeTime;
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
        return "刚刚";
    if (minutes < 60)
        return `${minutes} 分钟前`;
    if (minutes < 1440)
        return `${Math.floor(minutes / 60)} 小时前`;
    if (minutes < 30 * 1440)
        return `${Math.floor(minutes / 1440)} 天前`;
    const date = new Date(ms);
    const pad = (n) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
