// Palette from TrogloClanker/opencode-bookmarks (MIT); see THIRD-PARTY-NOTICES.txt.
import type { EntryColor } from "./types"

export const bookmarkColors = ["red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink"] as const
export const palette = {
  red: ["#ff736c", "#b62420"], orange: ["#ffab40", "#9d4c00"], yellow: ["#f1da57", "#796400"],
  green: ["#7bdc85", "#167039"], cyan: ["#46def1", "#006e7e"], blue: ["#81adff", "#1858b6"],
  purple: ["#bd95ff", "#6a36b1"], pink: ["#ff88c8", "#a61d68"],
} as const

function rgb(hex: string) {
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
}

function toHex(channels: number[]) {
  return "#" + channels.map(c => Math.round(c).toString(16).padStart(2, "0")).join("")
}

export function composite(base: string, overlay: string): string {
  const background = rgb(base)
  const alpha = overlay.length === 9 ? parseInt(overlay.slice(7), 16) / 255 : 1
  return toHex(rgb(overlay).map((c, i) => background[i] * (1 - alpha) + c * alpha))
}

function luminance(hex: string) {
  const [r, g, b] = rgb(hex).map(channel => {
    const x = channel / 255
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function checkInk(surface: string) {
  const l = luminance(surface) + 0.05
  return 1.05 / l > l / 0.05 ? "#ffffff" : "#000000"
}

export type Surface = { dark: boolean; surface: string }

export function inkFor(color: EntryColor, { dark, surface }: Surface): string {
  const base = palette[color][dark ? 0 : 1]
  const bg = luminance(surface) + 0.05
  function readable(hex: string) {
    const fg = luminance(hex) + 0.05
    return Math.max(fg, bg) / Math.min(fg, bg) >= 4.5
  }
  if (readable(base)) return base
  const channels = rgb(base)
  let best: string = checkInk(surface)
  const target = best === "#ffffff" ? 255 : 0
  let low = 0, high = 1
  // Test the rounded output, retaining a known passing endpoint.
  for (let i = 0; i < 8; i++) {
    const t = (low + high) / 2
    const hex = toHex(channels.map(c => c + (target - c) * t))
    if (readable(hex)) {
      high = t
      best = hex
    } else low = t
  }
  return best
}
