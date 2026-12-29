# 回复收藏夹回归记录 · 2026-12-30

按[设计稿 §10](../specs/2026-12-30-reply-favorites-design.md#10-验证方式)记录。headless 结果来自主会话对运行中服务的临时会话回归和任务 6、7 的实测。此次未重载 Desktop；界面验证需重载 Desktop 并重新授权插件。

CLI 调 RPC 时参数要包在 `input` 里，例如直接查 `list`：

```sh
opencode api post /api/rpc/reply-favorites/list --data '{"input":{}}'
```

`add` / `remove` / `update` / `get` / `sync` 同理，方法名和参数替换即可。

| 检查项 | 状态 | 结果或待检查内容 |
|---|---|---|
| 直接调用 RPC `list` | 通过（headless 实测） | 用 `opencode api post /api/rpc/reply-favorites/list --data '{"input":{}}'` 直接调用；`reply-favorites` 的 `add → list → remove` 成功，清理后再次查询剩余 0 条。 |
| 收藏一条助手回复 | 通过（headless 实测） | `created: true`，标题 `OK`，项目 `fav-regress`，会话 `fav-regress-1798575494722`，两级均为 `alive: true`。 |
| 改会话名 | 通过（headless 实测） | 会话分组变为 `fav-regress-renamed-1798575494722`，收藏标题仍为 `OK`。 |
| 改项目显示名 | 通过（单元测试） | `test/groups.test.ts`：项目更新后显示 `Custom`，下属会话保留。 |
| 移动项目目录 | 通过（单元测试） | `test/groups.test.ts`：模拟同一项目更新路径为 `D:\moved`，无显式名称时显示 `moved`。 |
| 删除会话 | 通过（headless 实测） | 条目和改名后的会话名仍在；会话 `alive: false`，项目 `alive: true`。仅验证服务端标记。`list` / `sync` 时的自动对账由单元测试覆盖（见「对账自动化」一行）。 |
| 删除项目 | 通过（单元测试） | `test/groups.test.ts` 验证对账输入缺少项目时保留名称并标记失效；`test/gui-row.test.ts` 验证仍可阅读、禁用回跳；`test/gui-jump.test.ts` 验证已删来源不触发滚动。对账在 `list` / `sync` 时自动进行，项目下已无任何可列出的已收藏会话时项目分组标为已删除（`test/live.test.ts` 覆盖）。真实服务能否识别项目删除仍待真机。 |
| 对账自动化 | 通过（单元测试） | `test/service.test.ts`：`list` 经 `live()` 修正过期的项目名、路径和会话标题并发出 `favorites.updated`；无变化时不写分组也不发事件；`live()` 失败时 `list` 仍返回已存分组。`test/live.test.ts`：当前项目始终保留，其他项目只有仍能列出已保存会话时才保留，`session.list` 抛错保留最后已知状态，分页游标循环。真机未验证。 |
| 模型调用工具收藏 | 通过（headless 实测） | 任务 7 实测 `favorites.favorite_reply` 写入成功，测试条目已移除。 |
| 压缩会话后读取收藏 | 通过（单元测试） | `test/service.test.ts`：模拟上下文只剩摘要，从存储读出的完整条目与原快照一致。未执行真实 compact。 |
| 超长回复和部分快照 | 通过（单元测试） | `test/snapshot.test.ts`、`test/service.test.ts`：完整条目恰好 2 MiB 可保存，超出 1 字节返回 `too_large`。未完成或末段正文为空的回复被拒绝；失败不写入部分数据。 |
| 消息按钮和右键菜单 | 待真机（需重载 Desktop） | 检查助手消息入口、收藏及取消后的状态联动。 |
| 收藏/取消后 footer 按钮在不同会话间状态同步 | 待真机（需重载 Desktop） | 不同会话（含 fork 出的子会话复用同一 messageID）的 footer 按钮应各自显示收藏状态。GUI 缓存按 `sessionID + messageID` 区分已由 `test/gui-actions.test.ts` 覆盖，真机未验证。 |
| 收藏夹面板 | 待真机（需重载 Desktop） | 检查快捷键、分组刷新、删除标记、展开全文、复制和回跳。 |
| 面板已打开时改会话名 | 待真机（需重载 Desktop） | 分组标题应即时更新，走 `favorites.updated` → GUI 前缀监听 `rpc.reply-favorites.` 的链路；真机未验证。 |
| 条目管理与视图 | 待真机（需重载 Desktop） | 检查改名、置顶、筛选、紧凑视图、排序和拖拽后顺序。 |
| 取色器与多选 | 待真机（需重载 Desktop） | 检查八色标记、批量着色和批量移除。 |
