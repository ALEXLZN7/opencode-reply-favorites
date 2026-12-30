import { t } from "./messages"
import type { EntrySummary } from "./types"

export function jump(ctx: WindowContext, item: EntrySummary & { alive?: boolean }, isAlive?: (item: EntrySummary) => boolean): void {
  const { Timeline, Toast } = ctx.services
  const fail = () => { Toast.Show({ title: t("toast.jumpFailed") }) }

  const seek = () => Timeline.ScrollToMessage(item.sessionID, item.messageID, { highlight: true })
  function attempt(retries: number) {
    if (item.alive === false || isAlive?.(item) === false) return fail()
    try {
      if (retries === 0 || Timeline.Turns(item.sessionID).some(turn => turn.messageId === item.messageID)) {
        if (seek()) return
      }
    } catch {
      return fail()
    }
    if (retries === 3) return fail()
    setTimeout(() => attempt(retries + 1), 400)
  }
  attempt(0)
}
