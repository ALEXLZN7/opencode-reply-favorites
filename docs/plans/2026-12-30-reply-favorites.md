# reply-favorites 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: If the environment provides subagent-driven-development (recommended) or executing-plans skills, use one to implement this plan task-by-task; otherwise execute the tasks directly in this session, in order. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给 OpenCode Desktop 做一个插件，把满意的 assistant 回复快照式存进跨项目收藏夹，源项目/会话改名或删除后收藏仍然保留。

**Architecture:** 一个插件包两个 part。server part（TS 源码直接运行）负责数据、RPC、模型工具、事件维护；GUI part（逐文件 transpile 成 CJS）负责消息入口和侧栏面板。数据存 server 端，两端只通过插件 RPC 通信。参考实现见 `docs/reference/bookmarks-ui-notes.md`。

**Tech Stack:** TypeScript、`@opencode/plugin`（server + GUI 契约 1.23）、`@opencode/ui` 节点、vitest、tsc、Node 构建脚本（`ts.transpileModule`，不 bundle）。

**Spec:** `docs/specs/2026-12-30-reply-favorites-design.md`

## Global Constraints

- 插件 id 固定 `reply-favorites`；`gui/plugin.toml` 的 `id` 与 `version` 必须与 `package.json` 一致，构建脚本校验，不一致直接失败。
- `gui/plugin.toml`：`contract = "1.23"`，`capabilities = ["server-rpc"]`。
- 视觉只用 host 语义 token（`bg-base` / `bg-weak` / `surface-1` / `text-weak` / `border-weak` / `status-*` 等）。唯一例外是八色标记：硬编码 hex 对 + WCAG 对比度校正。
- 图标一律用 `<pluginId>:<name>`，svg 放 `gui/icons/`。
- server part 以 TS 源码直接运行，不构建；GUI part 逐文件 transpile 成 CommonJS（不 bundle），产物在 `gui/`。
- 类型只有一份来源：`src/gui/types.ts`，server 侧用 `import type` 引用它。
- 快照不可变：`parts` 与 `text` 写入后不再修改；`title` / `pinned` / `color` / `order` 可改。
- 去重键固定 `sessionID + messageID`。
- 存储键固定 `fav/groups`（分组表）与 `fav/entry/<entryID>`（一条一键）。
- 本机单份，不做跨设备同步；不做搜索、标签、导出；不做 TUI 端。
- 许可 MIT。若实现中复用 `opencode-bookmarks` 的代码片段，仓库保留其 LICENSE 与版权声明。
- 每个任务结束前 `npm run check`（`tsc --noEmit`）与 `npm test` 必须全绿。

## Review Focus

1. **收藏一条还没生成完的 assistant 消息** → 必须拒绝并提示，不写半截快照。测试落在 Task 4 与 Task 12。
2. **同一条消息被并发重复收藏**（按钮连点、按钮与模型工具同时触发）→ 幂等，只留一条。测试落在 Task 6。
3. **源会话被压缩或回滚后再回跳** → 回跳失败要有提示，快照内容不受影响。测试落在 Task 9。
4. **超长回复（含大 tool 输出）** → 单条体积上限，写入失败不留半条；`list` 只返摘要，不把全文推给面板。测试落在 Task 4 与 Task 6。
5. **项目目录被移动，或项目删除后重建同名项目** → 按 `projectID` 归组，`name` 只作显示，不因同名而合并。测试落在 Task 5。

---

### Task 1: 探针——打掉剩余未知，定存储后端

**Files:**
- Create: `scratch/probe-server.ts`
- Create: `scratch/probe-gui/init.ts`
- Create: `scratch/README.md`
- Create: `docs/spikes/2026-12-30-spike.md`
- Create: `src/gui/types.ts`
- Create: `src/server/store/types.ts`

**Interfaces:**
- Consumes: 无
- Produces: `src/gui/types.ts` 导出 `EntryColor`、`EntryPart`、`Entry`、`EntrySummary`、`SessionGroup`、`ProjectGroup`、`Groups`（字段见 spec 第 5 节，条目额外含 `title: string | null`、`pinned: boolean`、`color: EntryColor | null`、`order: number`）；`src/server/store/types.ts` 导出：

```ts
export interface FavoritesStore {
  getGroups(): Promise<Groups>
  setGroups(groups: Groups): Promise<void>
  getEntry(id: string): Promise<Entry | undefined>
  putEntry(entry: Entry): Promise<void>
  deleteEntry(id: string): Promise<void>
  listEntries(): Promise<Entry[]>
  findByMessage(sessionID: string, messageID: string): Promise<Entry | undefined>
}
```

- [ ] **Step 1: 写探针 server 插件**

`scratch/probe-server.ts`：用 `Plugin.define({ id: "reply-favorites-probe", setup })`，在 setup 里做四件事并 `console.log`：
1. `ctx.storage.set("probe", { at: Date.now() })` 后立刻 `get` 打印，确认可读写；
2. 打印 `ctx.location`（directory / project.id / project.canonical）；
3. `ctx.event.subscribe()` 全量订阅，打印每条事件的 `type` 与 `data` 的键名；
4. `ctx.rpc.register` 注册一个 `probe` RPC，方法 `ping` 返回 `{ pong: true }`。

- [ ] **Step 2: 写探针 GUI 插件**

`scratch/probe-gui/init.ts`：`plugin.defineWindow`，注册一个面板，面板里用 `Server.RpcAsync("probe", "ping", {})` 打印结果，并在按钮按下时打印 `require("@opencode/plugin").contract`。

- [ ] **Step 3: 装探针并跑**

把 `scratch` 目录路径加进 `C:\Users\HP\.config\opencode\opencode.jsonc` 的 `plugins` 数组（临时项，实现时会被正式路径替换），重载 OpenCode，在两个不同项目下各打开一个会话。

- [ ] **Step 4: 逐条验证并记录**

在 `docs/spikes/2026-12-30-spike.md` 里对下面每一条写出**实测结果**（不是推测）：

1. `ctx.storage` 的作用域是否跨 location：在项目 A 写入，在项目 B 读同一 key，看能否读到。
2. 全局配置的 server 插件，单实例收到的 `session.renamed` / `session.deleted` / `project.updated` 是否覆盖所有项目。
3. `session.renamed` 事件体是否直接带新标题字段（写出字段名），`project.updated` 是否带 `name` 与 `canonical`。
4. `session.deleted` 事件体带哪些字段（是否有 sessionID）。
5. 宿主实际契约版本 `require("@opencode/plugin").contract`，与 `1.23` 的差距。
6. `Server.RpcAsync` 能否从 GUI 打到 server part 的 RPC；`capabilities = ["server-rpc"]` 是否必须声明。
7. 剪贴板写入用 `System.CopyText(text)` 是否可用、是否需要能力声明。

spec 第 9 节的第 6、7 条已有答案，不用再验：拖拽用 `ui.dragItem` + `ui.dropZone`（契约 1.23 已确认存在，见 `docs/reference/bookmarks-ui-notes.md` 第 4 节），多选状态放面板闭包变量即可。在 spike 文档里把这两条记为"已由参考实现确认"。

- [ ] **Step 5: 定存储后端并写接口**

按第 1、2 条的实测结果二选一，写进 spike 文档的结论段：
- 两项都通过 → 用 `ctx.storage`。
- 任一项不通过 → server part 读写固定全局目录的 JSON（`~/.config/opencode/favorites/`），键结构不变。

同时创建 `src/gui/types.ts` 与 `src/server/store/types.ts`，签名照上面的 Interfaces 块。

- [ ] **Step 6: 提交**

```bash
git add scratch docs/spikes src/gui/types.ts src/server/store/types.ts
git commit -m "chore: spike unknowns and lock store interface"
```

探针产物保留在 `scratch/`，不删除。

---

### Task 2: 项目骨架与构建

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `scripts/build.mjs`
- Create: `gui/plugin.toml`
- Create: `src/server/index.ts`
- Create: `src/gui/init.ts`
- Create: `test/smoke.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `src/gui/types.ts`
- Produces:
  - `package.json`：`name: "opencode-reply-favorites"`、`type: "commonjs"`、`exports: { ".": "./src/server/index.ts", "./gui-experimental": "./gui/plugin.toml" }`、`scripts: { build, check, test }`。
  - `src/server/index.ts` 导出 `Plugin.define({ id: "reply-favorites", setup })`，此任务里 setup 只 `console.log` 一行。
  - `src/gui/init.ts` 导出 `plugin.defineWindow(ctx => ctx.AddPanel({ id: "favorites", title: "收藏夹", render: () => ui.text("空") }))`。
  - `npm run build` 产出 `gui/init.js` 与 `gui/icons/`。

- [ ] **Step 1: 写失败测试**

`test/smoke.test.ts`：断言 `scripts/build.mjs` 导出的 `validateManifest(pluginTomlText, packageJson)` 在 id/version 不一致时抛错、一致时返回 true。

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run test/smoke.test.ts`
Expected: FAIL（`scripts/build.mjs` 不存在）

- [ ] **Step 3: 写骨架文件**

- `package.json` 如上；devDependencies：`@opencode/plugin`、`typescript`、`vitest`、`@types/node`。
- `tsconfig.json`：`extends "@opencode/plugin/gui-experimental/tsconfig.json"`，`noEmit`、`strict`、`noUnusedLocals`、`noUnusedParameters`、`include: ["src/**/*.ts", "test/**/*.ts", "scripts/**/*.mjs"]`。
- `scripts/build.mjs`：导出 `validateManifest`；默认执行时遍历 `src/gui/**/*.ts`，用 `ts.transpileModule` 转 CommonJS（`target: ES2022`、`esModuleInterop: false`）写到 `gui/` 同名 `.js`；`src/gui/icons/*.svg` 复制到 `gui/icons/`；构建前校验 manifest；先写临时 staging 再增量覆盖 `gui/`，全部模块写完才清过期产物（Desktop 会 watch `gui/`，不能中途清空）。
- `gui/plugin.toml`：`id = "reply-favorites"`、`name = "收藏夹"`、`version = "0.1.0"`、`contract = "1.23"`、`capabilities = ["server-rpc"]`、`entry = "init.js"`、`[[stores]] name = "view"`。

- [ ] **Step 4: 运行测试与类型检查**

Run: `npx vitest run test/smoke.test.ts && npm run check`
Expected: PASS

- [ ] **Step 5: 构建并验证加载**

Run: `npm run build`，确认 `gui/init.js` 存在；把 `C:/Users/HP/opencode-favorites` 写进 `opencode.jsonc` 的 `plugins`（替换 Task 1 的探针临时项）；重载 OpenCode。

Expected: Desktop 侧栏出现"收藏夹"面板且显示"空"；`opencode api get /api/plugin` 能看到 `reply-favorites`。

- [ ] **Step 6: 初始化仓库并提交**

```bash
git init
git add -A
git commit -m "chore: project skeleton and build script"
```

---

### Task 3: server 存储实现

**Files:**
- Create: `src/server/store/index.ts`
- Create: `src/server/store/kv.ts`（或 `file.ts`，按 Task 1 结论）
- Create: `test/store.test.ts`

**Interfaces:**
- Consumes: `FavoritesStore`（Task 1）、`Entry` / `Groups`（Task 1）
- Produces: `createStore(ctx: PluginContext): FavoritesStore`，以及内部串行锁 `withLock<T>(fn: () => Promise<T>): Promise<T>`（同一进程内所有写操作排队，避免并发写丢条目）。

- [ ] **Step 1: 写失败测试**

`test/store.test.ts`（用内存实现的键值后端注入，不依赖真实 server）：
- `putEntry` 后 `getEntry` 拿回同一条，`listEntries` 含它。
- `deleteEntry` 后 `getEntry` 返回 `undefined`。
- `findByMessage` 按 `sessionID + messageID` 命中；不同 sessionID 的同 messageID 不命中。
- `listEntries` 在条目数超过单页上限时能翻页拿全（后端 `scan` 分页）。
- 20 个并发 `putEntry` 之后 `listEntries` 长度为 20（写锁生效）。
- `setGroups` / `getGroups` 往返一致。

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run test/store.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`src/server/store/index.ts`：`createStore(ctx)` 按 Task 1 结论返回 kv 或 file 后端，外面包一层 `withLock`。分组表读写单键 `fav/groups`；条目键 `fav/entry/<entryID>`，`listEntries` 用 `scan({ prefix: "fav/entry/" })` 并跟随 `next` 游标翻页。

- [ ] **Step 4: 运行测试**

Run: `npx vitest run test/store.test.ts && npm run check`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add src/server/store test/store.test.ts
git commit -m "feat(server): favorites store with serialized writes"
```

---

### Task 4: 消息快照组装

**Files:**
- Create: `src/server/snapshot.ts`
- Create: `test/snapshot.test.ts`

**Interfaces:**
- Consumes: `Entry` / `EntryPart`（Task 1）
- Produces:

```ts
export type SnapshotError =
  | { kind: "not_found" }
  | { kind: "not_assistant" }
  | { kind: "not_completed" }
  | { kind: "too_large" }

export interface MessageReader {
  (sessionID: string): Promise<{ messages: unknown[] }>
}

export async function buildEntry(
  input: { sessionID: string; messageID: string },
  deps: { read: MessageReader; now: () => number; newId: () => string },
): Promise<{ ok: true; entry: Entry } | { ok: false; error: SnapshotError }>
```

- [ ] **Step 1: 写失败测试**

`test/snapshot.test.ts`，用固定消息 fixture：
- assistant 消息含 2 个 text part、1 个 reasoning、1 个 tool → `entry.parts` 四项都在，`entry.text` 是两个 text part 用空行连接的结果。
- 目标 messageID 不存在 → `not_found`。
- 目标是 user 消息 → `not_assistant`。
- 目标 assistant 消息没有已完成的文本（最后一个 text part 为空或消息未标记完成）→ `not_completed`（Review Focus 1）。
- 消息含超大 tool 输出，序列化后超过 2 MB → `too_large`，且不产生任何 entry（Review Focus 4）。
- `entry.title` 为 `null`、`pinned` 为 `false`、`color` 为 `null`、`order` 为 `0`。

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run test/snapshot.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`src/server/snapshot.ts`：从 `read(sessionID)` 的结果里按 `messageID` 找消息；判定 role；判定完成态；收集 parts；拼 `text`；`JSON.stringify(parts).length` 超过 2 MB 判 `too_large`；`projectID` 取自消息或会话元数据（实现时按 `ctx.session.get` 的实际字段确定，缺字段时用 `ctx.location.project.id` 兜底）。

- [ ] **Step 4: 运行测试**

Run: `npx vitest run test/snapshot.test.ts && npm run check`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add src/server/snapshot.ts test/snapshot.test.ts
git commit -m "feat(server): build immutable entry snapshot from a message"
```

---

### Task 5: 分组表与事件维护

**Files:**
- Create: `src/server/groups.ts`
- Create: `test/groups.test.ts`

**Interfaces:**
- Consumes: `Groups`（Task 1）
- Produces（全部纯函数，便于单测）：

```ts
export function applySessionRenamed(groups: Groups, e: { sessionID: string; title: string }): Groups
export function applySessionDeleted(groups: Groups, e: { sessionID: string }): Groups
export function applyProjectUpdated(groups: Groups, e: { projectID: string; name?: string; canonical: string }): Groups
export function reconcile(
  groups: Groups,
  live: { projects: { id: string; name?: string; canonical: string }[]; sessions: { id: string; projectID: string; title: string }[] },
): Groups
export function displayName(project: { name?: string; canonical: string }): string
```

- [ ] **Step 1: 写失败测试**

`test/groups.test.ts`：
- `displayName`：`name` 存在时返回 `name`；否则返回 `canonical` 的最后一段目录名。
- `applySessionRenamed`：只改对应 session 的 `title`，其余不变；session 不在表里时不新增。
- `applySessionDeleted`：`alive` 置 false，`title` 保留。
- `applyProjectUpdated`：更新 `name` 与 `path`，已有 sessions 不丢。
- `reconcile`：表里有、live 里没有的 project/session 标 `alive: false` 且保留名字；live 里有、表里没有的不新增；两边都有的按 live 更新名字。
- 两个 `projectID` 不同但 `name` 相同的项目在 `reconcile` 后仍是两条（Review Focus 5）。
- 目录移动（`canonical` 变了、`projectID` 不变）后 `path` 更新、`name` 跟随目录名。

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run test/groups.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`src/server/groups.ts`：全部返回新对象，不改入参。

- [ ] **Step 4: 运行测试**

Run: `npx vitest run test/groups.test.ts && npm run check`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add src/server/groups.ts test/groups.test.ts
git commit -m "feat(server): group table rename/delete/reconcile"
```

---

### Task 6: RPC 实现

**Files:**
- Create: `src/server/rpc.ts`
- Create: `src/server/service.ts`
- Modify: `src/server/index.ts`
- Create: `test/service.test.ts`

**Interfaces:**
- Consumes: `FavoritesStore`（Task 3）、`buildEntry`（Task 4）、`apply*` / `reconcile`（Task 5）
- Produces:
  - `src/server/rpc.ts`：`Rpc.define({ id: "reply-favorites", methods, events })`，方法 `add` / `remove` / `update` / `batch` / `list` / `get` / `sync`，事件 `favorites.updated`（数据 `{}`）。错误类型：`not_found`、`not_assistant`、`not_completed`、`too_large`。
  - `src/server/service.ts`：`createService(deps: { store: FavoritesStore; read: MessageReader; now: () => number; newId: () => string; emit: () => void; live: () => Promise<{ projects; sessions }> })` 返回与 RPC 方法同名的实现。
  - `list` 返回 `{ groups, entries: EntrySummary[] }`，`EntrySummary` 不含 `parts` 与 `text`，只含 `preview`（`text` 压缩空白后截断 160 字符）。

- [ ] **Step 1: 写失败测试**

`test/service.test.ts`，用内存 store + 假 reader + 假 live：
- `add` 一条 assistant 消息 → `created: true`，`list` 里有它的摘要且摘要不含 `parts`。
- 对同一 `sessionID + messageID` 再次 `add`（含并发两次）→ 第二次 `created: false`，`list` 仍只有一条（Review Focus 2）。
- `add` 一条未完成的消息 → 抛 `not_completed` 错误，store 里没有新增任何条目（Review Focus 1、4）。
- `add` 超大消息 → 抛 `too_large`，store 无残留。
- `update` 改 `title` / `pinned` / `color` / `order` 后，`get` 拿到的 `parts` 与 `text` 与写入时逐字节相同（快照不可变）。
- `batch` 传 `remove: true` 删掉指定条目；传 `color` 批量改色，不影响未选中的条目。
- `remove` 不存在的 entryID → 抛 `not_found`。
- `sync` 传入 live 列表后，已删会话的 `alive` 变 false 且 `title` 保留。
- 每次写操作后 `emit` 恰好被调用一次。

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run test/service.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现 service 与 RPC**

`src/server/service.ts` 按上面的签名实现；`add` 先 `findByMessage` 去重再 `buildEntry`；所有写操作走 store 的锁。

`src/server/rpc.ts` 定义契约。`src/server/index.ts` 改为：建 store、建 service、`ctx.rpc.register(ReplyFavorites, impl)`、订阅 `session.renamed` / `session.deleted` / `project.updated` 调 `apply*` 并 `emit`、注册模型工具占位（Task 7 补全）。

- [ ] **Step 4: 运行测试**

Run: `npx vitest run && npm run check`
Expected: PASS

- [ ] **Step 5: 真机验证**

Run: `opencode api post /api/rpc/reply-favorites/list --data '{}'`
Expected: 返回 `{"groups":{...},"entries":[]}`（或当前实际结构），无错误。

- [ ] **Step 6: 提交**

```bash
git add src/server test/service.test.ts
git commit -m "feat(server): favorites RPC service"
```

---

### Task 7: 模型工具

**Files:**
- Create: `src/server/tool.ts`
- Modify: `src/server/index.ts`
- Create: `test/tool.test.ts`

**Interfaces:**
- Consumes: `createService`（Task 6）
- Produces: `registerFavoriteTool(ctx, service)`，注册 namespace `favorites` 下的工具 `favorite_reply`，有效名 `favorites_favorite_reply`；输入 `{ messageID?: string }`。

- [ ] **Step 1: 写失败测试**

`test/tool.test.ts`，用一个假的 `ctx.tool.transform` 捕获注册内容：
- 工具的 `name` 为 `favorite_reply`、`options.namespace` 为 `favorites`。
- 不传 `messageID` 时，executor 选该 session 最后一条**已完成**的 assistant 消息（fixture 里最后一条未完成，必须跳过它选前一条）。
- 传入的 `messageID` 指向 user 消息 → 返回说明性文本且 store 无新增。
- 重复收藏同一条 → 返回文本含"已在收藏夹"，store 条目数不变。
- executor 使用 `context.sessionID`，不读全局状态。

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run test/tool.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`src/server/tool.ts`：用 `ctx.tool.transform(editor => { editor.namespace({ name: "favorites", description: "…" }); editor.add({ name: "favorite_reply", description, input, options: { namespace: "favorites" }, execute }) })`。executor 从 `context.sessionID` 取会话，缺省 messageID 时调 `read(sessionID)` 倒序找最后一条已完成 assistant 消息，成功后返回 `{ content: "已收藏：<标题或首行>" }`。

- [ ] **Step 4: 运行测试**

Run: `npx vitest run && npm run check`
Expected: PASS

- [ ] **Step 5: 真机验证**

在任意会话里让模型调用 `favorites_favorite_reply`，然后 `opencode api post /api/rpc/reply-favorites/list --data '{}'` 确认新增一条。

- [ ] **Step 6: 提交**

```bash
git add src/server/tool.ts src/server/index.ts test/tool.test.ts
git commit -m "feat(server): favorite_reply tool for the model"
```

---

### Task 8: GUI 基础——RPC 客户端、面板骨架、入口

**Files:**
- Create: `src/gui/client.ts`
- Create: `src/gui/view.ts`
- Create: `src/gui/panel.ts`
- Modify: `src/gui/init.ts`
- Create: `test/gui-view.test.ts`
- Create: `test/gui-panel.test.ts`

**Interfaces:**
- Consumes: `Entry` / `EntrySummary` / `Groups`（Task 1）、RPC 方法名（Task 6）
- Produces:
  - `src/gui/client.ts`：`createClient(server: ServerService)` 返回 `{ add, remove, update, batch, list, get, sync }`，内部用 `server.RpcAsync("reply-favorites", method, input)`，失败时抛带 `type` 的错误。
  - `src/gui/view.ts`：`type View = { filter: "all" | "pinned" | EntryColor; sort: "newest" | "conversation" | "manual"; compact: boolean }`、`defaultView`、`readView(raw: unknown): View`（白名单校验，不合法退回 `defaultView`）。
  - `src/gui/panel.ts`：`registerPanel(ctx, ui, client)`，注册 `AddPanel({ id: "favorites", title: "收藏夹", icon: "reply-favorites:bookmark", width: 424, mobile: { kind: "drawer", title: "收藏夹", icon: "reply-favorites:bookmark", order: 30 }, render })`。
  - 面板刷新只接一个信号：`Server.OnEvent("rpc.reply-favorites.")` → `changed.Fire()`；`view.Memo` 的 version 串包含 `changed.Version()` 与 `Store.Value("view").Version()`。

- [ ] **Step 1: 写失败测试**

`test/gui-view.test.ts`：`readView` 对合法值原样返回、对非法 filter/sort/compact 退回默认、对 `undefined` 退回默认。

`test/gui-panel.test.ts`：用一个记录节点的 mock `ui`（每个 `ui.*` 返回带 `type` 与 props 的普通对象）和 mock `ctx`：
- 面板注册后，首次 render 在数据为空时返回的树里含空态文案节点。
- 第二次 render 传入相同 version 时不重建（断言 build 未被再次调用）。

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run test/gui-view.test.ts test/gui-panel.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`src/gui/init.ts` 组装：`const client = createClient(Server)`，`registerPanel(ctx, ui, client)`，再注册入口：`AddCommand({ id: "open", title: "打开收藏夹", group: "收藏夹", bind: "ctrl+shift+f", run: () => Layout.OpenPanel("favorites", { sessionId: Sessions.Routed()?.id }) })` 与 `AddTitlebarItem({ id: "open", show: () => ({ icon: "reply-favorites:bookmark", label: "收藏夹" }), run: 同上 })`。

面板此任务只画空态与标题栏，不画列表（Task 9 接列表）。

- [ ] **Step 4: 运行测试与构建**

Run: `npx vitest run && npm run check && npm run build`
Expected: PASS

- [ ] **Step 5: 真机验证**

重载 OpenCode，按 `ctrl+shift+f` 打开面板，看到空态；标题栏有入口。

- [ ] **Step 6: 提交**

```bash
git add src/gui test/gui-view.test.ts test/gui-panel.test.ts gui
git commit -m "feat(gui): panel skeleton, rpc client, open entry"
```

---

### Task 9: 条目行、分组列表、详情阅读器、回跳与复制

**Files:**
- Create: `src/gui/format.ts`
- Create: `src/gui/row.ts`
- Create: `src/gui/reader.ts`
- Create: `src/gui/jump.ts`
- Modify: `src/gui/panel.ts`
- Create: `test/gui-format.test.ts`
- Create: `test/gui-row.test.ts`
- Create: `test/gui-jump.test.ts`

**Interfaces:**
- Consumes: `EntrySummary` / `Groups`（Task 1）、`createClient`（Task 8）
- Produces:
  - `src/gui/format.ts`：`previewOf(text: string, max = 160): string`（压缩空白、按码点截断加省略号）、`relativeTime(ms: number, now: number): string`（"刚刚" / "N 分钟前" / "N 小时前" / "N 天前" / 日期）。
  - `src/gui/row.ts`：`renderRow(ui, item: EntrySummary, opts: { compact: boolean; canDrag: boolean; selected: boolean; onOpen; onMenu }): UiNode`，行内顺序：拖拽手柄（`canDrag`）、置顶图标、主点击区（标题 + 预览 + 相对时间）、右侧 `ui.iconButton` 两个（查看全文、⋯）。
  - `src/gui/reader.ts`：详情态，`get` 拉全文后用 `ui.markdown({ source, selectable: true })` 渲染，顶部"返回"与"复制"按钮。
  - `src/gui/jump.ts`：`jump(ctx, item: EntrySummary): void`，调 `Timeline.ScrollToMessage(item.sessionID, item.messageID, { highlight: true })`；返回 false 或会话已标记删除时弹失败 toast；有界重试：最多 3 次、间隔 400ms，直到 `Timeline.Turns(sessionID)` 出现目标 `messageId`。

- [ ] **Step 1: 写失败测试**

`test/gui-format.test.ts`：`previewOf` 对超长文本截断到 160 字符内并以省略号结尾；`relativeTime` 对 30 秒前、5 分钟前、3 小时前、2 天前、30 天前分别给出对应档位。

`test/gui-row.test.ts`（mock ui）：
- 非紧凑行含标题、预览、相对时间三个文本节点；紧凑行只有标题且 `noWrap`。
- `pinned` 为 true 时行内出现置顶图标节点。
- `canDrag` 为 false 时行内没有 `ui.dragItem` 节点。
- 源已删除的条目（分组 `alive === false`）主点击区 `disabled`。

`test/gui-jump.test.ts`（mock Timeline / Toast）：
- `ScrollToMessage` 返回 true → 不弹失败 toast。
- 返回 false 且三次重试后 `Timeline.Turns` 仍不含目标 messageId → 弹一条失败 toast，且不抛异常（Review Focus 3）。
- 会话已标记删除时不调用 `ScrollToMessage`。

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run test/gui-format.test.ts test/gui-row.test.ts test/gui-jump.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`src/gui/panel.ts` 接列表：`ui.virtualList`（`count`、`version`、`estimatedRowHeight`、`rowKey`、`renderRow`）外层按 project → session 用 `ui.collapsible` 分组；点条目进 `reader.ts` 详情态；详情态里"复制"用 `System.CopyText(text)`；回跳走 `jump.ts`；回跳失败提示"无法定位到原消息，收藏内容仍可查看"（Review Focus 3）。

- [ ] **Step 4: 运行测试与构建**

Run: `npx vitest run && npm run check && npm run build`
Expected: PASS

- [ ] **Step 5: 真机验证**

先在会话里收藏一条（用 Task 7 的模型工具或 Task 12 之后的按钮），打开面板：能看到分组与行、展开看全文、复制、回跳。

- [ ] **Step 6: 提交**

```bash
git add src/gui test gui
git commit -m "feat(gui): grouped list, entry row, reader, jump and copy"
```

---

### Task 10: 自绘菜单、取色器、置顶/改名/颜色/移除

**Files:**
- Create: `src/gui/menus.ts`
- Create: `src/gui/colors.ts`
- Create: `src/gui/swatches.ts`
- Modify: `src/gui/panel.ts`
- Create: `test/gui-colors.test.ts`
- Create: `test/gui-menus.test.ts`

**Interfaces:**
- Consumes: `createClient`（Task 8）、`renderRow`（Task 9）
- Produces:
  - `src/gui/colors.ts`：`bookmarkColors`（八色名数组）、`palette`（每色 `[暗色, 亮色]` hex 对）、`inkFor(color, { dark, surface }): string`（按 WCAG 4.5:1 校正到可作文字色）。
  - `src/gui/menus.ts`：`registerMenus(ctx, ui)` 返回 `{ open(anchorKey, menu, valid), close() }`，用 `ctx.AddPopover` 自绘；`MenuAction = { id, title, icon, enabled?, danger?, checked?, run }`。
  - `src/gui/swatches.ts`：`swatches(ui, items, triggerKey, current, onPick)`，八色圆点 + 命中打勾 + 可选清除。

- [ ] **Step 1: 写失败测试**

`test/gui-colors.test.ts`：
- `bookmarkColors` 长度为 8 且与 `palette` 的键一致。
- 暗色主题下 `cyan` 的基础色是 `#46def1`，亮色下是 `#006e7e`。
- `inkFor` 对每个颜色在给定底色上算出的对比度 ≥ 4.5（用相对亮度公式断言）。

`test/gui-menus.test.ts`（mock ctx + ui）：
- `open` 后 `Popover.Open` 收到的 `id` 固定、`anchorKey` 与传入一致、`align` 为 `"end"`。
- `danger: true` 的项，其图标与文字颜色为 `status-danger`。
- `enabled: false` 的项没有 `onPress`。
- 菜单项按下后先 `close()` 再执行 `run`。

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run test/gui-colors.test.ts test/gui-menus.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

行 ⋯ 菜单项：查看全文（`eye`）、复制（`copy`）、置顶/取消置顶（`reply-favorites:pushpin`）、改名（`pencil-line`）、颜色（`outline-text`）、移除（`trash`，`danger`）。改名走 `Dialog.PromptAsync({ title: "改名", initial: item.title ?? "", placeholder: item.preview, confirmLabel: "保存" })`；移除走 `Dialog.ConfirmAsync({ title, body, confirmLabel: "移除", destructive: true })`。所有写操作走 client 的 `update` / `remove`，成功后 `changed.Fire()`。

- [ ] **Step 4: 运行测试与构建**

Run: `npx vitest run && npm run check && npm run build`
Expected: PASS

- [ ] **Step 5: 真机验证**

面板里对一条收藏做置顶、改名、上色、移除，各确认一次结果与持久化（重载后面板仍是同样状态）。

- [ ] **Step 6: 提交**

```bash
git add src/gui test gui
git commit -m "feat(gui): row menu, color picker, pin/rename/color/remove"
```

---

### Task 11: 筛选、排序、紧凑视图、手动拖拽、多选批量

**Files:**
- Create: `src/gui/order.ts`
- Modify: `src/gui/panel.ts`
- Modify: `src/gui/row.ts`
- Create: `test/gui-order.test.ts`

**Interfaces:**
- Consumes: `View`（Task 8）、`renderRow`（Task 9）、`createClient`（Task 8）
- Produces:
  - `src/gui/order.ts`：`filterEntries(items: EntrySummary[], filter: View["filter"]): EntrySummary[]`、`sortEntries(items: EntrySummary[], sort: View["sort"]): EntrySummary[]`（`pinned` 恒在前）、`moveWithin(items, fromId, toId, placement): EntrySummary[]`（只在同 sessionID + 同 pinned 组内置换）。
  - 面板 ⋯ 菜单：排序四项（最新收藏 / 对话顺序 / 手动）、紧凑视图开关、进入多选。
  - 拖拽：`ui.dragItem` + `ui.dropZone`，`group` 为 `"fav-" + sessionID + (pinned ? "-pinned" : "-normal")`；`onDrop` 收到 `{ data, placement }` 后调 `client.update({ entryID, order })`。
  - 多选：`selection: Map<entryID, createdAt>`，勾选框用 `ui.checkbox`（`onChange`）；顶部选择栏含全选/取消全选、计数、批量着色、批量移除、完成。

- [ ] **Step 1: 写失败测试**

`test/gui-order.test.ts`：
- `filterEntries`：`"all"` 全返回；`"pinned"` 只返回置顶；传颜色名只返回该色。
- `sortEntries`：`"newest"` 按 `createdAt` 倒序；`"conversation"` 按 `messageID` 升序；两种排序下 `pinned` 条目都排在最前。
- `moveWithin`：同组内 `before` / `after` / `inside` 三种 placement 得到预期顺序；跨 session 或跨 pinned 状态时返回原数组不变。

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run test/gui-order.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`src/gui/panel.ts` 接筛选条（行内按钮组带计数，命中项 `variant: "neutral"` + `pressed`）、排序、紧凑、拖拽与多选。多选模式下禁用拖拽（`canDrag = sort === "manual" && !selection`），行内勾选框取代右侧按钮组。批量操作走 `client.batch`，执行前用 `createdAt` 二次核对选择集，失效项跳过。

- [ ] **Step 4: 运行测试与构建**

Run: `npx vitest run && npm run check && npm run build`
Expected: PASS

- [ ] **Step 5: 真机验证**

面板里切筛选、切排序、开紧凑视图、手动拖拽排序（重载后顺序保持）、多选批量着色与批量移除。

- [ ] **Step 6: 提交**

```bash
git add src/gui test gui
git commit -m "feat(gui): filter, sort, compact, drag reorder, multi-select"
```

---

### Task 12: 消息入口——footer 按钮与消息菜单

**Files:**
- Create: `src/gui/actions.ts`
- Modify: `src/gui/init.ts`
- Create: `test/gui-actions.test.ts`

**Interfaces:**
- Consumes: `createClient`（Task 8）
- Produces: `registerActions(ctx, ui, client, signal)`：
  - `ctx.AddSlot({ at: "session.message.footer", id: "favorite", render })`：props 含 `sessionId` / `messageId` / `completed`；`completed` 为 false 时按钮 `disabled`；已收藏时显示"已收藏"态。
  - `ctx.AddMenuItem({ menu: "session.message", id: "add-favorite", title: "收藏到收藏夹", when: (mid, m) => m?.role === "assistant" && !isFavorited(m.messageId), run: (mid, m) => add(m.sessionId, m.messageId) })` 与对应的移除项，靠 `when` 互斥。
  - 收藏态缓存：`Map<messageID, entryID>`，由 `client.list()` 填充，`Server.OnEvent("rpc.reply-favorites.")` 时刷新。

- [ ] **Step 1: 写失败测试**

`test/gui-actions.test.ts`（mock ctx/ui/client）：
- footer render 在 `completed: false` 时产出的按钮 `disabled` 为 true（Review Focus 1）。
- footer render 在已收藏时产出"已收藏"态，且按下走 `client.remove`。
- 未收藏时按下走 `client.add({ sessionID, messageID })`，且同一 messageID 连按两次只发一次请求（pending 去重）。
- 菜单项 `when` 对 `role: "user"` 返回 false，对 `role: "assistant"` 且未收藏返回 true，已收藏时由移除项返回 true。

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run test/gui-actions.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`src/gui/actions.ts` 按上面的签名实现；`pending: Set<messageID>` 防重入；成功后 `signal.Fire()` 让面板刷新。

- [ ] **Step 4: 运行测试与构建**

Run: `npx vitest run && npm run check && npm run build`
Expected: PASS

- [ ] **Step 5: 真机验证**

在会话里对一条回复点收藏按钮、右键菜单收藏、重复点击确认只留一条；收藏后面板立即出现该条目。

- [ ] **Step 6: 提交**

```bash
git add src/gui test gui
git commit -m "feat(gui): message footer button and message menu entry"
```

---

### Task 13: 收尾——手工回归、文档、许可

**Files:**
- Create: `README.md`
- Create: `LICENSE`
- Create: `docs/regression/2026-12-30-manual-run.md`
- Modify: `gui/plugin.toml`（version 改为 `1.0.0`）
- Modify: `package.json`（version 同步）

**Interfaces:**
- Consumes: 前面全部任务
- Produces: 可交付的 1.0.0 插件

- [ ] **Step 1: 跑完整手工回归并记录**

按 spec 第 10 节逐项执行，把每项的**实际结果**写进 `docs/regression/2026-12-30-manual-run.md`：收藏一条、改会话名、改项目显示名、移动项目目录、删会话、删项目、模型工具收藏、压缩已收藏消息所在的会话、超长回复收藏。任一项失败则回到对应任务修，不在本任务里绕过。

- [ ] **Step 2: 写 README**

`README.md`：装法（把绝对路径加进 `~/.config/opencode/opencode.jsonc` 的 `plugins`）、功能清单、数据存哪（server 端 `fav/groups` 与 `fav/entry/<id>`）、已知限制（不做搜索/标签/导出/跨设备同步/TUI）、与上游内置 favorites 的关系。

- [ ] **Step 3: 写 LICENSE 与归属**

`LICENSE`：本项目 MIT。若实现中复制了 `opencode-bookmarks` 的代码片段，追加 `THIRD-PARTY-NOTICES.txt` 写明来源仓库、MIT 许可与 `Copyright (c) 2026 TrogloClanker`。

- [ ] **Step 4: 版本号对齐并全量验证**

`gui/plugin.toml` 与 `package.json` 的 version 都改为 `1.0.0`；`npm run build` 校验一致性。

Run: `npm run check && npm test && npm run build`
Expected: 全部通过

- [ ] **Step 5: 提交**

```bash
git add -A
git commit -m "docs: readme, license and manual regression record"
```
