"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.defaultView = void 0;
exports.readView = readView;
exports.defaultView = { filter: "all", sort: "newest", compact: false };
const filters = ["all", "pinned", "red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink"];
const sorts = ["newest", "conversation", "manual"];
function readView(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw))
        return exports.defaultView;
    const view = raw;
    if (!filters.includes(view.filter) || !sorts.includes(view.sort) || typeof view.compact !== "boolean") {
        return exports.defaultView;
    }
    return view;
}
