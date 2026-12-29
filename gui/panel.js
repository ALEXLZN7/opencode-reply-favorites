"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerPanel = registerPanel;
const reader_1 = require("./reader");
const row_1 = require("./row");
const view_1 = require("./view");
const icon = "reply-favorites:bookmark";
function byProject(entries) {
    const projects = new Map();
    for (const item of entries) {
        const sessions = projects.get(item.projectID) ?? new Map();
        projects.set(item.projectID, sessions);
        const rows = sessions.get(item.sessionID) ?? [];
        sessions.set(item.sessionID, rows);
        rows.push(item);
    }
    return projects;
}
function sourceAlive(groups, item) {
    const project = groups.projects[item.projectID];
    return project?.alive !== false && project?.sessions[item.sessionID]?.alive !== false;
}
function registerPanel(ctx, ui, client) {
    const { Server, Store } = ctx.services;
    const preferences = Store.Value("view", view_1.defaultView);
    const changed = ctx.CreateSignal();
    const collapsed = new Set();
    let data = { groups: { projects: {} }, entries: [] };
    const isAlive = (item) => sourceAlive(data.groups, item);
    let loaded = false;
    let reader;
    let request = 0;
    let opening = 0;
    let dirty = true;
    let failed = false;
    Server.OnEvent("rpc.reply-favorites.").Connect(() => {
        dirty = true;
        changed.Fire();
    });
    async function refresh() {
        dirty = false;
        const id = ++request;
        try {
            const result = await client.list();
            if (id !== request)
                return;
            data = result;
            loaded = true;
            failed = false;
        }
        catch {
            if (id !== request)
                return;
            failed = true;
        }
        changed.Fire();
    }
    async function open(item) {
        const id = ++opening;
        try {
            const { entry } = await client.get({ entryID: item.id });
            if (id !== opening)
                return;
            reader = { item, text: entry.text };
            changed.Fire();
        }
        catch {
            if (id === opening)
                ctx.services.Toast.Show({ title: "无法读取收藏内容" });
        }
    }
    function group(key, title, children) {
        const expanded = !collapsed.has(key);
        return ui.collapsible({
            key, title, open: expanded, w: "full",
            onToggle: event => {
                if (event.open)
                    collapsed.delete(key);
                else
                    collapsed.add(key);
                changed.Fire();
            },
        }, expanded ? children() : []);
    }
    function list(version) {
        const { compact } = (0, view_1.readView)(preferences.Get());
        const { groups, entries } = data;
        return ui.col({ grow: 1, minH: 0, scrollY: true, gap: 4, pad: 8 }, [
            ...Array.from(byProject(entries), ([pid, sessions]) => {
                const project = groups.projects[pid];
                return group(`project-${pid}`, project?.name || project?.path || pid, () => Array.from(sessions, ([sid, rows]) => {
                    const key = `session-${pid}-${sid}`;
                    return group(key, project?.sessions[sid]?.title || sid, () => [
                        ui.virtualList({
                            key: key + "-list", w: "full", scrollY: false, gap: 3, count: rows.length, version,
                            estimatedRowHeight: compact ? 30 : 68, rowKey: i => rows[i].id,
                            renderRow(i) {
                                const item = rows[i];
                                return (0, row_1.renderRow)(ui, item, {
                                    compact, selected: false, canDrag: false, alive: sourceAlive(groups, item),
                                    onOpen: () => open(item), menuDisabled: true, onMenu: () => { },
                                });
                            },
                        }),
                    ]);
                }));
            }),
        ]);
    }
    ctx.AddPanel({
        id: "favorites", title: "收藏夹", icon, width: 424,
        mobile: { kind: "drawer", title: "收藏夹", icon, order: 30 },
        render(view) {
            const version = `${changed.Version()}/${preferences.Version()}`;
            return view.Memo("favorites", version, () => {
                if (dirty)
                    void refresh();
                if (reader)
                    return (0, reader_1.renderReader)(ctx, ui, reader, isAlive, () => {
                        reader = undefined;
                        changed.Fire();
                    });
                return ui.col({ w: "full", h: "full", minH: 0 }, [
                    ui.row({ px: 12, py: 10 }, [
                        ui.text("收藏夹", { role: "heading", weight: "semibold" }),
                    ]),
                    ui.box({ w: "full", h: 1, fill: "border-weak" }),
                    failed && ui.button({ text: "加载失败，重试", onPress: refresh }),
                    data.entries.length ? list(version) : !failed && ui.col({ grow: 1, center: true, gap: 8, pad: 16 }, [
                        ui.icon(icon, { size: 20, color: "icon-weak" }),
                        ui.text(loaded ? "还没有收藏的回复" : "加载中…", { color: "text-weak" }),
                    ]),
                ]);
            });
        },
    });
}
