import { jump } from "./jump"
import { t } from "./messages"
import type { EntrySummary } from "./types"

export type Reader = { item: EntrySummary; text: string }

export function renderReader(ctx: WindowContext, ui: UiLibrary, reader: Reader, isAlive: (item: EntrySummary) => boolean, onBack: () => void) {
  const { item, text } = reader
  function copy() {
    try {
      ctx.services.System.CopyText(text)
    } catch {
      ctx.services.Toast.Show({ title: t("toast.copyFailed") })
    }
  }
  return ui.col({ w: "full", h: "full", minH: 0, pad: 12, gap: 12 }, [
    ui.row({ w: "full", gap: 8, wrap: true }, [
      ui.button({ text: t("reader.back"), size: "small", onPress: onBack }),
      ui.button({ text: t("reader.copy"), icon: "copy", size: "small", onPress: copy }),
      ui.button({
        text: t("reader.jump"), size: "small", disabled: !isAlive(item),
        onPress: () => jump(ctx, item, isAlive),
      }),
    ]),
    ui.col({ key: "reader-" + item.id, grow: 1, minH: 0, scrollY: true, gap: 10 }, [
      ui.text(item.title, { weight: "semibold", wrap: true }),
      ui.markdown({ w: "full", source: text, selectable: true }),
    ]),
  ])
}
