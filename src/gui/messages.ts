// UI copy for the window half. English is the baseline; Chinese is used when OpenCode runs in a
// Chinese interface language. Keys are flat and shared by both catalogs.

export const en = {
  "plugin.name": "Reply Favorites",
  "command.open": "Open Reply Favorites",

  "filter.all": "All",
  "filter.pinned": "Pinned",
  "filter.label": "{{name}}{{selected}}, {{count}}",
  "filter.help": "{{name}} {{count}}",
  "selected": ", selected",

  "color.red": "Red",
  "color.orange": "Orange",
  "color.yellow": "Yellow",
  "color.green": "Green",
  "color.cyan": "Cyan",
  "color.blue": "Blue",
  "color.purple": "Purple",
  "color.pink": "Pink",

  "swatches.group": "Color",
  "swatches.clear": "Clear color",

  "sort.newest": "Newest saved",
  "sort.conversation": "Conversation order",
  "sort.manual": "Manual",

  "options.open": "Favorite options",
  "options.title": "Favorite options",
  "options.sort": "Sort",
  "options.compact": "Compact view",
  "options.select": "Select multiple",

  "select.all": "Select all",
  "select.none": "Deselect all",
  "select.count": "{{count}} selected",
  "select.color": "Color selected",
  "select.remove": "Remove selected",
  "select.done": "Done",
  "select.removeTitle": "Remove selected favorites",
  "select.removeBody": "Remove the {{count}} selected favorites?",
  "select.removeConfirm": "Remove",
  "toast.batchFailed": "Could not update the selected favorites",

  "toast.orderPartial": "The favorite order may be only partially saved",
  "toast.orderFailed": "Could not save the favorite order",

  "toast.readFailed": "Could not read the favorite",
  "toast.updateFailed": "Could not update the favorite",
  "toast.dialogFailed": "The favorite dialog failed",
  "toast.copyFailed": "Could not copy the favorite",
  "toast.jumpFailed": "Could not locate the original message; the saved copy is still available",

  "menu.title": "Favorite actions",
  "menu.view": "View full text",
  "menu.copy": "Copy",
  "menu.pin": "Pin",
  "menu.unpin": "Unpin",
  "menu.rename": "Rename",
  "menu.color": "Color",
  "menu.remove": "Remove",

  "dialog.renameTitle": "Rename",
  "dialog.renameSave": "Save",
  "dialog.removeTitle": "Remove favorite",
  "dialog.removeBody": "Remove \"{{title}}\"?",
  "dialog.removeConfirm": "Remove",

  "empty.filtered": "No favorites match this filter",
  "empty.none": "No favorite replies yet",
  "empty.loading": "Loading…",
  "button.retry": "Load failed, retry",

  "reader.back": "Back",
  "reader.copy": "Copy",
  "reader.jump": "Jump to original message",

  "row.select": "Select {{title}}",
  "row.view": "View full text",
  "row.more": "More actions",

  "action.save": "Save to favorites",
  "action.saved": "Saved",
  "action.remove": "Remove favorite",
  "toast.addFailed": "Could not save the favorite",
  "toast.removeFailed": "Could not remove the favorite",

  "client.rpcFailed": "Favorites RPC {{method}} failed ({{status}})",

  "time.justNow": "just now",
  "time.minutesAgo": "{{count}} min ago",
  "time.hoursAgo": "{{count}} h ago",
  "time.daysAgo": "{{count}} d ago",
} as const

export type MessageKey = keyof typeof en

export const zh: Record<MessageKey, string> = {
  "plugin.name": "收藏夹",
  "command.open": "打开收藏夹",

  "filter.all": "全部",
  "filter.pinned": "置顶",
  "filter.label": "{{name}}{{selected}}，{{count}} 条",
  "filter.help": "{{name}} {{count}}",
  "selected": "，已选中",

  "color.red": "红色",
  "color.orange": "橙色",
  "color.yellow": "黄色",
  "color.green": "绿色",
  "color.cyan": "青色",
  "color.blue": "蓝色",
  "color.purple": "紫色",
  "color.pink": "粉色",

  "swatches.group": "颜色",
  "swatches.clear": "清除颜色",

  "sort.newest": "最新收藏",
  "sort.conversation": "对话顺序",
  "sort.manual": "手动",

  "options.open": "收藏夹选项",
  "options.title": "收藏夹选项",
  "options.sort": "排序",
  "options.compact": "紧凑视图",
  "options.select": "多选",

  "select.all": "全选",
  "select.none": "取消全选",
  "select.count": "已选 {{count}}",
  "select.color": "批量着色",
  "select.remove": "批量移除",
  "select.done": "完成",
  "select.removeTitle": "批量移除",
  "select.removeBody": "确认移除选中的 {{count}} 条收藏？",
  "select.removeConfirm": "移除",
  "toast.batchFailed": "批量修改收藏失败",

  "toast.orderPartial": "收藏排序可能只保存了一部分",
  "toast.orderFailed": "收藏排序保存失败",

  "toast.readFailed": "无法读取收藏内容",
  "toast.updateFailed": "修改收藏失败",
  "toast.dialogFailed": "收藏对话框出错",
  "toast.copyFailed": "复制收藏失败",
  "toast.jumpFailed": "无法定位到原消息，收藏内容仍可查看",

  "menu.title": "收藏操作",
  "menu.view": "查看全文",
  "menu.copy": "复制",
  "menu.pin": "置顶",
  "menu.unpin": "取消置顶",
  "menu.rename": "改名",
  "menu.color": "颜色",
  "menu.remove": "移除",

  "dialog.renameTitle": "改名",
  "dialog.renameSave": "保存",
  "dialog.removeTitle": "移除收藏",
  "dialog.removeBody": "确定移除“{{title}}”吗？",
  "dialog.removeConfirm": "移除",

  "empty.filtered": "没有符合筛选条件的收藏",
  "empty.none": "还没有收藏的回复",
  "empty.loading": "加载中…",
  "button.retry": "加载失败，重试",

  "reader.back": "返回",
  "reader.copy": "复制",
  "reader.jump": "回跳原消息",

  "row.select": "选择{{title}}",
  "row.view": "查看全文",
  "row.more": "更多操作",

  "action.save": "收藏到收藏夹",
  "action.saved": "已收藏",
  "action.remove": "移除收藏",
  "toast.addFailed": "收藏失败",
  "toast.removeFailed": "移除收藏失败",

  "client.rpcFailed": "收藏夹 RPC {{method}} 失败 ({{status}})",

  "time.justNow": "刚刚",
  "time.minutesAgo": "{{count}} 分钟前",
  "time.hoursAgo": "{{count}} 小时前",
  "time.daysAgo": "{{count}} 天前",
}

export type Language = "en" | "zh"

let language: Language = "en"

/** Answer in Chinese for any Chinese interface language tag (`zh`, `zh-CN`, `zh-Hant`, `zht`); English otherwise. */
export function setLanguage(locale: string | null | undefined) {
  language = typeof locale === "string" && /^zh/i.test(locale) ? "zh" : "en"
}

export function languageInUse(): Language {
  return language
}

export function t(key: MessageKey, args?: Record<string, string | number>): string {
  const template = language === "zh" ? zh[key] : en[key]
  if (!args) return template
  return template.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(args[name] ?? ""))
}
