import { afterEach, expect, test, vi } from "vitest"
import { jump } from "../src/gui/jump"
import { setLanguage } from "../src/gui/messages"

setLanguage("zh")

const item = {
  id: "e", sessionID: "s", projectID: "p", messageID: "m", createdAt: 0,
  title: "title", preview: "text", pinned: false, color: null, order: 0,
}

function host(success: boolean) {
  vi.useFakeTimers()
  const ScrollToMessage = vi.fn(() => success)
  const Turns = vi.fn(() => [{ messageId: "other" }])
  const Show = vi.fn()
  const services = { Timeline: { ScrollToMessage, Turns }, Toast: { Show } }
  return { ctx: { services } as unknown as WindowContext, ScrollToMessage, Turns, Show }
}

afterEach(() => { vi.useRealTimers() })

test("accepted jump highlights the exact message without a toast", () => {
  const h = host(true)
  jump(h.ctx, item)
  vi.runAllTimers()
  expect(h.ScrollToMessage.mock.calls).toEqual([["s", "m", { highlight: true }]])
  expect(h.Show).not.toHaveBeenCalled()
})

test("failed jump retries three times at 400ms then warns once", () => {
  const h = host(false)
  jump(h.ctx, item)
  vi.advanceTimersByTime(1199)
  expect(h.Turns).toHaveBeenCalledTimes(2)
  expect(h.Show).not.toHaveBeenCalled()
  vi.runAllTimers()
  expect(h.Turns).toHaveBeenCalledTimes(3)
  expect(h.Show.mock.calls).toEqual([[{ title: "无法定位到原消息，收藏内容仍可查看" }]])
})

test("newly loaded turn allows a successful retry", () => {
  const h = host(false)
  jump(h.ctx, item)
  h.Turns.mockReturnValue([{ messageId: "m" }])
  h.ScrollToMessage.mockReturnValue(true)
  vi.runAllTimers()
  expect(h.ScrollToMessage).toHaveBeenCalledTimes(2)
  expect(h.Show).not.toHaveBeenCalled()
})

test("deleted source never scrolls", () => {
  const h = host(true)
  jump(h.ctx, { ...item, alive: false })
  vi.runAllTimers()
  expect(h.ScrollToMessage).not.toHaveBeenCalled()
  expect(h.Show).toHaveBeenCalledOnce()
})

test.each(["ScrollToMessage", "Turns"] as const)("%s exception warns once without escaping", method => {
  const h = host(false)
  h[method].mockImplementation(() => { throw new Error("timeline unavailable") })
  expect(() => {
    jump(h.ctx, item)
    vi.runAllTimers()
  }).not.toThrow()
  expect(h.Show).toHaveBeenCalledOnce()
})
