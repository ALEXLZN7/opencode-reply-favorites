# reply-favorites

[English](README.md) | 简体中文

OpenCode Desktop 的助手回复收藏夹。按项目和会话分组，同一服务上的多个项目共用一个收藏夹。

## 安装

1. 将仓库放在独立目录中，进入目录运行 `npm ci` 和 `npm run build`。
2. 在 `~/.config/opencode/opencode.jsonc` 的 `plugins` 数组中追加插件根目录的绝对路径，保留原有配置。例如：

   ```jsonc
   {
     "$schema": "https://opencode.ai/config.json",
     "plugins": ["/absolute/path/to/opencode-reply-favorites"]
   }
   ```

3. 按 Desktop 提示授权插件使用 `server-rpc`。避免同时把目录放进 `~/.config/opencode/plugins/`，以免重复加载。

## 使用

- 点击助手回复下方的收藏按钮，或使用消息右键菜单。再次点击同一入口会取消收藏；同一会话内的同一条消息不会出现两份。
- 按 `Ctrl+Shift+F` 打开收藏夹。可以查看全文、复制正文、回跳原消息、改标题、置顶或移除收藏。
- 支持八色标记、按颜色或置顶状态筛选、紧凑视图、按收藏时间或对话顺序排序、手动拖拽，以及批量着色和移除。
- 可让模型调用 `favorites.favorite_reply`。省略 `messageID` 时，收藏当前会话最近一条已完成且有正文的助手回复。

## 数据与限制

服务端 `ctx.storage` 的 `fav/groups` 保存分组名称、路径和存活状态，`fav/entry/<id>` 保存单条回复快照及收藏信息。快照包括正文、推理和工具调用，可能含敏感信息。删除源会话不会清除快照；要删除副本，请移除收藏。

分组随会话改名和项目更新事件刷新，`list` / `sync` 时还会按现有的项目和会话列表自动对账，补齐没收到的事件。已确认删除的来源保留最后已知名称，无法回跳。项目下已没有列得出来的已收藏会话时（项目已删除，或项目里已无任何会话），项目分组标为已删除。

仅支持整条已完成的助手回复。单条快照按完整 JSON 的 UTF-8 大小计算，上限 2 MiB，超限整条拒绝。暂不支持搜索、标签、导出、跨设备同步或 TUI 界面。

已知限制：

- 写锁只在单个进程内生效。多个进程各加载一份插件时，跨进程的并发写可能丢更新。
- 条目很多时 `list` 每次都会全量扫描所有条目并对账，上千条会明显变慢。

本插件与上游 [Desktop favorites 提案](https://github.com/anomalyco/opencode/pull/64680) 的会话内收藏相互独立，不接管内置入口，也不共享收藏数据。

## 许可

[Apache-2.0](LICENSE) · [第三方声明](THIRD-PARTY-NOTICES.txt)
