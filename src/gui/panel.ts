import type { Client } from "./client"
import { bookmarkColors, composite, inkFor, palette, type Surface } from "./colors"
import { registerMenus } from "./menus"
import { filterEntries, moveWithin, sortEntries } from "./order"
import { renderReader, type Reader } from "./reader"
import { dragGroup, optionsKey, renderRow } from "./row"
import { names, swatches } from "./swatches"
import type { EntryColor, EntrySummary, Groups } from "./types"
import { defaultView, readView, type View } from "./view"

const icon = "reply-favorites:bookmark"
const filters = ["all", "pinned", ...bookmarkColors] as const
const sorts = [["newest", "最新收藏"], ["conversation", "对话顺序"], ["manual", "手动"]] as const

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
  let selection: Map<string, number> | undefined
  let bulkPicker = false
  let moving = false
  let batching = false

  function select(next?: Map<string, number>) {
    opening++
    selection = next
    picker = undefined
    bulkPicker = false
    changed.Fire()
  }

  function setView(edit: Partial<View>) {
    preferences.Set({ ...readView(preferences.Get()), ...edit })
    select()
  }

  function toolbar(view: View, count: number) {
    const key = "favorites-options"
    return ui.row({ px: 10, py: 6, gap: 3, align: "center", wrap: true }, [
      ...filters.map(filter => {
        const label = filter === "all" ? "全部" : filter === "pinned" ? "置顶" : names[filter] + "色"
        const pressed = filter === view.filter
        return ui.button({
          key: "filter-" + filter, text: `${label}  ${filterEntries(data.entries, filter).length}`,
          size: "small", pressed, variant: pressed ? "neutral" : "ghost-muted", onPress: () => setView({ filter }),
        })
      }),
      ui.box({ grow: 1 }),
      ui.iconButton({
        key, label: "收藏夹选项", icon: "reply-favorites:options", size: "small", variant: "ghost-muted",
        onPress: () => menus.open(key, { title: "收藏夹选项", width: 220, sections: [
          { title: "排序", items: sorts.map(([sort, title]) => ({
            id: sort, title, checked: view.sort === sort, icon: view.sort === sort ? "check" : "bullet-list",
            run: () => setView({ sort }),
          })) },
          { items: [
            { id: "compact", title: "紧凑视图", icon: "bullet-list", checked: view.compact,
              run: () => setView({ compact: !view.compact }) },
            { id: "select", title: "多选", icon: "checklist", enabled: count > 0 && !selection,
              run: () => select(new Map()) },
          ] },
        ] }, () => !reader),
      }),
    ])
  }

  function toggle(item: EntrySummary) {
    if (!selection || !data.entries.includes(item)) return
    const next = new Map(selection)
    if (next.get(item.id) === item.createdAt) next.delete(item.id)
    else next.set(item.id, item.createdAt)
    select(next)
  }

  function selectionBar(rows: EntrySummary[], theme: Surface) {
    const current = selection!
    const selected = rows.filter(item => current.get(item.id) === item.createdAt)
    const full = selected.length === rows.length
    const disabled = !selected.length || batching
    const key = "favorites-colors"
    const common = selected.every(item => item.color === selected[0].color) ? selected[0]?.color ?? null : null
    function showColors(show: boolean) {
      bulkPicker = show
      changed.Fire()
      Layout.Focus(show ? `${key}-${common ?? bookmarkColors[0]}` : key)
    }
    async function batch(edit: { remove: true } | { color: EntryColor | null }) {
      if (disabled || batching || selection !== current) return
      batching = true
      bulkPicker = false
      changed.Fire()
      try {
        if ("remove" in edit && !await dialog(() => Dialog.ConfirmAsync({
          title: "批量移除", body: `确认移除选中的 ${selected.length} 条收藏？`, confirmLabel: "移除", destructive: true,
        }))) return
        if (selection !== current) return
        const fresh = new Map((await client.list()).entries.map(item => [item.id, item.createdAt]))
        if (selection !== current) return
        const entryIDs = selected.filter(item => fresh.get(item.id) === item.createdAt).map(item => item.id)
        if (entryIDs.length) await client.batch({ entryIDs, ...edit })
        if (selection === current) select()
        invalidate()
      } catch {
        ctx.services.Toast.Show({ title: "批量修改收藏失败" })
      } finally {
        batching = false
        changed.Fire()
      }
    }
    return ui.col({ w: "full" }, [
      ui.row({ align: "center", gap: 3, px: 6, py: 4, wrap: true }, [
        ui.button({ text: full ? "取消全选" : "全选", size: "small", variant: "ghost",
          onPress: () => select(full ? new Map() : new Map(rows.map(item => [item.id, item.createdAt]))) }),
        ui.text(`已选 ${selected.length}`, { size: 12, color: "text-weak", grow: 1 }),
        ui.button({ key, text: "批量着色", size: "small", disabled, onPress: () => showColors(!bulkPicker) }),
        ui.button({ text: "批量移除", size: "small", variant: "danger", disabled, onPress: () => batch({ remove: true }) }),
        ui.button({ text: "完成", size: "small", variant: "ghost", onPress: () => select() }),
      ]),
      bulkPicker && !disabled && swatches(ui, selected, key, common, color => batch({ color }), theme, () => showColors(false)),
    ])
  }

  async function drop(rows: EntrySummary[], target: EntrySummary, from: string, placement?: DropPlacement) {
    const view = readView(preferences.Get())
    if (moving || selection || view.sort !== "manual" || !data.entries.includes(target)) return
    const moved = moveWithin(rows, from, target.id, placement)
    if (moved === rows) return
    // New entries all start at order 0. Resolve ties across the group, keeping hidden rows in their slots.
    const peers = sortEntries(data.entries.filter(item =>
      item.projectID === target.projectID && item.sessionID === target.sessionID && item.pinned === target.pinned), "manual")
    const replacements = new Map(rows.map((item, i) => [item.id, moved[i]]))
    const tied = new Set(peers.map(item => item.order)).size !== peers.length
    let written = 0
    moving = true
    try {
      for (const [index, slot] of peers.entries()) {
        const item = replacements.get(slot.id) ?? slot
        const order = tied ? index : slot.order
        if (item.order === order) continue
        await client.update({ entryID: item.id, order })
        written++
      }
    } catch {
      ctx.services.Toast.Show({ title: written ? "收藏排序可能只保存了一部分" : "收藏排序保存失败" })
      if (!written) return
    } finally {
      moving = false
    }
    invalidate()
  }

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
      if (selection) {
        const visible = filterEntries(data.entries, readView(preferences.Get()).filter)
        if (!visible.length) selection = undefined
        if (!visible.some(item => selection?.get(item.id) === item.createdAt)) bulkPicker = false
      }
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
    }, () => !reader && !selection && data.entries.includes(item))
  }

  function row(item: EntrySummary, compact: boolean, normal: Surface, hover: Surface, canDrag: boolean) {
    const selected = selection?.get(item.id) === item.createdAt
    if (selected) normal = { ...normal, surface: composite(normal.surface, Theme.Resolve("surface-selected")) }
    const pickerOpen = picker === item.id
    const hoverInk = item.color ? ui.hex(inkFor(item.color, hover)) : undefined
    const content = renderRow(ui, item, {
      compact, selected, canDrag, alive: isAlive(item), pickerOpen,
      onToggle: selection ? () => toggle(item) : undefined,
      titleColor: item.color && !pickerOpen ? ui.hex(inkFor(item.color, normal)) : hoverInk,
      hoverTitleColor: pickerOpen ? undefined : hoverInk,
      dotColor: item.color ? ui.hex(palette[item.color][normal.dark ? 0 : 1]) : undefined,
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
    const view = readView(preferences.Get())
    const { compact, sort, filter } = view
    const canDrag = sort === "manual" && !selection
    const { groups, entries } = data
    const visible = filterEntries(entries, filter)
    const theme = { dark: Theme.IsDark(), surface: Theme.Resolve(mobile ? "bg-weak" : "bg-base") }
    const hover = { dark: theme.dark, surface: composite(theme.surface, Theme.Resolve("surface-hover")) }
    const projects = Array.from(byProject(visible),
      ([pid, sessions]) => {
        const project = groups.projects[pid]
        return group(`project-${pid}`, project?.name || project?.path || pid, () =>
          Array.from(sessions, ([sid, items]) => {
            const key = `session-${pid}-${sid}`
            const rows = sortEntries(items, sort)
            const index = picker ? rows.findIndex(item => item.id === picker) : -1
            return group(key, project?.sessions[sid]?.title || sid, () => [
              ui.virtualList({
                key: `${key}-list-${filter}`, w: "full", scrollY: false, gap: canDrag ? 0 : 3, count: rows.length, version,
                estimatedRowHeight: compact ? 30 : 68, rowKey: i => rows[i].id,
                scrollToIndex: index >= 0 ? index : undefined,
                renderRow: i => {
                  const item = rows[i]
                  const tile = row(item, compact, theme, hover, canDrag)
                  if (!canDrag) return tile
                  return ui.dropZone({
                    key: `favorite-${item.id}-drop`, group: dragGroup(item), w: "full", pb: 3,
                    onDrop: e => {
                      if (e.data && readView(preferences.Get()).filter === filter) return drop(rows, item, e.data, e.placement)
                    },
                  }, [tile])
                },
              }),
            ])
          }))
      })
    return ui.col({ grow: 1, minH: 0 }, [
      toolbar(view, visible.length),
      !!selection && selectionBar(visible, theme),
      visible.length ? ui.col({ grow: 1, minH: 0, scrollY: true, gap: 4, pad: 8 }, projects)
        : ui.text("没有符合筛选条件的收藏", { color: "text-weak", pad: 16 }),
    ])
  }

  ctx.AddPanel({
    onClose() {
      menus.close()
      select()
    },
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
  return { Fire: invalidate }
}
