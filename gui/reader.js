"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.renderReader = renderReader;
const jump_1 = require("./jump");
const messages_1 = require("./messages");
function renderReader(ctx, ui, reader, isAlive, onBack) {
    const { item, text } = reader;
    function copy() {
        try {
            ctx.services.System.CopyText(text);
        }
        catch {
            ctx.services.Toast.Show({ title: (0, messages_1.t)("toast.copyFailed") });
        }
    }
    return ui.col({ w: "full", h: "full", minH: 0, pad: 12, gap: 12 }, [
        ui.row({ w: "full", gap: 8, wrap: true }, [
            ui.button({ text: (0, messages_1.t)("reader.back"), size: "small", onPress: onBack }),
            ui.button({ text: (0, messages_1.t)("reader.copy"), icon: "copy", size: "small", onPress: copy }),
            ui.button({
                text: (0, messages_1.t)("reader.jump"), size: "small", disabled: !isAlive(item),
                onPress: () => (0, jump_1.jump)(ctx, item, isAlive),
            }),
        ]),
        ui.col({ key: "reader-" + item.id, grow: 1, minH: 0, scrollY: true, gap: 10 }, [
            ui.text(item.title, { weight: "semibold", wrap: true }),
            ui.markdown({ w: "full", source: text, selectable: true }),
        ]),
    ]);
}
