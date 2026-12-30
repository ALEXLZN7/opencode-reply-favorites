import { expect, test } from "vitest"
import { previewOf, relativeTime } from "../src/gui/format"
import { setLanguage } from "../src/gui/messages"

setLanguage("zh")

test("preview folds whitespace and reserves one code point for ellipsis", () => {
  expect(previewOf("  a\n \tb  ")).toBe("a b")
  expect(previewOf("😀".repeat(161))).toBe("😀".repeat(159) + "…")
  expect(previewOf("😀a", 2)).toBe("😀a")
  expect(previewOf("ab", 0)).toBe("")
})

test("relative time switches to a calendar date after 30 days", () => {
  const now = new Date(2026, 0, 31, 12).getTime()
  const ago = (seconds: number) => relativeTime(now - seconds * 1000, now)
  expect(ago(30)).toBe("刚刚")
  expect(ago(300)).toBe("5 分钟前")
  expect(ago(10800)).toBe("3 小时前")
  expect(ago(172800)).toBe("2 天前")
  expect(ago(2592000)).toBe("2026-01-01")
})
