# reply-favorites

English | [简体中文](README.zh-CN.md)

Assistant reply favorites for OpenCode Desktop. Grouped by project and session; all projects on the same service share one favorites list.

## Install

1. Clone the repository into its own directory, then from that directory run `npm ci` and `npm run build`.
2. Add the absolute path of the plugin root to the `plugins` array in `~/.config/opencode/opencode.jsonc`, keeping your existing settings. For example:

   ```jsonc
   {
     "$schema": "https://opencode.ai/config.json",
     "plugins": ["/absolute/path/to/opencode-reply-favorites"]
   }
   ```

3. Approve the plugin's `server-rpc` capability when Desktop asks. Do not also place the directory under `~/.config/opencode/plugins/`, or the plugin will be loaded twice.

## Usage

- Click the favorite button under an assistant reply, or use the message context menu. Pressing the same entry again removes the favorite; the same message never appears twice in one session.
- Press `Ctrl+Shift+F` to open the favorites panel. From there you can read the full text, copy it, jump back to the original message, rename, pin, or remove a favorite.
- Eight colors, filters by color or pinned state, compact view, sorting by time saved or conversation order, manual drag-to-reorder, and bulk color / remove.
- The model can call `favorites.favorite_reply`. Without `messageID`, it favorites the latest completed assistant reply with text in the current session.

## Data and limits

Server-side `ctx.storage` keeps group names, paths and liveness under `fav/groups`, and each reply snapshot plus its favorite metadata under `fav/entry/<id>`. Snapshots include text, reasoning and tool calls and may contain sensitive information. Deleting the source session does not clear snapshots; remove the favorite to delete the copy.

Groups follow session rename and project update events; `list` / `sync` also reconcile against the current project and session listings to catch events that were missed. Sources confirmed deleted keep their last known name and can no longer be jumped to. A project group is marked deleted when none of its favorited sessions can be listed anymore (the project was deleted, or no sessions remain).

Only whole, completed assistant replies are supported. A snapshot's size is the UTF-8 size of the complete JSON, capped at 2 MiB; anything larger is rejected whole. Search, tags, export, cross-device sync and a TUI interface are not supported.

Known limitations:

- The write lock is per process. When several processes each load the plugin, concurrent writes across processes can lose updates.
- With many entries, `list` scans and reconciles all entries every time; thousands of entries will noticeably slow it down.

This plugin is independent of the upstream [Desktop favorites proposal](https://github.com/anomalyco/opencode/pull/64680): it does not take over the built-in entry points and shares no favorite data.

## License

[Apache-2.0](LICENSE) · [Third-party notices](THIRD-PARTY-NOTICES.txt)
