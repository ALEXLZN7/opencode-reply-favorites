<div align="center">

# Reply Favorites

**把值得留下的回答留下来。**

OpenCode Desktop 的助手回复收藏夹：把整条助手回复快照式收藏，在侧栏面板里按「项目 → 会话」两级分组浏览；源会话改名或删除，收藏都不会丢。

[![License](https://img.shields.io/github/license/ALEXLZN7/opencode-reply-favorites?color=blue)](LICENSE)
[![Version](https://img.shields.io/badge/version-1.0.0-informational)](package.json)
[![OpenCode Desktop](https://img.shields.io/badge/OpenCode%20Desktop-plugin%20contract%201.23-5B5BD6)](https://opencode.ai)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey)](#)

[English](README.md) | 简体中文

</div>

---

## 截图

| | |
| --- | --- |
| ![按项目和会话自动分组](docs/assets/screenshot-grouping.png) | ![用内置色板给回复标颜色](docs/assets/screenshot-color.png) |
| ![按颜色筛选](docs/assets/screenshot-filter.png) | ![查看全文并一键回跳](docs/assets/screenshot-reader.png) |

## 功能

- **一键收藏** — 每条已完成的助手回复下方都有书签按钮，消息右键菜单里也有同样的入口。再按一次取消收藏；同一会话里的同一条消息不会出现两份。
- **像样的面板** — `Ctrl+Shift+F` 打开收藏夹面板：看全文快照、复制、回跳原消息、改名、置顶、换色、移除。
- **跨项目分组** — 按项目、再按会话列出收藏。分组名跟随改名；已删除的来源保留最后已知的名字并标为已删除。
- **整理不费劲** — 八种颜色（文字色带对比度校正）、按置顶或各颜色筛选、紧凑视图、最新收藏／对话顺序／手动三种排序、拖拽排序，以及批量着色和批量移除。
- **语言跟随 OpenCode** — 默认英文；OpenCode 界面语言是中文时显示中文。
- **对模型友好** — 模型可以调用 `favorites.favorite_reply`，收藏最近一条已完成的回复，或按 id 收藏指定消息。

## 安装

1. 把仓库克隆到独立目录并构建：

   ```sh
   git clone https://github.com/ALEXLZN7/opencode-reply-favorites.git
   cd opencode-reply-favorites
   npm ci
   npm run build
   ```

2. 在 `~/.config/opencode/opencode.jsonc` 的 `plugins` 数组里追加插件根目录的绝对路径，保留原有配置：

   ```jsonc
   {
     "$schema": "https://opencode.ai/config.json",
     "plugins": ["/absolute/path/to/opencode-reply-favorites"]
   }
   ```

3. Desktop 提示授权插件的 `server-rpc` 能力时，允许即可。

> [!NOTE]
> 不要同时把目录放进 `~/.config/opencode/plugins/`，否则插件会被加载两次。

**环境要求：** OpenCode Desktop（插件契约 1.23；在 2.6.7 与 2.7.0 上测试过）、带 npm 的 Node.js。

## 使用

| 位置 | 作用 |
| --- | --- |
| 回复下方的书签按钮 | 收藏这条回复；再按一次取消。回复还在生成时按钮禁用。 |
| 消息右键菜单 | 对同一条回复的 **收藏到收藏夹** / **移除收藏**。 |
| `Ctrl+Shift+F`（命令面板：**打开收藏夹**） | 打开收藏夹面板。 |
| 行的 `…` 菜单 | 查看全文、复制、置顶、改名、颜色、移除。 |
| 面板工具栏 | 按「全部 / 置顶 / 八种颜色」筛选；选项菜单里有排序、紧凑视图、多选。 |
| 模型工具 `favorites.favorite_reply` | 收藏当前会话最近一条已完成的助手回复，或按 `messageID` 收藏指定消息。 |

在面板里点击一行，会在阅读器中打开这条快照，带 **返回**、**复制** 和 **回跳原消息**。已删除的来源仍可阅读，只是不能再回跳。

## 工作原理

插件一个包分两半：

- **服务端**（`src/server`）直接以 TypeScript 源码运行：把快照写入 `ctx.storage`，提供 `reply-favorites` RPC 服务和 `favorites.favorite_reply` 模型工具，并跟随会话／项目事件维护分组名称和存活状态。
- **窗口端**（`src/gui`，编译成 CommonJS 放在 `gui/`）注册面板、消息底部按钮和右键菜单项；只靠一个事件信号重绘，不轮询。

存了什么：

| 键 | 内容 |
| --- | --- |
| `fav/groups` | 项目与会话行：显示名、路径、存活标记、最后已知的会话标题。 |
| `fav/entry/<id>` | 一条收藏：不可变快照（正文、推理、工具调用、模型、token、花费）加上可改的 `title`、`pinned`、`color`、`order`。 |

收藏以这条回复第一步的 `sessionID + messageID` 作为去重键，所以底部按钮、右键菜单和模型工具都会落到同一个条目。fork 出来的子会话彼此独立。

## 数据、隐私与限制

> [!WARNING]
> 快照包含回复正文、推理和工具调用，可能含敏感信息。删除源会话**不会**清除快照——要删除副本请移除收藏。

- `list` / `sync` 时会按现有的项目和会话列表对账，插件没加载期间漏掉的事件也会被纠正。项目下已经列不出任何已收藏的会话时，项目分组标为已删除。
- 仅支持整条已完成且有正文的助手回复。单条快照上限为 2 MiB 的 UTF-8 JSON，超限整条拒绝。
- 暂不支持：搜索、标签、导出、跨设备同步、TUI 界面。
- 已知限制：写锁只在单个进程内生效（多个进程各加载一份插件时，跨进程并发写可能丢更新）；条目上千时 `list` 每次全量扫描并会明显变慢。
- 本插件与上游 [Desktop favorites 提案](https://github.com/anomalyco/opencode/pull/64680) 相互独立：不接管内置入口，也不共享收藏数据。

## 开发

```sh
npm ci
npm test          # vitest
npm run check     # tsc --noEmit
npm run build     # 把 src/gui 转译到 gui/，并校验清单
```

`gui/` 是被 Desktop 监视的已提交构建产物；改 `src/gui` 后重新构建。界面文案在 `src/gui/messages.ts`（英文基准 + 中文对照）。

设计记录和验证记录在 [`docs/`](docs) 下：[设计规格](docs/specs/2026-12-30-reply-favorites-design.md)、[实施计划](docs/plans/2026-12-30-reply-favorites.md)、[宿主 API 探针](docs/spikes/2026-12-30-spike.md)、[手工回归记录](docs/regression/2026-12-30-manual-run.md)。

## 许可

[Apache-2.0](LICENSE)。部分内容改编自 [opencode-bookmarks](https://github.com/TrogloClanker/opencode-bookmarks)（MIT）—— 见 [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt)。
