# scratch

一次性探针，用来打掉 `docs/specs/2026-12-30-reply-favorites-design.md` 第 9 节的未知点。
验证完保留，不删除。

- `probe-server.ts`：server 插件。启动时把 location、storage 往返、事件体、RPC 注册结果写进 `probe-log.json`。
- `gui/init.js` + `gui/plugin.toml`：GUI 插件。面板渲染时向 server 打 RPC，并把宿主契约版本、RPC 是否可达、`System.CopyText` 是否可用报回去。

结论写在 `docs/spikes/2026-12-30-spike.md`。
