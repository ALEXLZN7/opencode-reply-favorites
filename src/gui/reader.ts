import { jump } from "./jump"
import type { EntrySummary } from "./types"

export type Reader = { item: EntrySummary; text: string }

export function renderReader(ctx: WindowContext, ui: UiLibrary, reader: Reader, isAlive: (item: EntrySummary) => boolean, onBack: () => void) {
  const { item, text } = reader
  function copy() {
    try {
      ctx.services.System.CopyText(text)
    } catch {
      ctx.services.Toast.Show({ title: "复制收藏失败" })
    }
  }
  return ui.col({ w: "full", h: "full", minH: 0, pad: 12, gap: 12 }, [
    ui.row({ w: "full", gap: 8, wrap: true }, [
      ui.button({ text: "返回", size: "small", onPress: onBack }),
      ui.button({ text: "复制", icon: "copy", size: "small", onPress: copy }),
      ui.button({
        text: "回跳原消息", size: "small", disabled: !isAlive(item),
        onPress: () => jump(ctx, item, isAlive),
      }),
    ]),
    ui.col({ key: "reader-" + item.id, grow: 1, minH: 0, scrollY: true, gap: 10 }, [
      ui.text(item.title, { weight: "semibold", wrap: true }),
      ui.markdown({ w: "full", source: text, selectable: true }),
    ]),
  ])
}
