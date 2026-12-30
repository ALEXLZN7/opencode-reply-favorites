import type { Client } from "./client"
import { bookmarkColors, composite, inkFor, palette, type Surface } from "./colors"
import { registerMenus } from "./menus"
import { t, type MessageKey } from "./messages"
import { filterEntries, moveWithin, sortEntries } from "./order"
import { renderReader, type Reader } from "./reader"
import { dragGroup, optionsKey, renderRow } from "./row"
import { colorName, swatches } from "./swatches"
import type { EntryColor, EntrySummary, Groups } from "./types"
import { defaultView, readView, type View } from "./view"

const icon = "reply-favorites:bookmark"
const filters = ["all", "pinned", ...bookmarkColors] as const
const sorts = ["newest", "conversation", "manual"] as const
const sortTitle = (sort: View["sort"]) => t(`sort.${sort}` as MessageKey)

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

  // Filters show the palette itself instead of color names: OpenCode's built-in avatar swatches
  // for the eight colors, the pin icon for pinned, the bookmark icon for everything. The pressed
  // filter keeps a filled halo and a check on the swatch.
  function filterSwatch(filter: (typeof filters)[number], active: View["filter"]) {
    const pressed = filter === active
    const total = filterEntries(data.entries, filter).length
    const name = filter === "all" ? t("filter.all") : filter === "pinned" ? t("filter.pinned") : colorName(filter)
    let mark: UiNode
    if (filter === "all") mark = ui.icon(icon, { size: 15, color: pressed ? "icon-strong" : "icon-weak" })
    else if (filter === "pinned") mark = ui.icon("reply-favorites:pushpin", { size: 15, color: pressed ? "icon-strong" : "icon-weak" })
    else {
      mark = ui.box({
        w: 16, h: 16, radius: 4, center: true, fill: palette[filter],
      }, [pressed && ui.icon("check", { size: 16, color: "avatar-text" })])
    }
    return ui.box({
      key: "filter-" + filter, role: "button", focusable: true, cursor: "pointer",
      label: t("filter.label", { name, selected: pressed ? t("selected") : "", count: total }),
      help: t("filter.help", { name, count: total }),
      w: 26, h: 26, radius: 13, center: true,
      fill: pressed ? "surface-selected" : undefined, hover: "surface-selected", press: "surface-press",
      onPress: () => setView({ filter }),
    }, [mark])
  }

  function toolbar(view: View, count: number) {
    const key = "favorites-options"
    return ui.row({ px: 10, py: 6, gap: 3, align: "center", wrap: true }, [
      ...filters.map(filter => filterSwatch(filter, view.filter)),
      ui.box({ grow: 1 }),
      ui.iconButton({
        key, label: t("options.open"), icon: "reply-favorites:options", size: "small", variant: "ghost-muted",
        onPress: () => menus.open(key, { title: t("options.title"), width: 220, sections: [
          { title: t("options.sort"), items: sorts.map(sort => ({
            id: sort, title: sortTitle(sort), checked: view.sort === sort, icon: view.sort === sort ? "check" : "bullet-list",
            run: () => setView({ sort }),
          })) },
          { items: [
            { id: "compact", title: t("options.compact"), icon: "bullet-list", checked: view.compact,
              run: () => setView({ compact: !view.compact }) },
            { id: "select", title: t("options.select"), icon: "checklist", enabled: count > 0 && !selection,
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

  function selectionBar(rows: EntrySummary[]) {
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
          title: t("select.removeTitle"), body: t("select.removeBody", { count: selected.length }),
          confirmLabel: t("select.removeConfirm"), destructive: true,
        }))) return
        if (selection !== current) return
        const fresh = new Map((await client.list()).entries.map(item => [item.id, item.createdAt]))
        if (selection !== current) return
        const entryIDs = selected.filter(item => fresh.get(item.id) === item.createdAt).map(item => item.id)
        if (entryIDs.length) await client.batch({ entryIDs, ...edit })
        if (selection === current) select()
        invalidate()
      } catch {
        ctx.services.Toast.Show({ title: t("toast.batchFailed") })
      } finally {
        batching = false
        changed.Fire()
      }
    }
    return ui.col({ w: "full" }, [
      ui.row({ align: "center", gap: 3, px: 6, py: 4, wrap: true }, [
        ui.button({ text: full ? t("select.none") : t("select.all"), size: "small", variant: "ghost",
          onPress: () => select(full ? new Map() : new Map(rows.map(item => [item.id, item.createdAt]))) }),
        ui.text(t("select.count", { count: selected.length }), { size: 12, color: "text-weak", grow: 1 }),
        ui.button({ key, text: t("select.color"), size: "small", disabled, onPress: () => showColors(!bulkPicker) }),
        ui.button({ text: t("select.remove"), size: "small", variant: "danger", disabled, onPress: () => batch({ remove: true }) }),
        ui.button({ text: t("select.done"), size: "small", variant: "ghost", onPress: () => select() }),
      ]),
      bulkPicker && !disabled && swatches(ui, selected, key, common, color => batch({ color }), () => showColors(false)),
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
      ctx.services.Toast.Show({ title: written ? t("toast.orderPartial") : t("toast.orderFailed") })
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
      if (id === opening) ctx.services.Toast.Show({ title: t("toast.readFailed") })
    }
  }

  async function write(operation: () => Promise<unknown>) {
    try {
      await operation()
      invalidate()
    } catch {
      ctx.services.Toast.Show({ title: t("toast.updateFailed") })
    }
  }

  async function dialog<T>(show: () => Promise<T>) {
    try {
      return await show()
    } catch {
      ctx.services.Toast.Show({ title: t("toast.dialogFailed") })
      return null
    }
  }

  function showMenu(item: EntrySummary) {
    const entryID = item.id
    const key = optionsKey(item)
    menus.open(key, {
      title: t("menu.title"), width: 204, sections: [
        { items: [
          { id: "view", title: t("menu.view"), icon: "eye", run: () => open(item) },
          { id: "copy", title: t("menu.copy"), icon: "copy", async run() {
            try {
              const { entry } = await client.get({ entryID })
              ctx.services.System.CopyText(entry.text)
            } catch {
              ctx.services.Toast.Show({ title: t("toast.copyFailed") })
            }
          } },
          { id: "pin", title: item.pinned ? t("menu.unpin") : t("menu.pin"), icon: "reply-favorites:pushpin",
            run: () => write(() => client.update({ entryID, pinned: !item.pinned })) },
          { id: "rename", title: t("menu.rename"), icon: "pencil-line", async run() {
            const title = await dialog(() => Dialog.PromptAsync({
              title: t("dialog.renameTitle"), initial: item.title ?? "", placeholder: item.preview, confirmLabel: t("dialog.renameSave"),
            }))
            if (title !== null) await write(() => client.update({ entryID, title: title.trim() || null }))
          } },
          { id: "color", title: t("menu.color"), icon: "outline-text", run() {
            picker = picker === entryID ? undefined : entryID
            changed.Fire()
            Layout.Focus(picker ? `${key}-${item.color ?? bookmarkColors[0]}` : key)
          } },
        ] },
        { items: [
          { id: "remove", title: t("menu.remove"), icon: "trash", danger: true, async run() {
            const confirmed = await dialog(() => Dialog.ConfirmAsync({
              title: t("dialog.removeTitle"), body: t("dialog.removeBody", { title: item.title || item.preview }),
              confirmLabel: t("dialog.removeConfirm"), destructive: true,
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
    const base = item.color ? Theme.Resolve(palette[item.color]) : undefined
    const hoverInk = base ? ui.hex(inkFor(base, hover.surface)) : undefined
    const content = renderRow(ui, item, {
      compact, selected, canDrag, alive: isAlive(item), pickerOpen,
      onToggle: selection ? () => toggle(item) : undefined,
      titleColor: base && !pickerOpen ? ui.hex(inkFor(base, normal.surface)) : hoverInk,
      hoverTitleColor: pickerOpen ? undefined : hoverInk,
      dotColor: item.color ? palette[item.color] : undefined,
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
      }, cancel),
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
      !!selection && selectionBar(visible),
      visible.length ? ui.col({ grow: 1, minH: 0, scrollY: true, gap: 4, pad: 8 }, projects)
        : ui.text(t("empty.filtered"), { color: "text-weak", pad: 16 }),
    ])
  }

  ctx.AddPanel({
    onClose() {
      menus.close()
      select()
    },
    id: "favorites", title: t("plugin.name"), icon, width: 424,
    mobile: { kind: "drawer", title: t("plugin.name"), icon, order: 30 },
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
            ui.text(t("plugin.name"), { role: "heading", weight: "semibold" }),
          ]),
          ui.box({ w: "full", h: 1, fill: "border-weak" }),
          failed && ui.button({ text: t("button.retry"), onPress: refresh }),
          data.entries.length ? list(version, mobile) : !failed && ui.col({ grow: 1, center: true, gap: 8, pad: 16 }, [
            ui.icon(icon, { size: 20, color: "icon-weak" }),
            ui.text(loaded ? t("empty.none") : t("empty.loading"), { color: "text-weak" }),
          ]),
        ])
      })
    },
  })
  return { Fire: invalidate }
}
