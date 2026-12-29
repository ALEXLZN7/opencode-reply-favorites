"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.jump = jump;
function jump(ctx, item) {
    const { Timeline, Toast } = ctx.services;
    const fail = () => { Toast.Show({ title: "无法定位到原消息，收藏内容仍可查看" }); };
    if (item.alive === false)
        return fail();
    const seek = () => Timeline.ScrollToMessage(item.sessionID, item.messageID, { highlight: true });
    function attempt(retries) {
        try {
            if (retries === 0 || Timeline.Turns(item.sessionID).some(turn => turn.messageId === item.messageID)) {
                if (seek())
                    return;
            }
        }
        catch {
            return fail();
        }
        if (retries === 3)
            return fail();
        setTimeout(() => attempt(retries + 1), 400);
    }
    attempt(0);
}
