"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.filterEntries = filterEntries;
exports.sortEntries = sortEntries;
exports.moveWithin = moveWithin;
function filterEntries(items, filter) {
    if (filter === "all")
        return items;
    return items.filter(item => filter === "pinned" ? item.pinned : item.color === filter);
}
function sortEntries(items, sort) {
    return [...items].sort((a, b) => {
        if (a.pinned !== b.pinned)
            return a.pinned ? -1 : 1;
        if (sort === "conversation")
            return a.messageID < b.messageID ? -1 : a.messageID > b.messageID ? 1 : 0;
        if (sort === "manual" && a.order !== b.order)
            return a.order - b.order;
        return b.createdAt - a.createdAt;
    });
}
function moveWithin(items, fromId, toId, placement = "inside") {
    const source = items.find(item => item.id === fromId);
    if (!source || fromId === toId)
        return items;
    const same = (item) => item.sessionID === source.sessionID && item.pinned === source.pinned;
    const peers = items.filter(same);
    const from = peers.indexOf(source);
    let to = peers.findIndex(item => item.id === toId);
    if (to < 0)
        return items;
    if (placement === "before" && from < to)
        to--;
    if (placement === "after" && from > to)
        to++;
    if (from === to)
        return items;
    peers.splice(from, 1);
    peers.splice(to, 0, source);
    let index = 0;
    return items.map(item => same(item) ? peers[index++] : item);
}
