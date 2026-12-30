import { previewOf, relativeTime } from "./format"
import { t } from "./messages"
import type { EntrySummary } from "./types"

export type RowOptions = {
  compact: boolean
  canDrag: boolean
  selected: boolean
  onToggle?: () => void
  alive?: boolean
  onOpen: () => void
  onMenu: UiHandler
  menuDisabled?: boolean
  titleColor?: Color
  hoverTitleColor?: Color
  /** Palette swatch for the color dot; independent of surface contrast and hover ink. */
  dotColor?: Color
  pickerOpen?: boolean
}

export function optionsKey(item: EntrySummary) {
  return `favorite-${item.id}-options`
}

export function dragGroup(item: EntrySummary) {
  return "fav-" + item.sessionID + (item.pinned ? "-pinned" : "-normal")
}

export function renderRow(ui: UiLibrary, item: EntrySummary, opts: RowOptions): UiNode {
  const { compact, canDrag, selected, onOpen, onMenu } = opts
  const disabled = !opts.onToggle && opts.alive === false
  const key = `favorite-${item.id}`
  const title = item.title || item.preview
  return ui.row({
    key, w: "full", align: "center", gap: 7, px: 6, py: compact ? 3 : 6, radius: 6,
    hoverGroup: !opts.pickerOpen, hover: opts.pickerOpen ? undefined : "surface-hover",
    fill: selected ? "surface-selected" : undefined,
  }, [
    canDrag && ui.dragItem({
      key: key + "-grip", group: dragGroup(item), data: item.id, cursor: "grab", pad: 3,
    }, [ui.icon("reply-favorites:grip", { size: 15, color: "icon-weak" })]),
    item.pinned && ui.icon("reply-favorites:pushpin", { size: 16, color: "icon-weak" }),
    opts.dotColor && ui.box({ w: 8, h: 8, radius: 4, fill: opts.dotColor }),
    ui.col({
      key: key + "-open", grow: 1, shrink: true, minW: 0, minH: compact ? 24 : 48,
      justify: "center", gap: 3, role: "button", label: title, disabled, focusable: !disabled,
      opacity: disabled ? 0.5 : 1, cursor: disabled ? "not-allowed" : "pointer",
      onPress: disabled ? undefined : opts.onToggle ?? onOpen,
    }, [
      ui.text(title, {
        color: opts.titleColor, hoverGroupColor: opts.hoverTitleColor, weight: "medium", size: 13,
        noWrap: compact, wrap: !compact, maxLines: compact ? 1 : 2, truncate: true,
      }),
      !compact && ui.text(previewOf(item.preview), { size: 12, maxLines: 2, wrap: true, truncate: true }),
      !compact && ui.text(relativeTime(item.createdAt, Date.now()), { size: 12, color: "text-weak" }),
    ]),
    opts.onToggle && ui.checkbox({
      key: key + "-check", text: "", label: t("row.select", { title }), checked: selected, onChange: opts.onToggle,
    }),
    !opts.onToggle && ui.iconButton({ key: key + "-view", icon: "eye", label: t("row.view"), size: "small", variant: "ghost-muted", onPress: onOpen }),
    !opts.onToggle && ui.iconButton({
      key: optionsKey(item), icon: "reply-favorites:options", label: t("row.more"), size: "small",
      variant: "ghost-muted", disabled: opts.menuDisabled, onPress: onMenu,
    }),
  ])
}
