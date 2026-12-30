import { t } from "./messages"

export function previewOf(text: string, max = 160): string {
  if (max <= 0) return ""
  const clean = text.trim().replace(/\s+/g, " ")
  const points = Array.from(clean)
  return points.length <= max ? clean : points.slice(0, max - 1).join("") + "…"
}

export function relativeTime(ms: number, now: number): string {
  const minutes = Math.floor((now - ms) / 60000)
  if (minutes < 1) return t("time.justNow")
  if (minutes < 60) return t("time.minutesAgo", { count: minutes })
  if (minutes < 1440) return t("time.hoursAgo", { count: Math.floor(minutes / 60) })
  if (minutes < 30 * 1440) return t("time.daysAgo", { count: Math.floor(minutes / 1440) })
  const date = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
