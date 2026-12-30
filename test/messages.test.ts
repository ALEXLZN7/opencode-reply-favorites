import { expect, test } from "vitest"
import { relativeTime } from "../src/gui/format"
import { en, setLanguage, t, zh } from "../src/gui/messages"

test("English is the baseline: same keys, no Chinese characters, placeholders preserved", () => {
  expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
  for (const [key, value] of Object.entries(en)) {
    expect(value, key).not.toMatch(/[\u4e00-\u9fff]/)
  }
  for (const [key, value] of Object.entries(en)) {
    const placeholders = (value.match(/\{\{\w+\}\}/g) ?? []).sort()
    const translated = (zh[key as keyof typeof en].match(/\{\{\w+\}\}/g) ?? []).sort()
    expect(translated, key).toEqual(placeholders)
  }
})

test("sets the language from the interface locale and falls back to English", () => {
  setLanguage(undefined)
  expect(t("plugin.name")).toBe("Reply Favorites")
  setLanguage("")
  expect(t("plugin.name")).toBe("Reply Favorites")
  setLanguage("de-DE")
  expect(t("plugin.name")).toBe("Reply Favorites")
  setLanguage("zh-CN")
  expect(t("plugin.name")).toBe("收藏夹")
  setLanguage("zht")
  expect(t("plugin.name")).toBe("收藏夹")
  setLanguage("en-US")
  expect(t("plugin.name")).toBe("Reply Favorites")
})

test("formats placeholders in the active language", () => {
  setLanguage("en-US")
  expect(t("filter.label", { name: "Red", selected: ", selected", count: 2 })).toBe("Red, selected, 2")
  expect(t("select.count", { count: 3 })).toBe("3 selected")
  setLanguage("zh")
  expect(t("filter.label", { name: "红色", selected: "，已选中", count: 2 })).toBe("红色，已选中，2 条")
  expect(t("select.count", { count: 3 })).toBe("已选 3")
})

test("relative time follows the active language", () => {
  setLanguage("en")
  const now = 1_000_000_000
  expect(relativeTime(now, now)).toBe("just now")
  expect(relativeTime(now - 5 * 60_000, now)).toBe("5 min ago")
  expect(relativeTime(now - 2 * 3600_000, now)).toBe("2 h ago")
  expect(relativeTime(now - 3 * 86400_000, now)).toBe("3 d ago")
})
