# opencode-bookmarks 面板界面实现参考（完整源码版）

来源：`TrogloClanker/opencode-bookmarks`，MIT（LICENSE：Copyright (c) 2026 TrogloClanker）。
本地完整克隆：`C:\Users\HP\AppData\Local\Temp\opencode\opencode-bookmarks`，本笔记基于本地源码逐文件通读，不是网络抓取。

版本 `2.0.3`，`contract = "1.21"`，devDependency `@opencode/plugin` `2.6.5`。README 声明支持 OpenCode Desktop 2.6.x（本地会话 2.6.3+，远程服务器 2.6.6+）。

**类型签名来源说明**：仓库未安装 `node_modules`，所以 `PanelSpec` / `PanelProps` / `PopoverProps` / `PopoverOpenSpec` / `UiVirtualListProps` / `UiHandler` / `DropPlacement` / `ToastSpec` / `TurnSummary` / `StoreValue` 等宿主全局类型的 `.d.ts` 不可见。下面的 props 与签名全部来自源码实际调用点 + `test/host.ts`（宿主 mock）+ `test/panel.test.ts`（UI mock）+ `test/desktop/compatibility.mjs`（真实 Desktop 像素级断言），凡属推断的都标了「据测试」。

## 0. 文件清单与职责

| 文件 | 职责 |
|---|---|
| `src/init.ts` | 窗口 half 的唯一入口，3 行 |
| `src/init-importer.ts` | 带 v1 导入器的构建入口 |
| `src/window.ts` | 组装：store → storage → Bookmarks → navigation → actions → panel → sync |
| `src/panel.ts` | 面板 UI 全部（列表、筛选条、选择栏、阅读器、行内取色器） |
| `src/menus.ts` | 自绘 popover 菜单（面板 ⋯ / 行 ⋯） |
| `src/actions.ts` | 宿主集成层：slot、AddMenuItem、AddCommand、timeline 缓存、书签开关 |
| `src/bookmarks.ts` | 纯数据层：key、索引、CRUD、manual 排序、Undo、forget |
| `src/navigation.ts` | 读原文、复制、回跳（Timeline）、阅读器状态 |
| `src/messages.ts` | 消息 API 读取与解析（`readMessage` / `resolveTurn` / `bookmark` / `original`） |
| `src/sync.ts` | 服务端事件 → 删除/改名同步 |
| `src/storage.ts` | `Store.Value` 的校验与坏数据隔离包装 |
| `src/model.ts` | 类型、`keyOf` 相关工具、`preview`、`validBookmark` |
| `src/order.ts` | 筛选/排序常量、`View` 偏好类型、排序比较器 |
| `src/colors.ts` | 八色 hex、对比度校正、取色器节点 |
| `src/import.ts` / `src/reader.ts` | v1 书签导入（可选构建，权限版） |
| `src/plugin.toml` | 清单：id / version / contract / stores |
| `src/*.svg` | `bookmark`、`bookmark-filled`、`grip`、`options`、`pushpin`、`sort-dot` |

---

## 1. 面板结构（panel.ts）

入口 `registerPanel(ctx: WindowContext, ui: UiLibrary, library: Bookmarks, nav: Navigation)`，用到的服务：`Dialog, Store, Sessions, Layout, Theme`。

### 1.1 模块级状态

```ts
const menus = registerMenus(ctx, ui)
const records = Store.Value<Library>("bookmarks", { items: [] })
const views = Store.SessionValue<Preferences>("view", defaultView)
const changed = ctx.CreateSignal()
let colors: { dark: boolean; mobile: boolean; inks: ReturnType<typeof bookmarkPalette> } | undefined
Theme.Changed.Connect(() => { colors = undefined; changed.Fire() })
let selection: Map<string, number> | undefined
let picker: { row?: Bookmark } | undefined
```

注意 `records` 是 **panel 自己再开的一个 `Store.Value("bookmarks")` 句柄**，与 `window.ts` 里写入用的 `data` 同名同 store。panel 只用它读 `Version()` 和订阅 `Changed`，不写。

### 1.2 AddPanel spec

```ts
ctx.AddPanel({
  id: "bookmarks", title: "Bookmarks", icon, launcher: false, width: 424,
  mobile: { kind: "drawer", title: "Bookmarks", icon, order: 30 },
  onClose: () => { menus.close(); select(); nav.closeReader() },
  onFocus: closePicker,
  closed: { title: "Bookmarks", icon },
  render(view, props) { /* ... */ },
})
```

- `icon = "opencode-response-bookmarks:bookmark"`。自定义图标名格式 = `<plugin id>:<svg 文件名去扩展名>`，svg 由构建复制到 `gui/icons/`。
- `launcher: false` 把面板从 launcher 列表里摘掉，改由 `AddMenuItem({ menu: "session.panel" })` 提供「+」入口。
- `width: 424`（窄屏抽屉由 `mobile` 接管，实测 420pt 窗口可用）。
- `onFocus` 收 `PanelProps`（据 `panel.test.ts`：`h.panels.bookmarks.onFocus!({} as PanelProps)`）。
- `props` 实际读取两个字段：`props.sessionId`、`props.placement`（测试里出现 `"side"` 与 `"mobile"`）。

### 1.3 render 的三个分支

```ts
const current = conversation(ctx)
if (!current || current.id !== props.sessionId) return null   // ① 非当前会话：整块不渲染
const detail = nav.reader()
const currentItem = detail && library.find(keyOf(detail.item))
if (detail && currentItem?.savedAt === detail.item.savedAt) { /* ② 阅读器详情态，直接 return */ }
if (!colors || colors.dark !== view.dark || colors.mobile !== mobile) {
  colors = { dark: view.dark, mobile, inks: bookmarkPalette(Theme, view.dark, mobile) }
}
const revision = [sid, session.serverId, version, views.Version(),
  records.Version(), view.dark, height].join("/")
return view.Memo("bookmarks-" + sid, revision, () => { /* ③ 列表态整棵树 */ })
```

- `height = mobile ? drawerHeight : "full"`，`version = changed.Version()`。
- `view.Memo(key, version, build)`：version 命中时宿主**不调用 build**（`panel.test.ts` 里断言「memo 命中时不重跑 `forSession` 和排序」），所以重活必须留在 build 内、依赖必须全进 version。

### 1.4 抽屉高度探测（返回 null 的 slot）

```ts
ctx.AddSlot({
  at: "window.bottom", id: "bookmark-drawer-size",
  render(_, { height }) {
    if (height && Layout.Narrow()) {
      const next = Math.max(100, Math.min(460, Math.floor(height * 0.75) - 40))
      if (next !== drawerHeight) { drawerHeight = next; changed.Fire() }
    }
    return null
  },
})
```

单测给出实测值：窗口高 406→264、510→342、866→460（`Math.min(460, …)` 封顶）。初始 `drawerHeight = 280`。

### 1.5 列表态树形

```
ui.col({ w:"full", h: height, shrink:true, minH:0, onPress: activePicker ? closePicker : undefined }, [
  ui.row({ px:10, py:8, gap:3, align:"center", wrap:true }, [
    ...filters.map(f => ui.button({ key:"filter-"+f.kind, text: f.label + "  " + matches(f.kind).length,
      variant: filter===f.kind ? "neutral" : "ghost-muted", size:"small", pressed: filter===f.kind,
      onPress: () => setView({ filter: f.kind }) })),
    ui.box({ grow:1 }),
    ui.iconButton({ key:"bookmarks-options", icon:"…:options", label:"Bookmarks options",
      variant:"ghost-muted", size:"small", onPress: options }),
  ]),
  ui.box({ h:1, w:"full", fill:"border-weak" }),
  !!selection && selectionBar(),
  !!selection && !!activePicker && !!selected.length && swatches(selected, "bookmark-colors"),
  rows.length ? ui.virtualList({...}) : ui.col(空态),
])
```

筛选按钮文字用**两个空格**分隔标签和计数（`"All  2"`，兼容测试用 `/All\s+2/` 匹配）。顶层 col 的 `onPress` 用来点空白关掉取色器。

### 1.6 virtualList props

```ts
ui.virtualList({ key: "bookmarks-list-" + sid + filter, count: rows.length, version: revision,
  w: "full", grow: 1, minH: 0, px: 8, py: 6, gap: canDrag ? 0 : rowGap,
  estimatedRowHeight: (compact ? actionHeight : 56) + 2 * rowPadding,
  scrollToIndex: colorIndex >= 0 ? colorIndex : undefined,
  rowKey: i => rows[i].partID, renderRow })
```

常量：`rowGap = 3`、`actionHeight = 24`、`rowPadding = compact ? 3 : 6`。
实测（`compatibility.mjs`）：紧凑行 **30pt 高 + 3pt 间隔**（相邻行顶距 33pt）；key 带 `filter` 是为了让切筛选时整表重建。

### 1.7 用到的 `ui.*` 节点（全量，14 个）

| 节点 | 实际用到的 props |
|---|---|
| `ui.col` | `w`,`h`,`grow`,`shrink`,`minH`,`minW`,`gap`,`pad`,`px`,`py`,`pl`,`pr`,`pb`,`align`,`justify`,`center`,`radius`,`fill`,`scrollY`,`key`,`role`,`label`,`cursor`,`focusable`,`onPress` |
| `ui.row` | 同上 + `wrap`,`hoverGroup`,`hover`,`press`,`hoverTransition`,`opacity`,`disabled`,`onHover`,`selected`,`pin`,`help`,`helpSide` |
| `ui.box` | `w`,`h`,`grow`,`radius`,`fill`,`pin:{left,right,top,bottom}`,`revealOnHover`,`center`,`help`,`my`,`clip`,`role`,`focusable`,`cursor`,`label`,`hoverGroup`,`press`,`onPress`,`key` |
| `ui.frame` | `key`,`role`,`label`,`direction`（`"row"`/`"col"`）,`align`,`gap`,`wrap`,`w`,`pad`,`radius`,`fill`,`shadow`,`focusGroup`,`focusReturn`,`keys`,`onKey` |
| `ui.virtualList` | `key`,`count`,`version`,`w`,`grow`,`minH`,`px`,`py`,`gap`,`estimatedRowHeight`,`scrollToIndex`,`rowKey`,`renderRow` |
| `ui.button` | `text`,`icon`,`size:"small"`,`variant`（`neutral`/`ghost`/`ghost-muted`/`danger`）,`pressed`,`disabled`,`onPress`,`key` |
| `ui.iconButton` | `icon`,`label`,`help`,`helpSide`,`variant`,`size`,`h`,`onPress`,`key` |
| `ui.icon` | `ui.icon(name, { size, color, opacity, hoverGroupColor })` |
| `ui.text` | `ui.text(str, { weight, size, lineHeight, color, hoverGroupColor, wrap, noWrap, maxLines, truncate, selectable, textAlign, role })` |
| `ui.markdown` | `{ key, w:"full", source, selectable:true }` |
| `ui.checkbox` | `{ key, text:"", checked, label, onChange }`（注意是 `onChange`，不是 `onPress`） |
| `ui.dragItem` | `{ key, group, data, cursor:"grab", pad }` |
| `ui.dropZone` | `{ key, group, w, pb, onDrop }` |
| `ui.hex` | `ui.hex("#rrggbb")` → 颜色字符串，直接喂 `color` / `fill`（测试 mock 就是恒等函数） |

未使用：`ui.tree`、`ui.collapsible`、`ui.badge`、`ui.field`。

### 1.8 阅读器详情态

```
ui.col({ w:"full", h: height, minH:0, shrink:true, gap:12, pad:12 }, [
  ui.row({ w:"full", align:"center", justify:"between", gap:8, wrap:true }, [
    ui.button({ text:"Back to bookmarks", icon:"reset", size:"small", onPress: nav.closeReader }),
    hasText && ui.button({ text:"Copy", icon:"copy", size:"small",
                           onPress: () => ctx.services.System.CopyText(text) }),
  ]),
  ui.col({ key:"bookmark-original-"+item.partID, grow:1, minH:0, scrollY:true, gap:10 }, [
    !!item.title && ui.text(item.title, { weight:"semibold", wrap:true }),
    hasText && (item.kind === "response"
      ? ui.markdown({ key:"bookmark-markdown", w:"full", source: text, selectable:true })
      : ui.text(text, { color:"text-base", selectable:true, wrap:true, size:13, lineHeight:20 })),
    !!attachments.length && ui.text(单复数标题, { weight:"medium", color:"text-weak", size:12 }),
    ...attachments.map(name => ui.text(name, { selectable:true, wrap:true, size:13 })),
  ]),
])
```

response 走 `ui.markdown`（实测高度 >60pt，保留标题/表格/代码块），prompt 走纯 `ui.text`（原样字面量，不解析 Markdown）。`wrap: true` 的按钮行在 280pt 抽屉里会换行（实测）。

### 1.9 空态

```ts
ui.col({ grow:1, center:true, pad:18, gap:9 }, [
  ui.icon("…:bookmark", { size:19, color:"icon-weak" }),
  ui.text(all.length ? "No " + filter + " bookmarks" : "No bookmarks yet", { weight:"medium" }),
  ui.text(提示文案, { color:"text-weak", wrap:true, textAlign:"center", size:13 }),
])
```

---

## 2. 菜单组织（menus.ts + actions.ts）

### 2.1 两条路径

1. **宿主菜单 `ctx.AddMenuItem`**：消息右键菜单、面板「+」菜单。宿主绘制，但 **Desktop 2.6 构建 `Menu.OpenAsync` 时会丢 `MenuEntry.icon`**（源码注释）。
2. **自绘 popover `ctx.AddPopover`**：面板 ⋯、行 ⋯。图标 / 勾 / 危险色全自绘，宿主只管定位与关闭。

### 2.2 AddMenuItem（actions.ts）

```ts
ctx.AddMenuItem({
  menu: "session.message",
  id: (remove ? "remove-" : "bookmark-") + kind,
  icon: remove ? "…:bookmark-filled" : "…:bookmark",
  title: remove ? "Remove bookmark" : "Bookmark " + kind,
  when: (_, m) => !!m && m.role === role && !!lookup(m.sessionId, m.messageId) === remove &&
    (role !== "user" || !!turnAt(m.sessionId, m.messageId)),
  run: (_, m) => { if (m && !!lookup(m.sessionId, m.messageId) === remove) void toggle(m.sessionId, m.messageId, true, role) },
})
```

- `session.message` 回调签名 `(_: view, m)`，`m` 带 `role` / `sessionId` / `messageId`。
- 同一功能注册两次（add / remove），靠 `when` 互斥；`when` 与 `run` 都重查一次 `lookup`，防菜单打开后状态变了。

面板菜单项签名不同，参数直接是 sid：

```ts
ctx.AddMenuItem({
  menu: "session.panel", id: "open-bookmarks", title: "Bookmarks", icon: "…:bookmark",
  keybind: "opencode-response-bookmarks.toggle", order: 100,
  when: sid => !!sid && !Layout.Narrow(),
  opened: sid => Layout.PanelState(tab, sid) !== "closed",
  run: sid => Layout.OpenPanel(tab, { sessionId: sid }),
})
```

`keybind` 写 `<pluginId>.<commandId>`；`opened` 决定菜单项的已打开态。

### 2.3 AddCommand

```ts
ctx.AddCommand({ id, title, section: "session", group: "Bookmarks", bind, editable: true,
  requiresSession: true, hidden: id === "previous" || id === "next",
  run() {
    if (Dialog.AnyOpen() || !Sessions.Routed()) return false
    if (Layout.RegionFocused() && Layout.PanelState(tab) !== "visible" && id !== "toggle") return false
    return run()
  } })
```

快捷键按平台分前缀：mac `ctrl+mod+`（k/j/h/up/down），其他 `ctrl+shift+`（k/j/h/pageup/pagedown）。`run()` 返回 `false` 表示不生效。

### 2.4 自绘 popover 菜单（menus.ts）

```ts
export type MenuAction = { id: string; title: string; icon: string
  enabled?: boolean; danger?: boolean; checked?: boolean; run: () => void }
interface BookmarkMenu { title: string; width: number; sections: { title?: string; items: MenuAction[] }[] }

export function registerMenus(ctx: WindowContext, ui: UiLibrary) {
  const { Popover, Layout } = ctx.services
  const root = "bookmark-menu"
  let serial = 0
  let active: { serial: number; menu: BookmarkMenu; valid: () => boolean } | undefined
  ctx.AddPopover({ id: root, render })
  ctx.services.Sessions.RoutedChanged.Connect(close)
  return { open, close }
}
```

**弹出**：

```ts
function open(anchorKey: string, menu: BookmarkMenu, valid: () => boolean) {
  if (!valid()) return
  active = { serial: ++serial, menu, valid }
  Popover.Open({ id: root, anchorKey, triggerKey: anchorKey, align: "end", data: { serial } })
  Layout.Focus("bookmark-menu-" + menu.sections[0].items[0].id)
}
function close() { active = undefined; if (Popover.IsOpen(root)) Popover.Close() }
```

- `anchorKey` / `triggerKey` 都传触发按钮的 `key`；`align: "end"` 右对齐。
- `data: { serial }` 是世代号，`render` 里 `if (!request || request.serial !== props.data?.serial) return null` 丢弃过期请求。
- 弹出后立刻 `Layout.Focus` 第一项（注释：宿主聚焦的是外层 popover，方向键不会立即生效）。
- `valid()` 在 open 时和每项 `onPress` 前各查一次。

**render 结构**：

根节点 `ui.frame({ key: root, role:"list", label: menu.title, focusGroup:true, w: menu.width, pad:2, radius:6, fill:"surface-1", shadow:"floating" }, children)`；section 之间插 `ui.box({ w:"full", h:1, my:2, fill:"border-weak" })`；section 标题 `ui.text(title, { role:"heading", size:11, weight:"medium", color:"text-faint", lineHeight:16, px:12, py:4 })`。

单项（关键行）：

```ts
ui.row({ key: "bookmark-menu-" + item.id, role: "button",
  label: item.title + (item.checked ? ", selected" : ""),
  w: "full", h: 28, px: 12, gap: 8, radius: 4, align: "center",
  focusable: enabled, disabled: !enabled, opacity: enabled ? 1 : 0.45,
  hoverGroup: enabled, onHover: enabled ? hover : undefined,
  press: enabled ? "surface-press" : undefined, hoverTransition: "instant",
  onPress: enabled ? () => { if (request !== active || !Popover.IsOpen(root)) return
    close(); if (request.valid()) return item.run() } : undefined,
}, [ /* hover 底、icon、text、尾随 check */ ])
```

- **图标**：`ui.icon(item.icon, { size:16, color: item.danger ? "status-danger" : "icon-weak" })`。
- **危险态**：无专门 API，`danger: true` → 图标与文字都用 `status-danger`。
- **禁用态**：`enabled === false` → `disabled:true` + `opacity:0.45`，且不挂 `onPress` / `onHover`（测试断言 `onPress` 为 `undefined`）。
- **选中态**：两种做法并存——菜单项自己把 `icon` 换成 `"check"`；或保留原图标并在右侧补 `ui.icon("check", { size:16, color:"icon-base" })`（条件 `item.checked && item.icon !== "check"`）。
- **键盘**：`onHover(event: UiEvent)` 里 `if (event.entered && request === active && Popover.IsOpen(root)) Layout.Focus(key)`，鼠标悬停与方向键共用焦点；`focusGroup: true` 圈住列表。

### 2.5 两个菜单的内容

面板 ⋯（anchorKey `"bookmarks-options"`, width 270）：
- `Sort by`：四项，命中项 `icon:"check"`、其余 `icon:"…:sort-dot"`
- `Other options`：`Compact view`（`bullet-list`, `checked: compact`）、`Select bookmarks`（`checklist`, `enabled: !!rows.length`）
- `Cleanup`：`Remove All Prompt Bookmarks` / `Remove All Response Bookmarks`（`trash`, `danger:true`, `enabled` 看数量）
- 末段：`Remove All`

行 ⋯（anchorKey `"bookmark-row-<partID>-options"`, width 204）：
- `View full message`(`eye`) / `Copy prompt|response`(`copy`) / `Pin|Unpin`(`…:pushpin`) / `Rename`(`pencil-line`) / `Bookmark color`(`outline-text`)
- 仅当 `item.title` 非空才追加 `Reset to default title`(`reset`)
- `manual` 排序时追加一段 `Move up`(`arrow-up`) / `Move down`(`chevron-down`)，`enabled` 由同 pinned 组内的 index 决定
- 末段 `Remove`(`trash`, `danger:true`)

危险操作统一 `Dialog.ConfirmAsync({ title, body, confirmLabel:"Remove", destructive:true })`；重命名用 `Dialog.PromptAsync({ title:"Rename bookmark", initial: item.title, placeholder: item.preview, confirmLabel:"Save" })`。

---

## 3. 条目行（panel.ts `renderRow`）

```ts
const item = rows[index]
const id = keyOf(item)                          // JSON.stringify([server, sessionID, partID])
const key = "bookmark-row-" + item.partID
const checked = selection?.get(id) === item.savedAt
const title = item.title || item.preview
const kind = item.kind === "prompt" ? "Prompt" : "Response"
const surface = index === colorIndex ? inks.hover : checked ? inks.selected : inks.normal
const color = item.color ? ui.hex(surface[item.color]) : undefined
const hoverGroupColor = item.color ? ui.hex(inks.hover[item.color]) : undefined
const group = "bookmarks-" + sid + (item.pinned ? "-pinned" : "-normal")
const actionKey = key + "-options"
```

`content` 是一个 `ui.row`（`key`, `w:"full"`, `align:"center"`, `gap:7`, `px:6`, `py:rowPadding`, `radius:6`, `hoverGroup: !!item.color`, `hover: index === colorIndex ? undefined : "surface-hover"`, `fill: checked ? "surface-selected" : undefined`），子节点顺序：

1. **拖拽手柄**（仅 `canDrag`）：`ui.dragItem({ key: key+"-grip", group, data: id, cursor:"grab", pad:3 }, [ui.icon("…:grip", { color:"icon-weak", size:15 })])`
2. **多选框**（仅多选）：`ui.checkbox({ key: key+"-check", text:"", checked: !!checked, label:"Select "+title, onChange: () => toggle(item) })`
3. **置顶标记**：`item.pinned && ui.icon("…:pushpin", { size:16, color:"icon-weak" })`
4. **主点击区**：`ui.col({ key: key+"-jump", grow:1, shrink:true, minW:0, minH: compact ? actionHeight : 2*actionHeight, justify:"center", gap:3, role:"button", label: title, cursor:"pointer", focusable:true, onPress: press }, [...])`
   - `ui.text(title, { weight:"medium", size:13, lineHeight:19, color: color ?? "text-strong", hoverGroupColor, wrap: !compact, noWrap: compact, maxLines: compact ? 1 : 2, truncate:true })`
   - `!compact && !!item.title && ui.text(item.preview, { color: color ?? "text-base", hoverGroupColor, size:12, maxLines:2, wrap:true, truncate:true })`
   - `!compact && ui.text(kind, { color: color ?? "text-weak", hoverGroupColor, size:12 })`
5. **动作区**（仅非多选）：`ui.frame({ direction: compact ? "row" : "col", align:"center", gap: compact ? 7 : 0 }, [eye, ⋯])`
   - `ui.iconButton({ key: key+"-view", icon:"eye", variant:"ghost-muted", size:"small", h: actionHeight, label: viewMessageLabel, help: viewMessageLabel, helpSide:"left", onPress: () => viewMessage(item) })`
   - `ui.iconButton({ key: actionKey, icon:"…:options", variant:"ghost-muted", size:"small", h: actionHeight, label:"Bookmark options", onPress: () => rowMenu(item, actionKey) })`

要点：

- **颜色点：行里没有**。颜色作用在三段文字的 `color` 上，hover 时切 `hoverGroupColor`（只有父级 `hoverGroup: true` 才生效）。色点只存在于取色器。
- **相对时间：没有**。行内只有 标题 / 预览 / 类型 三段；`savedAt` 只用于排序与选中判等。
- **置顶**：一个 16px 的 pushpin 图标，不是徽章也不是底色。
- **点击语义**：`press = () => { if (selection) return toggle(item); closePicker(); nav.jump(item) }`——多选时点整行等于勾选。
- **取色器内联**：命中行外包 `ui.col({ w:"full", radius:8, fill:"surface-hover" }, [content, swatches([item], actionKey)])`。
- **dropZone 包裹**：`if (!canDrag) return tile`，否则 `ui.dropZone({ key: key+"-drop", group, w:"full", pb: rowGap, onDrop }, [tile])`。
- 实测几何（`compatibility.mjs`）：紧凑模式下 eye 与 ⋯ **同一 y 且 eye 在左**；非紧凑 eye 在 ⋯ **正上方**（x 相同、eye 底 ≤ ⋯ 顶），两个 iconButton 宽高相同；紧凑行标题单行且行高 ≤20pt。

---

## 4. 拖拽排序（panel.ts + order.ts + bookmarks.ts）

### 4.1 原生 `ui.*` 拖拽，不自己算坐标

```ts
ui.dragItem({ key: key + "-grip", group, data: id, cursor: "grab", pad: 3 }, [gripIcon])
ui.dropZone({ key: key + "-drop", group, w: "full", pb: rowGap, onDrop: e => {
  if (e.data && here()) library.move(session, filter, e.data, id, e.placement)
} }, [tile])
```

- 事件对象形状（据 `panel.test.ts`）：`{ kind: "drag", data: string, placement: DropPlacement }`。`placement` 取 `"inside"`（默认）/ `"before"` / `"after"`。
- `group` 相同才能互投：`"bookmarks-" + sid + (pinned ? "-pinned" : "-normal")`，**置顶与未置顶是两个独立拖拽组**。
- `dropZone` 的 `pb: rowGap` 兼作行间隔（此时 `virtualList.gap = 0`），行间空隙也是有效投放区。测试断言：manual 下每行都有独立 `key` 的 dropZone，且 `pb > 0`。
- 多选模式（`selection` 存在）下 `canDrag = false`，拖拽手柄与 dropZone 全部消失。

### 4.2 顺序持久化

顺序不单独存，写回每条书签的 `manualPosition: number`，随全局 `Store.Value("bookmarks")` 落盘。

`order.ts`：

```ts
case "manual":
  return [...items].sort((a, b) =>
    (a.manualPosition ?? Infinity) - (b.manualPosition ?? Infinity) || a.savedAt - b.savedAt)
```

`panelOrder(items, sort, session)` 永远把 pinned 排前面：`[...rows.filter(pinned), ...rows.filter(!pinned)]`，所以拖拽只在同 pinned 状态内重排。

`bookmarks.ts`：

```ts
startManual(session, previous) {
  const items = this.candidates().filter(item => inSession(item, session))
  const positions = new Set(items.map(item => item.manualPosition)); positions.delete(undefined)
  if (positions.size === items.length) return          // 已无重复槽位，幂等
  const sort = positions.size ? "manual" : previous
  this.savePositions(new Map(ordered(items, sort, session).map((item, index) => [keyOf(item), index])))
}
move(session, filter, key, target, placement = "inside") {
  // peers = ordered(forSession, "manual").filter(同 pinned && (filter==="all" || kind===filter))
  // from/to = ids.indexOf(key/target)
  if (placement === "before" && from < to) to--
  if (placement === "after" && from > to) to++
  ids.splice(from, 1); ids.splice(to, 0, key)
  this.savePositions(new Map(ids.map((id, i) => [id, peers[i].manualPosition!])))
}
```

- `savePositions` 把**新顺序映射到 peers 原有的槽位值**上：`change(item => position === undefined || position === item.manualPosition ? item : { ...item, manualPosition: position }, true)`，第二个参数 `includePending = true` 会同步改写待恢复批次里的条目。
- 结论：只置换可见同组的槽位；被筛选隐藏的、pinned 状态不同的、临时删除中的条目保留原位。
- `setView({ sort: "manual" })` 时先调 `library.startManual(session, sort)` 归一化槽位，再写 `views`。

### 4.3 排序选项与筛选常量（order.ts）

```ts
export const sortOptions = [
  { sort: "newest", label: "Newest saved" }, { sort: "oldest", label: "Oldest saved" },
  { sort: "conversation", label: "Conversation order" }, { sort: "manual", label: "Manual" },
] as const
export const filters = [
  { kind: "all", label: "All" }, { kind: "prompt", label: "Prompts" }, { kind: "response", label: "Responses" },
] as const
export interface View { filter: ...; sort: ...; compact: boolean }
export const defaultView: View = { filter: "all", sort: "newest", compact: false }
```

`readView(view)` 是纯校验（filter/sort 白名单 + `typeof compact === "boolean"`），不合法退回 `defaultView`。

`conversationOrder` 三级比较：同 `messageID` 比 `textOrdinal(partID)` → `messageCreatedAt` → 仅当时间戳相同才懒加载 `session.order?.()`（= `Timeline.Turns(id).map(t => t.messageId)`）建 Map 查序，最后 `messageID` 字典序兜底。

---

## 5. 颜色（colors.ts）

### 5.1 八色硬编码 hex 对

```ts
const palette: Record<BookmarkColor, [string, string]> = {
  red:    ["#ff736c", "#b62420"], orange: ["#ffab40", "#9d4c00"], yellow: ["#f1da57", "#796400"],
  green:  ["#7bdc85", "#167039"], cyan:   ["#46def1", "#006e7e"], blue:   ["#81adff", "#1858b6"],
  purple: ["#bd95ff", "#6a36b1"], pink:   ["#ff88c8", "#a61d68"],
}
```

每项 `[暗色主题用, 亮色主题用]`。色名表在 `model.ts`：`bookmarkColors = ["red","orange","yellow","green","cyan","blue","purple","pink"] as const`。测试断言暗色下 cyan = `#46def1`、亮色下 `#006e7e`。

### 5.2 对比度校正

```ts
export function bookmarkPalette(theme: ThemeService, dark: boolean, mobile: boolean) {
  const base = rgb(theme.Resolve(mobile ? "bg-weak" : "bg-base"))
  function overlay(token: "surface-hover" | "surface-selected") {
    const hex = theme.Resolve(token)
    const alpha = hex.length === 9 ? parseInt(hex.slice(7), 16) / 255 : 1
    return forSurface(mix(base, rgb(hex), alpha), dark)
  }
  return { normal: forSurface(base, dark), hover: overlay("surface-hover"), selected: overlay("surface-selected") }
}
```

- `forSurface(background, dark)`：按 `textContrast = 4.5` 逐色检查 WCAG 对比度（`luminance()` / `preferWhite()`），不达标就从该色相向纯白或纯黑 `mix()`，二分 8 次取刚好达标的混合值。结果是**可安全当文字色**的 hex。
- `Theme.Resolve` 返回 `#RRGGBBAA`（测试 mock：`surface-*` 返回 `#ffffff0f` / `#0000000a`，背景返回 `#161616ff` / `#ffffffff`），所以要先按 alpha 合成到真实底色上再算对比度。
- panel 里按 `(view.dark, mobile)` 缓存，`Theme.Changed` 时清空并 `changed.Fire()`；测试验证同色系换主题后行文字色与色块 `fill` 都会重算，而已保存的 `color` 字段不变。

### 5.3 取色器节点

```ts
function button(id, label, child, run) {
  const swatch = ui.box({ w: 26, h: 26, center: true, help: label }, [child])  // tooltip 挂子节点
  return ui.box({ key: "bookmark-color-" + id, role: "button", focusable: true, cursor: "pointer",
    label: id === current ? label + ", selected" : label,
    w: 26, h: 26, center: true, radius: 6, clip: 6, hoverGroup: true, press: "surface-press", onPress: run,
  }, [ id !== current && ui.box({ pin: {...全边}, fill: "surface-selected", revealOnHover: true }), swatch ])
}
return ui.frame({ key: "bookmark-color-picker", role: "group", label: "Bookmark color",
  direction: "row", w: "full", wrap: true, gap: 2, pl: 12, pr: 4, pb: 10,
  focusGroup: true, focusReturn: trigger, keys: ["Escape"], onKey: cancel }, [ ...8 色 + 可选 reset ])
```

- 色点本体：`ui.box({ w:16, h:16, radius:8, center:true, fill: ui.hex(inks[color]) }, [ color === current && ui.icon("check", { size:16, color: ui.hex(preferWhite(...) ? "#ffffff" : "#000000") }) ])`——16px 正圆 + 命中打勾，勾色按底色算黑白。
- 外层 26×26 可点击 box，`clip: 6` 裁掉 Desktop 焦点环；非当前项用 `revealOnHover` 的中性 fill 表示键盘焦点。
- `focusReturn: trigger` + `keys: ["Escape"]` / `onKey: cancel`：Esc 关闭并把焦点还给触发按钮（`trigger` = ⋯ 按钮 key 或 `"bookmark-colors"`）。
- `items.some(item => item.color)` 才追加 `reset` 按钮（`ui.icon("reset", { size:14, color:"icon-base" })`，`choose()` 不带参数）。
- `initialSwatch(items)` = `"bookmark-color-" + (sharedColor(items) ?? bookmarkColors[0])`，`openPicker` 里 `Layout.Focus(initialSwatch(items))`；`sharedColor` 全同色才返回值，混合选择时不显示勾（测试有断言）。
- 打开取色器时 `virtualList.scrollToIndex = colorIndex`，把命中行滚进视口。

---

## 6. 筛选 / 排序 / 紧凑 / 多选的状态与 UI

### 6.1 视图偏好

- 存 `Store.SessionValue<Preferences>("view", defaultView)`，per-session key = `sid`。读取一律 `readView(views.Get(sid))`。
- 唯一写入口：

```ts
const setView = (edit: Partial<Preferences>) => {
  if (!here()) return
  if (edit.sort === "manual") library.startManual(session, sort)
  views.Set(sid, { ...pref, ...edit })
  select()            // 顺手清掉多选与取色器
}
```

### 6.2 筛选 UI

行内按钮组（非下拉），每个按钮带实时计数，命中用 `variant:"neutral" + pressed:true`，其余 `ghost-muted`。`matches(kind) = kind === "all" ? all : all.filter(b => b.kind === kind)`，`all = library.forSession(session)`（天然排除别的会话，测试断言）。

### 6.3 排序 / 紧凑 / 多选入口

全在面板 ⋯ popover 里（见 §2.5）：排序项用 `checked` + 图标切换（`check` vs `…:sort-dot`）；紧凑是带 `checked: compact` 的开关项；多选是 `enabled: !!rows.length` 的普通项，`run: () => select(new Map())`。

### 6.4 多选状态

```ts
let selection: Map<string, number> | undefined     // keyOf(item) → savedAt
function select(next?: Map<string, number>) {
  if (next && !selection) nav.closeReader()
  selection = next; picker = undefined; changed.Fire()
}
const toggle = (item: Bookmark) => {
  if (!selection || !here() || !library.isCurrent(item)) return
  const id = keyOf(item)
  const next = new Map(selection)
  if (next.get(id) === item.savedAt) next.delete(id); else next.set(id, item.savedAt)
  select(next)
}
```

- 值存 `savedAt` 而不是 `true`：同一 key 重新保存会换 `savedAt`，用于识别过期引用。测试验证「别的窗口替换同一条后选中态自动失效，批量按钮变 disabled」。
- `selection` 是闭包变量（非 Store），靠 `changed.Fire()` 进 revision 触发 Memo 重建。
- 多选联动：`canDrag = manual && !selection`（禁拖拽）、行内 checkbox 取代右侧 iconButton 组（测试断言多选下没有 eye）、顶部插 `selectionBar()`、批量取色器 `swatches(selected, "bookmark-colors")`。

### 6.5 selectionBar

```ts
ui.row({ align:"center", gap:3, px:6, py:4, wrap:true }, [
  ui.button({ text: full ? "Deselect all" : "Select all", size:"small", variant:"ghost",
              onPress: () => select(full ? new Map() : selectionOf(rows)) }),
  ui.text(String(selected.length), { size:12, color:"text-weak", grow:1 }),
  ui.button({ key:"bookmark-colors", text:"Color", size:"small", disabled: !selected.length,
              onPress: () => activePicker ? closePicker() : openPicker() }),
  ui.button({ text:"Remove", variant:"danger", size:"small", disabled: !selected.length, onPress: () => remove("selected") }),
  ui.button({ text:"Done", variant:"ghost", size:"small", onPress: () => select() }),
])
```

### 6.6 数据变更时的自愈（`records.Changed`）

```ts
records.Changed.Connect(() => {
  const detail = nav.reader()
  if (!detail && !selection && !picker) return
  if (detail && !library.isCurrent(detail.item)) nav.closeReader()
  if (picker?.row && !library.isCurrent(picker.row)) closePicker()
  if (!selection) return
  const session = conversation(ctx)
  if (!session) return select()
  const { filter } = readView(views.Get(session.id))
  if (!library.forSession(session).some(b => filter === "all" || b.kind === filter)) return select()
  for (const [id, savedAt] of selection) if (library.find(id)?.savedAt !== savedAt) selection.delete(id)
  if (!selection.size) closePicker()
})
```

`Sessions.RoutedChanged.Connect(() => select())` 切会话直接清空多选。批量删除走 `remove(scope)`：先 `Dialog.ConfirmAsync`，回来后重查 `here()`（确认期间切会话就放弃，测试有断言），再 `library.removeAll(session, batch)`；`removeAll` 用 `selectionOf(confirmed)` 二次核对，只删 `savedAt` 仍匹配的条目。

---

## 7. 数据模型与存储（model.ts / storage.ts / bookmarks.ts）

### 7.1 Bookmark 字段

```ts
export interface Bookmark {
  server: string; sessionID: string; sessionTitle: string
  kind: BookmarkKind            // "prompt" | "response"
  messageID: string
  partID: string                // prompt: === messageID；response: messageID + ":text:" + n
  preview: string; title: string
  color?: BookmarkColor; pinned?: boolean; manualPosition?: number
  messageCreatedAt: number; savedAt: number
  anchorID?: string             // 宿主把多条 assistant 消息聚合到一轮的首个 step
}
export type Conversation = Pick<Session, "id" | "serverId" | "title"> & { order?: () => string[] }
export type Library = { items: readonly Bookmark[] }
```

- 唯一键 `keyOf(item)` = `JSON.stringify([item.server, item.sessionID, item.partID])`（参数类型 `Pick<Bookmark, "server"|"sessionID"|"partID">`）。
- 会话分组键 = `JSON.stringify([server, sessionID])`。
- `inSession(item, session)` = `item.server === session.serverId && item.sessionID === session.id`。
- `textOrdinal(partID)` 用 `/:text:(\d+)$/`，取不到 `-1`。
- `preview(text)`：`trim().replace(/\s+/gu," ")`，按码点切前 320，超 150 则取 149 + `"…"`。
- `validBookmark(input)` 严格运行时校验：7 个字符串字段、`server/sessionID/messageID` 非空、`kind` 与 `partID` 形态必须自洽（prompt 要求 `partID === messageID`；response 要求 `textOrdinal >= 0` 且 `partID === messageID + ":text:" + n`）、两个时间戳有限、`color` 在白名单、`pinned` 是 boolean、`manualPosition` 有限、`anchorID` 是 string。

### 7.2 存储句柄

- 全局：`Store.Value<unknown>("bookmarks", { items: [] })` → 句柄有 `Get()` / `Set(v)` / `Version()` / `Changed`（据 `test/host.ts`）。
- 会话级：`Store.SessionValue<Preferences>("view", defaultView)` → `Get(sid)` / `Set(sid, v)` / `Version()`，**没有 `Changed`**（mock 里就没有）。
- `plugin.toml` 必须声明 `[[stores]] name = "bookmarks"` 与 `[[stores]] name = "view" scope = "session"`。
- 注释明确：`SessionValue` 超过 50 个会话会被淘汰，耐久数据必须放全局 store。

### 7.3 storage.ts 包装

`bookmarkStorage(data: StoreValue<unknown>, warn)` 返回 `{ get value(): Library, set(next: Library) }`：

- `snapshot(raw)`：根结构不认识 → `{ value:{items:[]}, rejected:[], extra:{ recovery: raw } }`；正常 → 逐条 `validBookmark`，不通过进 `rejected`，其余字段进 `extra`。
- `set(next)` 写回时把 `rejected` 与 `extra` 一起塞回去：`data.Set({ ...extra, items: rejected.length ? [...next.items, ...rejected] : next.items })`。**读操作永不重写 store。**
- 缓存 key 用 `data.Version()`（`revision !== version` 才重算）；有坏数据时 `warn({ ...extra, items: rejected })` 只报一次。

### 7.4 Bookmarks 类（纯数据层）

- 依赖注入两个窄接口：`type Storage = { readonly value: Library; set(value: Library): void }`、`type Toasts = { show(options): { dismiss(): void } }`——不碰 `ctx` / `ui` / services，可直接单测。
- `indexBookmarks(source)` 建三张表：`keys: Map<keyOf, Bookmark>`、`sessions: Map<sessionKey, { items, messages, anchors }>`。`messages` 保留同 `messageID` 第一个（最新）保存的 part；`anchors` 按 `anchorID` 建。
- 索引失效靠引用比较：`if (this.cached?.source !== items) this.cached = indexBookmarks(items)`——因为 store 在版本变化前返回同一不可变快照（含别的窗口的写入）。
- 读 API：`forSession(session)`、`forMessage(session, id)`（先 `messages` 再 `anchors`）、`find(key)`、`isCurrent(item)`（`find(keyOf(item))?.savedAt === item.savedAt`）、`candidates()`（当前条目 + 待恢复批次）。
- 写 API：`add(item, notify?)`、`newBookmarks(items)`（去重）、`restore(items)`、`rename(key, title)`、`setColors(confirmed, color)`、`togglePin(key)`、`startManual`、`move`、`sessionRenamed`、`remove(key)`、`removeAll(session, confirmed?)`、`forget(server, sessionID, messageID?)`、`dispose()`。
- `change(edit, includePending = false)` 是统一写路径：`items.some((item, i) => item !== current[i])` 才 `store.set`，避免无变更写盘。
- Undo：`undoDuration = 5000`，`offerUndo(title, description, undo, onDismiss)` 弹带 `Undo` 动作的 Toast + 定时器；`removed: Set<{ items, dismiss }>` 挂起待恢复批次，`saveUndos: Map<key, dismiss>` 挂起「刚保存」的撤销，`cancelRestores(matches)` 在同 key 再次出现时清掉撤销（防 Undo 复活已删消息）。`dispose()` 把两类 Toast 全部 dismiss。

---

## 8. 消息读取与回跳（messages.ts / navigation.ts）

### 8.1 readMessage

```ts
export async function readMessage(server: ServerService, owner: string, sid: string, id: string): Promise<Read> {
  const path = "/api/session/" + server.EncodeUri(sid) + "/message/" + server.EncodeUri(id)
  try {
    const res = await server.RequestAsync("GET", path, null, { server: owner, timeout: 10 })
    const body = res.json
    if (res.ok && body?.data?.id === id) return { status: "ok", source: body.data }
    if (res.status === 404 && body?.sessionID === sid) {
      if (body._tag === "SessionNotFoundError") return { status: "session" }
      if (body._tag === "MessageNotFoundError" && body.messageID === id) return { status: "message" }
    }
    return { status: "unknown", unavailable: [0, 401, 429, 502, 503, 504].includes(res.status) }
  } catch { return { status: "unknown", unavailable: true } }
}
```

`Read = { status:"ok"; source } | { status:"session"|"message" } | { status:"unknown"; unavailable }`。请求打到**条目自己的 `item.server`**（`owner`），删除判定必须靠带 `_tag` 且 ID 匹配的类型化 404。

`Source` 形状：`{ id, type, text?, time?:{created?}, files?:{name?}[], content?:{type,text?}[] }`。

- `parts(source)` = `(source.content ?? []).filter(p => p.type === "text")`
- `original(source, item)`：先校验 `source.id === item.messageID`；prompt 取 `source.text`，response 取 `parts(source)[textOrdinal(item.partID)]?.text`
- `attachmentNames(source)`：仅 `type === "user"`，取 `files[].name` 的 basename（`split(/[/\\]/).pop()`），空名回退 `"Attachment N"`
- `bookmark(source, session, anchorID?)`：user → `partID = source.id`，文本兜底 `attachmentNames().join(", ") || "Prompt"`；assistant → 从最后一个非空 text part 倒找，`partID += ":text:" + i`；`time.created` 不是有限数就放弃
- `latest(turns, kind)`：倒序找最后一个 user，或最后一个 `completed && text.trim()` 的 assistant
- `previewHint(items, turn, next?)`：给无 anchor 的旧存档做兜底匹配（`turn.steps >= 2`、时间落在 `[turn.timestamp, next.timestamp)`、`turn.text` 以 `b.preview` 开头或包含 `" " + fragment`）
- `resolveTurn(server, session, turn, active)`：`turn.role === "user" || turn.steps <= 1` 时直接 `readMessage`；否则 `GET /api/session/<sid>/message?limit=80`（首屏 `&order=desc`，之后 `&cursor=`）向后翻页，`msg.type === "user" || "note"` 清空 candidate，`msg.id === turn.messageId` 时返回 candidate；`seen` 集合防重复 cursor

### 8.2 回跳（navigation.ts）

```ts
export function conversation(ctx: WindowContext): Conversation | undefined {
  const session = ctx.services.Sessions.Routed()
  if (!session) return
  const { id, serverId, title } = session
  return { id, serverId, title, order: () => ctx.services.Timeline.Turns(id).map(t => t.messageId) }
}
```

`Timeline.ScrollToMessage` 的调用：

```ts
if (!Timeline.ScrollToMessage(sid, item.messageID, { highlight: true })) return fail()
```

签名 = `(sessionId, messageId, { highlight: true })` → boolean（测试断言调用参数就是 `{ highlight: true }`），返回 false 即失败。**传精确 step 的 `item.messageID`，不是 `anchorID`**（注释：多步回答要落到具体那一步文本）。

配套：`Timeline.Turns(sid)` → `TurnSummary[]`（`{ id, messageId, role, text, steps, completed, timestamp }`）、`Timeline.ActiveMessage()`、`Timeline.Changed`。

`jump(item)` 是一个带世代号的重试循环：

- 世代与守卫：`nextJump` 世代号 + `visit` 计数 + `active(s)`（`current === visit && Routed().id === s.id && Routed().serverId === s.serverId`），`current()` 还要求 `library.isCurrent(item)`。
- `seek()`：记 `first = Turns(sid)[0]?.messageId`、`startingCount = observedCount = Routed()?.messages ?? 0`，调 `ScrollToMessage`，`setTimeout(check, 450)`。
- `check()` 每 380ms：① `anchor === item.messageID || (item.anchorID && anchor === item.anchorID)` 或 turns 里已含目标 → 成功 `stop()`；② `previewHint` 兜底；③ 判定「向前翻页有进展」= `count > observedCount || (oldest && oldest !== first)`（注释：长 assistant turn 内翻页会替换首个 summary ID，只比 ID 会被骗）；④ 进度 Toast `Toast.Show({ title:"Loading earlier messages…", description: count + " messages loaded", persistent:true, actions:[{ label:"Stop retrying" }] })`，已有则 `loading.Update(options)`；⑤ 超时：总时长 `> 75000` 或停滞 `> 9000` → `fail()`；有进展且 `count >= startingCount && stalled > 650` → 重新 `seek()`。
- `fail()`：`Toast.Show({ title:"Couldn’t reach this message", description, duration:12, actions:[{ label: viewMessageLabel, run: () => read(item,"view",true) }] })`。

`read(item, mode: "view"|"copy", fromToast = false)`：

- `readMessage` 后用 `request = ++nextCopy` + `here()` + `library.isCurrent(item)` 三重校验，过期直接返回。
- 非 ok：`status !== "unknown"` → `library.forget(...)` + `Toast.Info("Original deleted. Bookmark removed.")`；unknown → `Toast.Error`。
- 空文本：copy 模式或无附件时提示（`"This prompt only contains attachments. There’s no text to copy."` / `"The original message has no text to display."`）。
- view 成功：写 `reader = { item, text, attachments }`，**只有 `fromToast` 或非窄屏才 `Layout.OpenPanel("bookmarks", { sessionId: item.sessionID })`**（窄屏 OpenPanel 会顶掉会话，行内动作已在 More 抽屉里就地渲染），然后 `details.Fire()`。
- copy 成功：`ctx.services.System.CopyText(text)` + `Toast.Success`。

`step(direction: -1 | 1)`：用 `conversationOrder(library.forSession(s), s)` 找上/下一条（面板被筛选或关闭也按会话顺序），用 `keyOf` + `savedAt` 双条件定位 `last`。

`sync.ts`：`Server.OnEvent("session.", { server: "*" })` 处理 `session.deleted`（`library.forget`）、`session.renamed`（`library.sessionRenamed`）、`session.revert.committed`（重跑 `check`）；`Sessions.RoutedChanged` 与 `Server.Connected` 触发在线校验（要求 `Server.IsLive()`）。并发用 `pending: Map<key, { repeat }>` 合并重复事件，`status === "unknown" && unavailable` 时中断扫描。

---

## 9. plugin.toml 与构建

### 9.1 plugin.toml（全文 13 行）

```toml
#:schema ../node_modules/@opencode/plugin/gui-experimental/plugin.schema.json
id = "opencode-response-bookmarks"
name = "Bookmarks"
version = "2.0.3"
contract = "1.21"
description = "Bookmark prompts and responses in each session"

[[stores]]
name = "bookmarks"

[[stores]]
name = "view"
scope = "session"
```

- `contract = "1.21"`；`#:schema` 指向 `@opencode/plugin/gui-experimental/plugin.schema.json`。
- 入口不在 toml 里声明：靠 `package.json` 的 `exports["./gui-experimental"] = "./gui/plugin.toml"` + 目录约定（构建产出 `gui/init.js`）。
- 权限版（importer）在**编译期**改写 toml：前置 `capabilities = ["process", "network"]`，追加 `[[stores]] name = "v1MigrationComplete"`。两个包共用同一 plugin ID 和 v2 stores。

### 9.2 package.json

```json
"type": "commonjs",
"exports": { "./gui-experimental": "./gui/plugin.toml" },
"files": ["gui", "README.md", "assets/*.webp"],
"scripts": {
  "build": "node scripts/build.mjs",
  "build:importer": "node scripts/build.mjs --with-importer",
  "build:packages": "npm run check && node scripts/packages.mjs",
  "check": "tsc --noEmit", "test": "vitest run",
  "test:desktop": "node --test test/desktop/compatibility.mjs",
  "prepack": "npm run check && npm run build 1>&2"
},
"devDependencies": { "@opencode/plugin": "2.6.5", "esbuild": "0.28.2", "typescript": "~5.9.3",
  "vitest": "^4.0.0", "@types/node": "^22.19.0", "@aws-crypto/sha256-js": "5.2.0" }
```

### 9.3 实际构建做法（scripts/compile.mjs + build.mjs）

- **主代码不 bundle**：遍历 `src/`，每个 `.ts` 用 `ts.transpileModule` 转 CJS（`module: CommonJS`, `target: ES2022`, `esModuleInterop: false`），`.ts` → `.js`，入口 `init.ts` → `init.js`。宿主不需要解析 npm 依赖。
- `reader.ts` 被 transpile 循环跳过，只在 importer 构建里用 esbuild 打包：`buildSync({ absWorkingDir, preserveSymlinks:true, entryPoints:["src/reader.ts"], outfile:"reader.js", bundle:true, format:"cjs", platform:"browser", target:"es2022" })`，并写 `THIRD-PARTY-NOTICES.txt`。
- `.svg` 复制到 `<out>/icons/`；`import.ts` 只在 importer 构建包含；`init.ts` / `init-importer.ts` 只保留选中的那个。
- `compile.mjs` 开头校验 `plugin.toml` 的 `id`/`version` 与 `package.json` 一致，不一致 throw。
- `build.mjs`：先 `fs.mkdtempSync` 写 staging，再 `publish(staging, gui)` 增量覆盖并删除过期文件（Desktop 可直接 watch `gui/`，必须原地保留目录、全部模块构建完才清旧产物），`finally` 删 staging。
- tsconfig：`extends "@opencode/plugin/gui-experimental/tsconfig.json"`，`strict` / `noUnusedLocals` / `noUnusedParameters` / `noEmit` / `types:["node"]` / `skipLibCheck` / `resolveJsonModule`，include `src/**/*.ts` + `test/**/*.ts`。

### 9.4 reader.ts / import.ts（可选权限版，简要）

- `runReader(ctx, stopped)`：`App.PluginDataDir()` 取目录并做绝对路径 / `..` / `\0` 校验 → `architecture(os, Process)` 探测（Windows 用 `cmd.exe /d /c set PROCESSOR_ARCHITE` 优先 `PROCESSOR_ARCHITEW6432`，其他用 `/usr/bin/uname -m`）→ 按 `read-v1-<os>-<arch>` 在 `native/readers.json` 里查固定 size + sha256 → `App.ReadDataBytesAsync(file)` 读缓存并校验 → 不匹配则 `Dialog.ConfirmAsync` 后 `Http.FetchAsync({ url, method:"GET", responseType:"bytes", timeout:30 })` 下载、校验、`App.WriteDataFileAsync` 保存、再校验 → 非 Windows 先 `/bin/chmod 700` → `Process.RunAsync({ program, args:["--read-v1"], timeout:10 })`。
- 哈希用 `RawSha256` 分 64KB 块计算，块间 `await setTimeout(0)` 让出 UI。
- `registerImport` 注册 `ctx.AddCommand({ id:"import", title:"Import v1 bookmarks", group:"Bookmarks" })`，用 `Dialog.SelectAsync` 选来源、`Dialog.PromptAsync` 贴 JSON 备份、`library.newBookmarks` 去重、`Dialog.ConfirmAsync` 复核、`library.restore` 落地，并写 `Store.Value("v1MigrationComplete", false).Set(true)` 标记。

---

## 10. bookmarks.ts 与 actions.ts 的职责分工 + 面板响应式刷新机制

### 10.1 分工

| | `actions.ts`（宿主集成层） | `bookmarks.ts`（纯数据层） |
|---|---|---|
| 依赖 | `ctx`、`ui`、`Timeline`、`Layout`、`Toast`、`Sessions`、`Dialog`、`App`、`Server` | 只依赖注入的 `Storage` + `Toasts` 两个窄接口 |
| 职责 | 注册 slot / menu / command；缓存 timeline；`toggle()` 书签开关；渲染 footer 书签按钮；度量 Copy 偏移 | `keyOf` / `inSession` / `selectionOf`；索引；CRUD；manual 排序；Undo；`forget` |
| 状态 | `pending: Map<mid, () => boolean>`（防重复点击）、`cached`（timeline + messageId→index）、`changed` signal | `removed`、`saveUndos`、`cached`（索引） |
| 可单测性 | 需要 host mock（`test/host.ts`） | 纯逻辑（`test/bookmarks.test.ts`） |

一句话：**actions.ts 负责「怎么把宿主事件变成一次数据变更」，bookmarks.ts 负责「数据怎么变、怎么存、怎么撤销」**。中间层 `navigation.ts` 负责读原文/回跳/阅读器，`sync.ts` 负责服务端事件对账，`storage.ts` 负责落盘校验。

`actions.ts` 的 `toggle(sid, mid, notify, role)` 细节：`pending.has(mid)` 直接返回（防重入）；已存在则 `library.remove(keyOf(existing))`；`turnAt` 找不到但 `role === "assistant"` 时伪造一个 `TurnSummary`（右键菜单给的是精确 step，不是 turn anchor）；`!turn || !turn.completed` → `Toast.Info("Wait for this message to finish loading.")`；`await resolveTurn(...)` 期间用 `current()` 校验；回来后先查 `before` 快照里是否已有同 `partID`，有就 `remove`（防「读取期间别人保存了」被误撤销），否则 `library.add(item, notify)`。

### 10.2 面板响应式刷新机制

**信号**：`ctx.CreateSignal()` 返回 `{ Connect(handler), Fire(...args), Version() }`（据 `test/host.ts`）。`Fire()` 自增版本号并同步调用所有 handler。

**三处信号**：
- `panel.ts` 的 `changed`：驱动 `view.Memo` 的 revision（多选、取色器、抽屉高度、主题变化）。
- `actions.ts` 的 `changed`：`invalidate()` 里 `cached = undefined; changed.Fire()`；`timeline(sid)` 首行 `changed.Version()` 建立依赖，`Timeline.Changed` / `Sessions.RoutedChanged` / `Server.OnEvent("session.deleted"|"session.revert.committed")` 都调 `invalidate()`。
- `navigation.ts` 的 `details`：`reader: () => { details.Version(); return reader }`——靠读 `Version()` 建立依赖，`closeReader()` / `read()` 成功后 `details.Fire()`。

**view.Memo 的 key / version**：

```ts
const revision = [sid, session.serverId, version, views.Version(),
                  records.Version(), view.dark, height].join("/")
return view.Memo("bookmarks-" + sid, revision, () => { /* 整棵 UI 树 */ })
```

- key = `"bookmarks-" + sid`。
- version 串七段：会话 id、serverId、本地信号版本、`SessionValue` 版本、`Store.Value` 版本、`view.dark`、`height`。任一变化都重建整树。
- **version 命中时宿主不调用 build**，所以 `library.forSession` / 排序 / `panelOrder` 都不会重跑（单测「skips session lookup and sorting on a panel memo hit」断言 `forSession` 只被调用一次，改标题后第二次）。
- 副作用全部塞在 build 里的闭包（`openPicker` / `setView` / `toggle` / `remove` / `options` / `rowMenu` / `renderRow` / `selectionBar`），每次重建都拿到新的 `rows` / `selected` / `colorIndex` 快照。

**Store 用法**：
- `Store.Value(name, fallback)` → `{ Get(), Set(v), Version(), Changed }`。`window.ts` 开一个写句柄（`data`），`panel.ts` 再开一个只读句柄（`records`）用来拿 `Version()` 和订阅 `Changed`——同名的两个句柄指向同一 store。
- `Store.SessionValue(name, fallback)` → `{ Get(sid), Set(sid, v), Version() }`，无 `Changed`，只存视图偏好。
- 写盘只在真正变化时发生（`change()` 里的 `items.some((item, i) => item !== current[i])`），避免无变更触发宿主重渲染。

---

## 11. window.ts 与 init.ts：窗口 half 的入口结构

`init.ts`（全文 3 行）：

```ts
import plugin = require("@opencode/plugin")
import { registerWindow } from "./window"

export = plugin.defineWindow(ctx => { registerWindow(ctx) })
```

CJS `export =` 导出，`plugin.defineWindow(cb)` 是唯一的注册方式。`init-importer.ts` 多一步：

```ts
export = plugin.defineWindow(ctx => {
  const library = registerWindow(ctx)
  registerImport(ctx, library)
})
```

`window.ts` 组装顺序（`registerWindow(ctx): Bookmarks`）：

```ts
import ui = require("@opencode/ui")
export function registerWindow(ctx: WindowContext) {
  const { Store, Toast } = ctx.services
  const data = Store.Value<unknown>("bookmarks", { items: [] })
  const storage = bookmarkStorage(data, unreadable => { Toast.Show({ /* persistent + Copy unreadable data */ }) })
  const library = new Bookmarks(storage, { show(options) {
    const handle = Toast.Show({ ...options, duration: options.duration / 1000 })
    return { dismiss: () => handle.Dismiss() }
  } })
  ctx.Disposing.Connect(() => library.dispose())
  const nav = navigation(ctx, library)
  registerActions(ctx, ui, library, nav)
  registerPanel(ctx, ui, library, nav)
  synchronize(ctx, library)
  return library
}
```

要点：

- `ui` 不是从 `ctx` 拿的，而是 `import ui = require("@opencode/ui")` 后**显式传给** `registerActions` / `registerPanel`（`registerMenus` 也是从 panel 里收到 `ui` 再用）。
- Toast 适配层：`bookmarks.ts` 用毫秒（`undoDuration = 5000`），宿主 `Toast.Show` 用秒，所以 `/1000`；返回 `{ dismiss }` 把 `ToastHandle.Dismiss()` 包成数据层期望的接口。
- `ctx.Disposing` 上挂了 `library.dispose()`（撤销所有 Undo Toast）；`navigation`、`actions`、`sync`、`import` 各自也挂了自己的 `Disposing` 清理。
- 坏数据告警：`Toast.Show({ title, description, persistent: true, actions: [{ label:"Copy unreadable data", run: () => ctx.services.System.CopyText(JSON.stringify(unreadable)) }] })`。
- 依赖方向单向：`window → {storage, bookmarks, navigation, actions, panel, sync}`，`panel/actions/navigation → {bookmarks, messages, order, colors, model}`，`bookmarks → {model, order}`。UI 层从不直接写 store，一律经 `library`。

---

## 12. 踩坑与注意点（源码注释原样摘录）

**宿主 / 版本差异**

- `menus.ts`：「Desktop 2.6 drops MenuEntry.icon when building Menu.OpenAsync. Popovers let the plugin draw the same icons as the rest of the app while the host places and dismisses the menu.」
- `menus.ts`：「The host focuses the outer popover. Move into the list so arrow keys work immediately.」
- `panel.ts`：「Desktop 2.6.3 can send null as the event payload. Read the updated store.」
- `colors.ts`：「Desktop resolves tokens as #RRGGBBAA. Composite translucent highlights over the actual panel or drawer before calculating their text contrast.」
- `colors.ts`：「Clip Desktop's focus ring. A neutral fill shows keyboard focus away from the checkmark.」／「Keep the tooltip on a child so opening the picker doesn't show it.」
- `actions.ts`：「Desktop puts the plugin footer 4pt below the response (timeline/tail.rs). Older responses end at Copy. The latest one keeps 45pt for status and offsets Copy by the final Markdown block's spacing (parts.rs and rhythm.rs).」
- `actions.ts`：「Share the measured Copy layout across Desktop 2.6.x patch releases.」——`supportsInlineFooter = /^2\.6\.\d+(?:[-+].+)?$/.test(App.Version)`，且要求 `ctx.services.I18n.Direction() === "ltr"`。
- `actions.ts`：「Copy starts 2pt left of the footer. The narrow 16pt margin leaves 14pt for the bookmark. The space after Copy belongs to the timing details.」——`pin = { left: narrow ? -16 : -24, top }`，实测按钮宽 20（≥768pt）/ 14（窄屏），与 Copy 同一 y。
- `actions.ts`：`copyOffset(turn, last)` 靠正则猜末行类型（围栏 / 表格 / 分割线 / 图片 / 标题层级）返回不同偏移；`unfinishedFence()` 手工追踪未闭合的 ``` / ~~~。
- `import.ts`：「On 1.21 hosts the rest of the plugin and offline restore still work.」——用 `typeof App.ReadDataBytesAsync === "function" && typeof App.WriteDataFileAsync === "function"` 做特性探测，而不是版本号比较。
- `reader.ts`：「Desktop supports classes but not the package's ES5 prototype assignments.」——必须从 `@aws-crypto/sha256-js/src/RawSha256` 导入类形式。
- `reader.ts`：「Desktop exposes the OS but no CPU field. Ask only after the user chooses this computer. Never probe architectures by downloading/running a binary.」

**布局 / 尺寸**

- `panel.ts`：「The drawer reports its content height, initially 600 even in a short window. Read the available space without adding a visible bottom strip.」
- `panel.ts`：「Desktop caps the sheet at 75% and reserves 40 pt for its handle and padding.」
- `panel.ts`：「On narrow screens OpenPanel replaces the session. A row action already has the More drawer open and can render the reader in place.」
- `panel.ts`：「Give each tile a distinct drop target, including the gap below it.」
- `compatibility.mjs`：「Desktop can derive different backgrounds from the same neutral seed across patches.」

**时间线 / 消息**

- `model.ts`：「The host aggregates multiple assistant messages under the first step of a turn.」
- `messages.ts`：「Attachments provide labels, never a substitute for the original prompt text.」
- `messages.ts`：「Migrated saves can lack a turn anchor. A preview is only a display hint. In particular, a staged revert can hide the actual owner of identical text.」
- `messages.ts`：「An ambiguous message error (e.g. an untyped 404) needn't stop the entire session scan. Back off when the server itself is unavailable.」
- `messages.ts`：「Scan backward through bounded pages only for multi-step replies. Reset at each newer user prompt. Never save a later turn just because the requested anchor is off screen.」
- `navigation.ts`：「Ask for the exact saved step so a multi-step answer lands on its text.」
- `navigation.ts`：「Prepending a page inside a long assistant turn replaces the first summary ID. Compare loaded message counts as well, since the old ID can disappear entirely.」
- `actions.ts`：「An assistant context menu can provide an exact step rather than the turn anchor.」
- `actions.ts`：「Older saves can lack an anchor. Verify the actual final part before toggling it, and never undo a save made while the read was in flight.」
- `sync.ts`：「Never infer deletion from a missing timeline row. Only use the originating server and a typed, ID-matched response, including after committed reverts.」

**存储 / 一致性**

- `window.ts`：「SessionValue evicts after 50 sessions. Keep durable records in the global store.」
- `bookmarks.ts`：「Tabs can be closed and sessions can move. Only the server and session ID identify the conversation throughout its lifetime.」
- `bookmarks.ts`：「Saving a message again gives it the same key but a new save time.」
- `bookmarks.ts`：「The store returns an immutable snapshot until its version changes, including writes made by another window. Always read it to track the host dependency.」
- `bookmarks.ts`：「Keep the first (newest) saved part when a message has multiple text parts.」
- `bookmarks.ts`：「Another window may have saved the same part while its text was loading.」
- `bookmarks.ts`：「Include pending removals so adding a bookmark can't claim an Undo slot.」
- `bookmarks.ts`：「A replacement with the same key belongs to a different save.」
- `bookmarks.ts`：「Keep bookmarks added or saved again while the confirmation was open.」
- `bookmarks.ts`：「Only explicit removals offer a restore, once for the whole batch.」
- `bookmarks.ts`：「Include pending removals in a revert check so Undo cannot revive a deleted message.」
- `storage.ts`：「Keep backup imports strict. For an existing store, isolate unreadable records so all other sessions stay usable. Reading never rewrites the store.」
- `storage.ts`：「Keep an unrecognized root intact even if a new bookmark is saved later.」
- `import.ts`：「Reject the entire import if any entry is invalid. The active v2 store has a separate recovery path for unreadable records.」
- `import.ts`：「Direct remote connections also report the session's serverId as "local". A v1 sidecar backup belongs to the local Desktop store.」
- `import.ts`：「Import only the reviewed additions. Recheck for concurrent saves.」

**排序**

- `bookmarks.ts`：「Merging two saved lists can give different bookmarks the same slot. Renumber only this session, in its existing order, before moving rows.」
- `bookmarks.ts`：「Move to the target's slot. Only permute the slots of visible peers. Hidden, pinned (or unpinned) and temporarily removed entries retain their positions.」
- `bookmarks.ts`：「A center drop or menu move takes the target's slot. For an edge drop, account for the source row being removed before insertion.」
- `order.ts`：「Only consult the loaded timeline when different messages share a timestamp.」
- `order.ts`：「A new collection created while Manual is already selected starts in insertion order.」

**构建 / 权限**

- `compile.mjs`：「Both packages use the same plugin ID and v2 stores. Only the optional entry point registers the import command and needs privileged services.」
- `compile.mjs`：「The host can't resolve npm imports. Ship the verifier and the pinned asset metadata with the plugin, independently of the optional binaries.」
- `build.mjs`：「Desktop can watch gui/ directly. Keep the directory in place and only retire obsolete output after all modules have built.」
- `reader.ts`：「Only a pinned name under the host's private data directory can be run. Never take a URL, executable path or digest from a project or a server.」
- `reader.ts`：「Yield between blocks so the plugin doesn't block the Desktop UI.」
- `reader.ts`：「Fixed command with AutoRun disabled. Prefer the native architecture reported for a process running under Windows emulation.」
- `compatibility.mjs`：「Compile into a disposable directory. Never rebuild a plugin watched by a live window.」

**图标命名不一致（观察，非注释）**：`panel.ts` / `actions.ts` 的菜单项一律用带前缀的 `"opencode-response-bookmarks:bookmark"`；但 `actions.ts` 的 `responseButton` 里 footer 按钮用的是**裸名** `ui.icon("bookmark-filled")` / `ui.icon("bookmark")`。照抄时统一用带前缀的写法更稳。

---

## 13. 可直接借鉴的做法

1. **菜单别指望 `Menu.OpenAsync` 的图标**（Desktop 2.6 会丢）。照 `menus.ts`：`ctx.AddPopover({ id, render })` + `Popover.Open({ id, anchorKey, triggerKey, align:"end", data:{ serial } })`，图标/勾/危险色自绘；根 `ui.frame({ role:"list", focusGroup:true, shadow:"floating", fill:"surface-1" })`，每项 `ui.row({ role:"button", h:28, px:12, focusable, disabled, opacity, hoverGroup, onHover, press, hoverTransition:"instant", onPress })`；`data.serial` 做世代校验，`valid()` 在 open 和每次 `onPress` 前各查一遍，弹出后 `Layout.Focus("…-" + 首项 id)`。

2. **整树 `view.Memo(key, revision, build)`，revision 拼全部依赖**：`[sid, serverId, signal.Version(), sessionStore.Version(), globalStore.Version(), view.dark, height].join("/")`。本地 UI 状态（多选、取色器、抽屉高度、主题）用 `ctx.CreateSignal()` + `Fire()` 混进同一个 revision，别为它们另开 Store。记住 version 命中时 build 不执行，重活留在 build 内。

3. **列表用 `ui.virtualList`**，key 带筛选维度（`"…-list-" + sid + filter`），props 给 `count / version / estimatedRowHeight / rowKey / scrollToIndex / renderRow`；行高从常量算（`actionHeight = 24`、`rowPadding` 紧凑 3 / 常规 6），`estimatedRowHeight = (compact ? 24 : 56) + 2*rowPadding`。

4. **拖拽用原生 `ui.dragItem` + `ui.dropZone`，不自己算坐标**：`dragItem({ group, data: key, cursor:"grab" })`，`dropZone({ group, pb: rowGap, onDrop: e => move(e.data, id, e.placement) })`。**pinned / 未 pinned 用不同 `group`** 天然隔离；`dropZone` 的 `pb` 兼做行间隔（`virtualList.gap = 0`）；顺序写回条目字段 `manualPosition`，`before`/`after` 投放记得修正 `from < to` / `from > to` 的索引偏移；只在可见同组内**置换槽位**（`savePositions(new Map(ids.map((id,i) => [id, peers[i].manualPosition!])))`）。

5. **颜色不要直接拿语义 token 当文字色**。八色硬编码 `[暗, 亮]` hex 对；底色用 `Theme.Resolve("bg-base" | "bg-weak")`，hover/selected 用 `Theme.Resolve("surface-hover" | "surface-selected")`——注意返回 `#RRGGBBAA`，`hex.length === 9` 时算 alpha 并 `mix` 到真实底色上；再按 4.5 对比度逐色二分校正成可读文字色。结果缓存成 `{ normal, hover, selected }` 三套，行文字 `color: ui.hex(surface[c])` + `hoverGroupColor: ui.hex(inks.hover[c])`，父级记得 `hoverGroup: true`；`Theme.Changed` 时清缓存并 `Fire()`。

6. **多选用 `Map<keyOf, savedAt>` 而不是 `Set<key>`**。同 part 重新保存会换 `savedAt`，靠它才能发现「别的窗口替换了同一条」，`Store.Changed` 时逐条核对并 `delete` 过期项，别整批丢弃；批量删除在 `Dialog.ConfirmAsync` 回来后重查 `here()` 与 `savedAt`。

7. **`Store.SessionValue` 只放视图偏好，耐久数据放 `Store.Value`**（SessionValue 50 会话淘汰），`plugin.toml` 对应声明 `[[stores]] scope = "session"`。写盘包装层照 `storage.ts`：`snapshot` 校验 + `rejected` / `extra` 隔离坏数据 + 读操作永不重写 + `Version()` 做缓存 key；坏数据弹 persistent Toast 带「Copy unreadable data」。可以像 panel 一样**再开一个同名只读句柄**专门拿 `Version()` 和订阅 `Changed`。

8. **回跳用 `Timeline.ScrollToMessage(sid, item.messageID, { highlight: true })`**，传精确 step 而非聚合 `anchorID`，返回 false 走失败 Toast（附「View full message」动作）。配套 `Timeline.Turns(sid)` / `ActiveMessage()` / `Changed`；用「`Routed()?.messages` 计数变化 或 `Turns[0].messageId` 变化」判断向前翻页是否有进展（只比首 ID 会被长 turn 内的翻页骗过）；`readMessage` 必须打到条目自己的 `item.server`，删除只认带 `_tag` 且 ID 匹配的类型化 404。

9. **窄屏别在行操作里 `Layout.OpenPanel`**（会顶掉会话）。窄屏用 `mobile: { kind:"drawer", title, icon, order }`，高度借一个返回 `null` 的 `ctx.AddSlot({ at:"window.bottom", id, render(_, { height }) })` 探测，按 `Math.max(100, Math.min(460, Math.floor(height * 0.75) - 40))` 夹紧；抽屉内按钮行加 `wrap: true`（280pt 实测会换行）。

10. **构建照抄 `compile.mjs`**：主代码 `ts.transpileModule` 逐文件转 CJS（不 bundle，宿主不解析 npm），只有需要第三方依赖的模块才 `esbuild.buildSync({ bundle:true, format:"cjs", platform:"browser", target:"es2022" })`；svg 复制到 `<out>/icons/`，图标引用写 `<pluginId>:<svgName>`；产物先写 `mkdtemp` staging 再增量 publish 到 `gui/`（Desktop 会 watch `gui/`，不能先删后建）；`plugin.toml` 的 `id`/`version` 与 `package.json` 不一致就在构建期 throw；需要额外权限时用**独立入口 + 编译期改写 toml**（前置 `capabilities`、追加 store），不要运行时开关。

11. **把宿主集成和数据层彻底分开**：`bookmarks.ts` 只依赖注入的 `Storage` / `Toasts` 两个窄接口（毫秒 vs 秒的 Toast 适配在 `window.ts` 里做），`actions.ts` / `panel.ts` / `navigation.ts` / `sync.ts` 各自只拿 `ctx` + `ui` + `library`。这样数据层可纯单测，UI 层可整块 mock（`test/panel.test.ts` 就是把 14 个 `ui.*` 工厂换成 `record` 收集器再断言 props）。
