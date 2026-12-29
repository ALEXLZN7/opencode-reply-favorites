"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerActions = registerActions;
const bookmark = "reply-favorites:bookmark";
const filled = "reply-favorites:bookmark-filled";
function registerActions(ctx, ui, client, signal) {
    const { Server, Toast } = ctx.services;
    const changed = ctx.CreateSignal();
    const pending = new Set();
    let favorites = new Map();
    // Preserve local writes that finish while the newest list request is in flight.
    let writes;
    async function refresh() {
        const current = new Set();
        writes = current;
        try {
            const { entries } = await client.list();
            if (writes !== current)
                return;
            const next = new Map(entries.map(item => [item.messageID, item.id]));
            for (const id of current) {
                const saved = favorites.get(id);
                if (saved)
                    next.set(id, saved);
                else
                    next.delete(id);
            }
            favorites = next;
            changed.Fire();
        }
        catch {
            // Keep the last known state until the next event.
        }
        finally {
            if (writes === current)
                writes = undefined;
        }
    }
    Server.OnEvent("rpc.reply-favorites.").Connect(refresh);
    void refresh();
    async function write(sessionID, messageID, remove) {
        const entryID = favorites.get(messageID);
        if (pending.has(messageID) || remove !== !!entryID)
            return;
        pending.add(messageID);
        try {
            if (entryID) {
                await client.remove({ entryID });
                favorites.delete(messageID);
            }
            else {
                const { entry } = await client.add({ sessionID, messageID });
                favorites.set(messageID, entry.id);
            }
        }
        catch {
            Toast.Show({ title: remove ? "移除收藏失败" : "收藏失败" });
            return;
        }
        finally {
            pending.delete(messageID);
        }
        writes?.add(messageID);
        changed.Fire();
        signal.Fire();
    }
    ctx.AddSlot({
        at: "session.message.footer", id: "favorite",
        render(_, { sessionId, messageId, completed }) {
            if (!sessionId || !messageId)
                return null;
            changed.Version();
            const saved = favorites.has(messageId);
            return ui.iconButton({
                key: "favorite-" + messageId, label: saved ? "已收藏" : "收藏到收藏夹",
                icon: saved ? filled : bookmark, size: "small", variant: "ghost-muted",
                disabled: completed === false,
                onPress: completed === false ? undefined : () => write(sessionId, messageId, saved),
            });
        },
    });
    for (const remove of [false, true]) {
        ctx.AddMenuItem({
            menu: "session.message", id: remove ? "remove-favorite" : "add-favorite",
            title: remove ? "移除收藏" : "收藏到收藏夹", icon: remove ? filled : bookmark,
            when: (_, m) => m?.role === "assistant" && favorites.has(m.messageId) === remove,
            run: (_, m) => {
                if (m?.role === "assistant")
                    return write(m.sessionId, m.messageId, remove);
            },
        });
    }
}
