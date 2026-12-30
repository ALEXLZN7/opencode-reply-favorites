import { bookmarkColors, palette } from "./colors"
import { t, type MessageKey } from "./messages"
import type { EntryColor, EntrySummary } from "./types"

export function colorName(color: EntryColor) {
  return t(`color.${color}` as MessageKey)
}

export function swatches(
  ui: UiLibrary, items: readonly Pick<EntrySummary, "color">[], triggerKey: string,
  current: EntryColor | null, onPick: (color: EntryColor | null) => void, cancel?: () => void,
) {
  function button(color: EntryColor | null, label: string, child: UiNode) {
    return ui.box({
      key: `${triggerKey}-${color ?? "reset"}`, role: "button", focusable: true, cursor: "pointer",
      label: label + (color && current === color ? t("selected") : ""), help: label,
      w: 26, h: 26, radius: 6, center: true, hover: "surface-selected", press: "surface-press",
      onPress: () => onPick(color),
    }, [child])
  }
  return ui.frame({
    key: `${triggerKey}-picker`, role: "group", label: t("swatches.group"), direction: "row", w: "full",
    wrap: true, gap: 2, pl: 12, pr: 4, pb: 10, focusGroup: true, focusReturn: triggerKey,
    keys: ["Escape"], onKey: cancel,
  }, [
    ...bookmarkColors.map(color => button(color, colorName(color), ui.box({
      w: 16, h: 16, radius: 4, center: true, fill: palette[color],
    }, [color === current && ui.icon("check", { size: 16, color: "avatar-text" })]))),
    items.some(item => item.color) && button(null, t("swatches.clear"), ui.icon("reset", { size: 14, color: "icon-base" })),
  ])
}
