"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerActions = registerActions;
const messages_1 = require("./messages");
const bookmark = "reply-favorites:bookmark";
const filled = "reply-favorites:bookmark-filled";
// Spec §5: the dedupe key is sessionID + messageID; a forked session is a separate session.
function keyOf(sessionId, messageId) {
    return sessionId + "\0" + messageId;
}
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
            const next = new Map(entries.map(item => [keyOf(item.sessionID, item.messageID), item.id]));
            for (const key of current) {
                const saved = favorites.get(key);
                if (saved)
                    next.set(key, saved);
                else
                    next.delete(key);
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
        const key = keyOf(sessionID, messageID);
        const entryID = favorites.get(key);
        if (pending.has(key) || remove !== !!entryID)
            return;
        pending.add(key);
        try {
            if (entryID) {
                await client.remove({ entryID });
                favorites.delete(key);
            }
            else {
                const { entry } = await client.add({ sessionID, messageID });
                favorites.set(key, entry.id);
            }
        }
        catch {
            Toast.Show({ title: (0, messages_1.t)(remove ? "toast.removeFailed" : "toast.addFailed") });
            return;
        }
        finally {
            pending.delete(key);
        }
        writes?.add(key);
        changed.Fire();
        signal.Fire();
    }
    ctx.AddSlot({
        at: "session.message.footer", id: "favorite",
        render(_, { sessionId, messageId, completed }) {
            if (!sessionId || !messageId)
                return null;
            changed.Version();
            const saved = favorites.has(keyOf(sessionId, messageId));
            return ui.iconButton({
                key: "favorite-" + sessionId + "-" + messageId, label: saved ? (0, messages_1.t)("action.saved") : (0, messages_1.t)("action.save"),
                icon: saved ? filled : bookmark, size: "small", variant: "ghost-muted",
                disabled: completed === false,
                onPress: completed === false ? undefined : () => write(sessionId, messageId, saved),
            });
        },
    });
    for (const remove of [false, true]) {
        ctx.AddMenuItem({
            menu: "session.message", id: remove ? "remove-favorite" : "add-favorite",
            title: (0, messages_1.t)(remove ? "action.remove" : "action.save"), icon: remove ? filled : bookmark,
            when: (_, m) => m?.role === "assistant" && favorites.has(keyOf(m.sessionId, m.messageId)) === remove,
            run: (_, m) => {
                if (m?.role === "assistant")
                    return write(m.sessionId, m.messageId, remove);
            },
        });
    }
}
