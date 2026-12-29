import type { Client } from "./client"
import { bookmarkColors, composite, inkFor, type Surface } from "./colors"
import { registerMenus } from "./menus"
import { renderReader, type Reader } from "./reader"
import { optionsKey, renderRow } from "./row"
import { swatches } from "./swatches"
import type { EntrySummary, Groups } from "./types"
import { defaultView, readView } from "./view"

const icon = "reply-favorites:bookmark"

function byProject(entries: EntrySummary[]) {
  const projects = new Map<string, Map<string, EntrySummary[]>>()
  for (const item of entries) {
    const sessions = projects.get(item.projectID) ?? new Map<string, EntrySummary[]>()
    projects.set(item.projectID, sessions)
    const rows = sessions.get(item.sessionID) ?? []
    sessions.set(item.sessionID, rows)
    rows.push(item)
  }
  return projects
}

function sourceAlive(groups: Groups, item: EntrySummary) {
  const project = groups.projects[item.projectID]
  return project?.alive !== false && project?.sessions[item.sessionID]?.alive !== false
}

export function registerPanel(ctx: WindowContext, ui: UiLibrary, client: Client) {
  const { Server, Store, Theme, Dialog, Layout } = ctx.services
  const menus = registerMenus(ctx, ui)
  const preferences = Store.Value("view", defaultView)
  const changed = ctx.CreateSignal()
  const collapsed = new Set<string>()
  let data: Awaited<ReturnType<Client["list"]>> = { groups: { projects: {} }, entries: [] }
  const isAlive = (item: EntrySummary) => sourceAlive(data.groups, item)
  let loaded = false
  let reader: Reader | undefined
  let request = 0
  let opening = 0
  let dirty = true
  let failed = false
  let picker: string | undefined

  function invalidate() {
    dirty = true
    changed.Fire()
  }
  Server.OnEvent("rpc.reply-favorites.").Connect(invalidate)
  Theme?.Changed?.Connect(() => changed.Fire())

  async function refresh() {
    dirty = false
    const id = ++request
    try {
      const result = await client.list()
      if (id !== request) return
      data = result
      if (picker && !data.entries.some(item => item.id === picker)) picker = undefined
      loaded = true
      failed = false
    } catch {
      if (id !== request) return
      failed = true
    }
    changed.Fire()
  }

  async function open(item: EntrySummary) {
    const id = ++opening
    try {
      const { entry } = await client.get({ entryID: item.id })
      if (id !== opening) return
      picker = undefined
      reader = { item, text: entry.text }
      changed.Fire()
    } catch {
      if (id === opening) ctx.services.Toast.Show({ title: "无法读取收藏内容" })
    }
  }

  async function write(operation: () => Promise<unknown>) {
    try {
      await operation()
      invalidate()
    } catch {
      ctx.services.Toast.Show({ title: "修改收藏失败" })
    }
  }

  async function dialog<T>(show: () => Promise<T>) {
    try {
      return await show()
    } catch {
      ctx.services.Toast.Show({ title: "收藏对话框出错" })
      return null
    }
  }

  function showMenu(item: EntrySummary) {
    const entryID = item.id
    const key = optionsKey(item)
    menus.open(key, {
      title: "收藏操作", width: 204, sections: [
        { items: [
          { id: "view", title: "查看全文", icon: "eye", run: () => open(item) },
          { id: "copy", title: "复制", icon: "copy", async run() {
            try {
              const { entry } = await client.get({ entryID })
              ctx.services.System.CopyText(entry.text)
            } catch {
              ctx.services.Toast.Show({ title: "复制收藏失败" })
            }
          } },
          { id: "pin", title: item.pinned ? "取消置顶" : "置顶", icon: "reply-favorites:pushpin",
            run: () => write(() => client.update({ entryID, pinned: !item.pinned })) },
          { id: "rename", title: "改名", icon: "pencil-line", async run() {
            const title = await dialog(() => Dialog.PromptAsync({
              title: "改名", initial: item.title ?? "", placeholder: item.preview, confirmLabel: "保存",
            }))
            if (title !== null) await write(() => client.update({ entryID, title: title.trim() || null }))
          } },
          { id: "color", title: "颜色", icon: "outline-text", run() {
            picker = picker === entryID ? undefined : entryID
            changed.Fire()
            Layout.Focus(picker ? `${key}-${item.color ?? bookmarkColors[0]}` : key)
          } },
        ] },
        { items: [
          { id: "remove", title: "移除", icon: "trash", danger: true, async run() {
            const confirmed = await dialog(() => Dialog.ConfirmAsync({
              title: "移除收藏", body: `确定移除“${item.title || item.preview}”吗？`, confirmLabel: "移除", destructive: true,
            }))
            if (confirmed) await write(() => client.remove({ entryID }))
          } },
        ] },
      ],
    }, () => !reader && data.entries.includes(item))
  }

  function row(item: EntrySummary, compact: boolean, normal: Surface, hover: Surface) {
    const pickerOpen = picker === item.id
    const hoverInk = item.color ? ui.hex(inkFor(item.color, hover)) : undefined
    const content = renderRow(ui, item, {
      compact, selected: false, canDrag: false, alive: isAlive(item), pickerOpen,
      titleColor: item.color && !pickerOpen ? ui.hex(inkFor(item.color, normal)) : hoverInk,
      hoverTitleColor: pickerOpen ? undefined : hoverInk,
      onOpen: () => open(item), onMenu: () => showMenu(item),
    })
    if (!pickerOpen) return content
    const key = optionsKey(item)
    function cancel() {
      picker = undefined
      changed.Fire()
      Layout.Focus(key)
    }
    return ui.col({ w: "full", radius: 8, fill: "surface-hover" }, [
      content, swatches(ui, [item], key, item.color, color => {
        cancel()
        return write(() => client.update({ entryID: item.id, color }))
      }, hover, cancel),
    ])
  }

  function group(key: string, title: string, children: () => UiNode[]) {
    const expanded = !collapsed.has(key)
    return ui.collapsible({
      key, title, open: expanded, w: "full",
      onToggle: event => {
        if (event.open) collapsed.delete(key)
        else collapsed.add(key)
        changed.Fire()
      },
    }, expanded ? children() : [])
  }

  function list(version: string, mobile: boolean) {
    const { compact } = readView(preferences.Get())
    const { groups, entries } = data
    const theme = { dark: Theme.IsDark(), surface: Theme.Resolve(mobile ? "bg-weak" : "bg-base") }
    const hover = { dark: theme.dark, surface: composite(theme.surface, Theme.Resolve("surface-hover")) }
    return ui.col({ grow: 1, minH: 0, scrollY: true, gap: 4, pad: 8 }, [
      ...Array.from(byProject(entries), ([pid, sessions]) => {
        const project = groups.projects[pid]
        return group(`project-${pid}`, project?.name || project?.path || pid, () =>
          Array.from(sessions, ([sid, rows]) => {
            const key = `session-${pid}-${sid}`
            rows.sort((a, b) => Number(b.pinned) - Number(a.pinned))
            const index = picker ? rows.findIndex(item => item.id === picker) : -1
            return group(key, project?.sessions[sid]?.title || sid, () => [
              ui.virtualList({
                key: key + "-list", w: "full", scrollY: false, gap: 3, count: rows.length, version,
                estimatedRowHeight: compact ? 30 : 68, rowKey: i => rows[i].id,
                scrollToIndex: index >= 0 ? index : undefined,
                renderRow: i => row(rows[i], compact, theme, hover),
              }),
            ])
          }))
      }),
    ])
  }

  ctx.AddPanel({
    id: "favorites", title: "收藏夹", icon, width: 424,
    mobile: { kind: "drawer", title: "收藏夹", icon, order: 30 },
    render(view, props) {
      const mobile = props?.placement === "mobile"
      const version = `${changed.Version()}/${preferences.Version()}/${mobile}`
      return view.Memo("favorites", version, () => {
        if (dirty) void refresh()
        if (reader) return renderReader(ctx, ui, reader, isAlive, () => {
          reader = undefined
          changed.Fire()
        })
        return ui.col({ w: "full", h: "full", minH: 0 }, [
          ui.row({ px: 12, py: 10 }, [
            ui.text("收藏夹", { role: "heading", weight: "semibold" }),
          ]),
          ui.box({ w: "full", h: 1, fill: "border-weak" }),
          failed && ui.button({ text: "加载失败，重试", onPress: refresh }),
          data.entries.length ? list(version, mobile) : !failed && ui.col({ grow: 1, center: true, gap: 8, pad: 16 }, [
            ui.icon(icon, { size: 20, color: "icon-weak" }),
            ui.text(loaded ? "还没有收藏的回复" : "加载中…", { color: "text-weak" }),
          ]),
        ])
      })
    },
  })
}
