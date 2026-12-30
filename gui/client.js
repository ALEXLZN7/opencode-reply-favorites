"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createClient = createClient;
const messages_1 = require("./messages");
function createClient(server) {
    async function call(method, input) {
        let res;
        try {
            res = await server.RpcAsync("reply-favorites", method, input);
        }
        catch (cause) {
            const message = cause instanceof Error ? cause.message : String(cause);
            throw Object.assign(new Error(message), { type: "rpc_error" });
        }
        const body = res.json;
        if (res.ok && body?.output != null)
            return body.output;
        const message = body?.message ?? res.error ?? (0, messages_1.t)("client.rpcFailed", { method, status: res.status });
        throw Object.assign(new Error(message), { type: body?.type ?? "rpc_error" });
    }
    return {
        add: (input) => call("add", input),
        remove: (input) => call("remove", input),
        update: (input) => call("update", input),
        batch: (input) => call("batch", input),
        list: () => call("list", {}),
        get: (input) => call("get", input),
        sync: () => call("sync", {}),
    };
}
