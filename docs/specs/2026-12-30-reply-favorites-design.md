# reply-favorites 设计稿

日期：2026-12-30
状态：待 Bismarck 审阅
插件 id：`reply-favorites`

## 1. 背景与目标

长会话里出现一条满意的回复时，当前唯一留存手段是人工复制。复制发生在滚动上下文里，回复会被后续消息挤出视野；更根本的是它会真的消失——会话被压缩（compaction）、回滚（revert）、删除之后，那段文本在服务端不再存在。

目标：给 OpenCode Desktop 增加**回复级收藏**能力。

- 把某条 assistant 消息**快照式持久化**到全局收藏夹。
- 收藏夹按 `project → session` 两级分组，跨项目可见。
- 源 project / session 改名时，分组显示名同步更新。
- 源 project / session 被删除后，收藏内容与最后已知名字都保留，条目打"已删除"标记。
- 模型也可以主动调用工具收藏。

## 2. 范围

**做**

- 整条 assistant 消息的收藏（全部 text part + reasoning + tool call）
- 消息下方按钮 + 消息右键菜单两个入口
- 侧栏收藏夹面板：两级分组、展开看全文、回跳原消息、复制全文、取消收藏
- 分组显示名跟随改名
- 源删除后保留 + 标记
- 模型可调用的收藏工具

**不做**

- 全文搜索、标签、备注、导出文件
- 收藏片段 / 单个代码块 / 用户消息
- 跨设备同步
- 内容过滤
- TUI 端

**界面成熟度（参考 `TrogloClanker/opencode-bookmarks`，MIT）**

面板交互按 bookmarks 的成熟度做，全上：

| 交互 | 需要的字段 |
|---|---|
| 条目行：自定义标题（默认取回复首行）+ 预览 + 相对时间 | `title`（可空） |
| ⋯ 菜单：查看全文 / 复制 / 置顶 / 改名 / 颜色 / 移除 | `pinned`、`color` |
| 置顶区在列表顶部 | `pinned` |
| 八色标记 | `color` |
| 筛选：全部 / 已置顶 / 按颜色 | — |
| 排序：最新收藏 / 对话顺序 / 手动拖拽 | `order` |
| 紧凑视图开关 | 面板偏好（`Store.Value`） |
| 多选批量：批量着色 / 批量移除 | — |

## 3. 与现有方案的关系

调研结论（2026-12-30）：没有现成实现能覆盖本需求的核心部分。

| 项目 | 形态 | 与本需求的差距 |
|---|---|---|
| anomalyco/opencode PR #64680 | Desktop 内置 favorites，per session，本地存储，`session.favorites` / `mod+alt+s` | 仅当前会话；未合并（open） |
| TrogloClanker/opencode-bookmarks | Desktop 插件，书签 prompt/response，面板、颜色、置顶 | 明确说明"删除消息或会话会一起删除书签"；per session |
| lucas-rulez/opencode-message-actions | TUI 实验性，命令面板收藏回复 | 无消息级入口；TUI |
| itsfinidi/opencode-waypoints | Desktop + TUI，标记与跳转 | 不保存内容 |

差异化的三条硬线：**跨项目集中**、**源删除后仍保留**、**模型可调用**。

**共存策略**：若上游 PR #64680 合并，Desktop 会出现内置的 per-session 收藏，与本插件的按钮并列在同一 footer。届时本插件按钮保持独立文案（"收藏到收藏夹"），不试图接管内置入口；面板继续提供跨项目视图。

**参考与许可**：`opencode-bookmarks` 为 MIT（Copyright (c) 2026 TrogloClanker），允许复制、修改、再分发，义务是保留版权声明与许可文本。若实现中直接复用其代码片段，仓库保留一份它的 LICENSE 并在文件头注明出处；只借鉴交互与结构时无需。参考笔记见 `docs/reference/bookmarks-ui-notes.md`。

## 4. 架构

一个插件包，两个 part：

```
server part  ──  数据 + RPC + 模型工具 + 事件维护
GUI part     ──  消息入口 + 收藏夹面板 + 渲染 + 回跳
```

两端通过插件 RPC 通信。GUI 声明 `server-rpc` 能力。

## 5. 数据模型

两张表，分开存。改名只改分组表，不触碰条目。

### 分组表 `fav/groups`（单键，小 JSON）

```jsonc
{
  "projects": {
    "<projectID>": {
      "name": "显示名",        // project.name ?? 目录名，最后已知值
      "path": "C:\\...\\proj", // canonical，目录搬家时靠它跟上
      "alive": true,
      "sessions": {
        "<sessionID>": { "title": "会话标题", "alive": true }
      }
    }
  }
}
```

### 条目表 `fav/entry/<entryID>`（一条一个键）

```jsonc
{
  "id": "<entryID>",
  "projectID": "<projectID>",
  "sessionID": "<sessionID>",
  "messageID": "<messageID>",   // 仅用于回跳与去重
  "createdAt": 1798568076096,
  "model": "minimax-m4", "provider": "volcengine-agent-plan",
  "cost": 0.012, "tokens": { "input": 0, "output": 0 },
  "parts": [ { "type": "text" | "reasoning" | "tool", "...": "原始结构，尽量保真" } ],
  "text": "拼接好的纯文本，供预览与复制",

  // 可编辑元数据（界面成熟度所需）
  "title": null,        // 自定义标题，空则取 text 首行
  "pinned": false,
  "color": null,        // 八色之一
  "order": 0            // 手动排序用
}
```

`parts` 与 `text` 是快照，**写入后不再修改**；`title` / `pinned` / `color` / `order` 是元数据，可随时改。

**内容已经复制在条目里**，源会话被压缩、回滚、删除都不影响。

**去重键**：`sessionID + messageID`。重复收藏同一条消息返回已有条目，不新增。

**fork**：`session.forked` 出的子会话是新 sessionID，收藏不继承，视为独立会话。

## 6. server part

### 6.1 RPC `reply-favorites`（`src/rpc.ts`）

| 方法 | 输入 | 输出 |
|---|---|---|
| `add` | `{ sessionID, messageID }` | `{ entry, created: boolean }` |
| `remove` | `{ entryID }` | `{}` |
| `update` | `{ entryID, title?, pinned?, color?, order? }` | `{ entry }` — 只改元数据 |
| `batch` | `{ entryIDs: string[], color?, remove?: boolean }` | `{ updated: number, removed: number }` |
| `list` | `{}` | `{ groups, entries: 摘要[] }` — 摘要含 id、分组、标题、预览、时间、model、pinned、color、order |
| `get` | `{ entryID }` | `{ entry }` — 全文 |
| `sync` | `{}` | `{ groups }` — 重新核对名字与存活性 |

`add` 由服务端读消息（`ctx.session.context({ sessionID })`）并组装条目。GUI 不自己抓内容——按钮和模型工具因此走完全相同的写入路径。

事件 `favorites.updated`：任何写操作后 emit，GUI 靠它刷新。

错误类型：`not_found`（session / message / entry 不存在）、`not_assistant`（目标不是 assistant 消息）。

### 6.2 模型工具

有效名 `favorites_favorite_reply`（namespace `favorites`）。

```
input: { messageID?: string }
execute(input, context):
  sessionID = context.sessionID
  messageID = input.messageID ?? 该 session 最后一条已完成的 assistant 消息
  只接受 assistant 消息；已收藏则返回"已在收藏夹"
```

工具执行上下文带 `sessionID` 与 `messageID`，模型无需猜会话。

### 6.3 事件维护

`ctx.event.subscribe({ types: ["session.renamed", "session.deleted", "project.updated"] })`

- `session.renamed` → 更新分组表 `title`
- `session.deleted` → 置 `alive: false`，名字保留
- `project.updated` → 更新 `name` 与 `path`（事件体带 `name` 和 `canonical`）

**兜底**：`list` / `sync` 时按现有 project、session 列表核一遍，漏事件不会长期错标。

## 7. GUI part

| 位置 | 作用 |
|---|---|
| `AddSlot at: "session.message.footer"` | 每条 assistant 轮次下方的"收藏到收藏夹"按钮。footer 槽位只挂在 assistant 轮次下，props 不含 role，但不会出现在 user 消息上 |
| `AddMenuItem menu: "session.message"` | 右键菜单项，`when` 过滤 `role === "assistant"` |
| `AddPanel id: "favorites"` | 侧栏收藏夹面板：`ui.collapsible` 两级分组 + `ui.virtualList` 条目 |
| `AddTitlebarItem` + `AddCommand` | 打开面板，快捷键 `ctrl+shift+f` |

面板内交互（对齐 bookmarks 的成熟度，视觉全部走 host 语义 token 与 `ui.*` 组件，不自定义配色）：

- **条目行**：颜色点 + 标题（自定义或回复首行）+ 预览 + 相对时间；右侧拖拽手柄与 ⋯ 按钮
- **展开看全文**：`get` 拉全文，`ui.markdown` 渲染
- **回跳**：`Timeline.ScrollToMessage(sessionID, messageID, { highlight: true })`；源已删除时置灰
- **⋯ 菜单**：查看全文 / 复制 / 置顶 / 改名 / 颜色（八色）/ 移除
- **置顶区**：pinned 条目排在列表顶部
- **筛选**：全部 / 已置顶 / 按颜色
- **排序**：最新收藏 / 对话顺序 / 手动拖拽（`order`）
- **紧凑视图**：面板偏好，存 `Store.Value`
- **多选模式**：勾选多条后批量着色 / 批量移除（走 `batch`）

刷新：`Server.OnEvent("rpc.favorites.updated")`、`session.renamed`、`session.deleted`、`project.updated` 各接一个信号，`view.Memo` 的 version 带上版本号。

`gui/plugin.toml`：`contract = "1.23"`，`capabilities = ["server-rpc"]`，`[[stores]]` 声明面板偏好。

## 8. 目录与安装

**位置**：`C:\Users\HP\opencode-favorites\`

**不放进 `~/.config/opencode/plugins/`**：Desktop 会自动扫描该目录加载 GUI 插件，若同时写进 `plugins` 配置会造成 GUI part 重复加载（两个按钮实例）。放在独立目录，只通过配置项加载，与现有 `superpowers` 的写法一致。

```
C:\Users\HP\opencode-favorites\
├── package.json     # name: opencode-reply-favorites
│                    # exports: "." → src/index.ts, "./rpc" → src/rpc.ts,
│                    #          "./gui-experimental" → gui/plugin.toml
├── src\
│   ├── index.ts     # server part：Plugin.define({ id, setup })
│   ├── rpc.ts       # RPC 契约
│   └── store.ts     # 数据模型与存储读写
├── gui\
│   ├── plugin.toml
│   ├── init.js      # window half，CommonJS，风格对齐 turn-time-footer
│   └── locales\zh.json, en.json
└── docs\
    ├── specs\2026-12-30-reply-favorites-design.md
    └── reference\bookmarks-ui-notes.md   # bookmarks 面板实现参考笔记
```

安装：全局 `C:\Users\HP\.config\opencode\opencode.jsonc` 的 `plugins` 数组加一行绝对路径

```jsonc
"plugins": [
  "C:/Users/HP/.config/opencode/vendor/superpowers-6.4.2",
  "@tarquinen/opencode-dcp@3.2.0",
  "opencode-handoff@0.6.1",
  "C:/Users/HP/opencode-favorites"
]
```

一条配置同时加载 server part 与 GUI part。

## 9. 待验证点（实现第一步就要打掉）

1. **`ctx.storage` 的作用域**是否跨 location。若按 location 分片，收藏夹会按项目裂开。退路：server part 读写固定全局路径的 JSON（`~/.config/opencode/favorites/`），键结构不变。
2. **全局配置的 server 插件**单实例能否收到所有 project 的事件。同一退路可解。
3. **写剪贴板**是否需要能力声明（文档里 `System.ClipboardTextAsync` 是读，要 `clipboard-read`；写未查到）。
4. **`session.renamed` 事件体**是否直接带新标题，还是要按 sessionID 再查一次。
5. **GUI 调用 RPC** 时窗口 server 与会话 server 不一致的情况。本机单份，预期只有 local server；若成立则忽略。
6. **手动拖拽排序**在 `ui.*` 上怎么实现（bookmarks 用 `grip.svg` 手柄，参考笔记里应有答案）；若 host 不提供拖拽原语，需要确认可行的降级做法。
7. **多选模式**的勾选状态放哪：面板本地状态即可，还是需要跨面板重开保持。

## 10. 验证方式

无测试框架，走手工回归：

- `opencode api post /api/rpc/reply-favorites/list --data '{}'` 直接打 RPC 看数据
- 收藏一条 → 确认条目与分组正确
- 改会话名 → 分组名跟随
- 改项目显示名 / 移动目录 → 分组名跟随
- 删会话 → 条目保留并标记"已删除"
- 删项目 → 同上
- 会话里让模型调用工具收藏一次
- 压缩（compact）一个已收藏消息所在的会话 → 收藏内容不变
