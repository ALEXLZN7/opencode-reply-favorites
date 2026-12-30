import { expect, test } from "vitest"
import { bookmarkColors, composite, inkFor, palette } from "../src/gui/colors"

function light(hex: string) {
  const [r, g, b] = hex.slice(1).match(/../g)!.map(pair => {
    const x = parseInt(pair, 16) / 255
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

test("the eight colors are OpenCode's built-in avatar tokens", () => {
  expect(bookmarkColors).toHaveLength(8)
  expect(Object.keys(palette)).toEqual(bookmarkColors)
  expect(palette).toEqual({
    red: "avatar-red", orange: "avatar-orange", yellow: "avatar-yellow", green: "avatar-green",
    cyan: "avatar-cyan", blue: "avatar-blue", purple: "avatar-purple", pink: "avatar-pink",
  })
})

test("readable bases are kept and hover alpha is composited before checking contrast", () => {
  expect(inkFor("#46def1", "#161616")).toBe("#46def1")
  const surface = composite("#e4e4e4ff", "#0000000a")
  expect(surface).toBe("#dbdbdb")
  expect(composite("#161616ff", "#ffffff0f")).toBe("#242424")
  expect(composite("#161616", "#123456")).toBe("#123456")
  const contrast = (hex: string) => (light(surface) + 0.05) / (light(hex) + 0.05)
  expect(contrast("#b8a300")).toBeLessThan(4.5)
  expect(contrast(inkFor("#b8a300", surface))).toBeGreaterThanOrEqual(4.5)
})

test.each(["#161616", "#ffffff", "#777777", "#757575", "#906435"])("rounded ink meets WCAG on %s", surface => {
  for (const base of ["#ff736c", "#ffab40", "#f1da57", "#7bdc85", "#46def1", "#81adff", "#bd95ff", "#ff88c8", "#8a8a8a"]) {
    const ink = inkFor(base, surface)
    expect(ink).toMatch(/^#[a-f0-9]{6}$/i)
    const a = light(ink), b = light(surface)
    expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toBeGreaterThanOrEqual(4.5)
  }
})
