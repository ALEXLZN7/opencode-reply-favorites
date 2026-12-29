import { expect, test } from "vitest"
import { bookmarkColors, composite, inkFor, palette } from "../src/gui/colors"

function light(hex: string) {
  const [r, g, b] = hex.slice(1).match(/../g)!.map(pair => {
    const x = parseInt(pair, 16) / 255
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

test("eight named inks preserve the cyan bases on high contrast surfaces", () => {
  expect(bookmarkColors).toHaveLength(8)
  expect(Object.keys(palette)).toEqual(bookmarkColors)
  expect(palette.cyan).toEqual(["#46def1", "#006e7e"])
  expect(inkFor("cyan", { dark: true, surface: "#161616ff" })).toBe("#46def1")
  expect(inkFor("cyan", { dark: false, surface: "#ffffff" })).toBe("#006e7e")
})

test("hover alpha is composited before checking yellow contrast", () => {
  const surface = composite("#e4e4e4ff", "#0000000a")
  expect(surface).toBe("#dbdbdb")
  expect(composite("#161616ff", "#ffffff0f")).toBe("#242424")
  expect(composite("#161616", "#123456")).toBe("#123456")
  const contrast = (hex: string) => (light(surface) + 0.05) / (light(hex) + 0.05)
  expect(contrast(palette.yellow[1])).toBeLessThan(4.5)
  expect(contrast(inkFor("yellow", { dark: false, surface }))).toBeGreaterThanOrEqual(4.5)
})

test.each(["#161616", "#ffffff", "#777777", "#757575", "#906435"])("rounded ink meets WCAG on %s", surface => {
  for (const dark of [true, false]) for (const color of bookmarkColors) {
    const ink = inkFor(color, { dark, surface })
    expect(ink).toMatch(/^#[a-f0-9]{6}$/i)
    const a = light(ink), b = light(surface)
    expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toBeGreaterThanOrEqual(4.5)
  }
})
