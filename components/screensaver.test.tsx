import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, render, screen } from "@testing-library/react"
import { Screensaver } from "./screensaver"

describe("Screensaver", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    // 2026-12-05 は土曜日
    vi.setSystemTime(new Date(2026, 11, 5, 10, 30, 20))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("時計と日付 (曜日つき) を出す", () => {
    render(<Screensaver />)
    const saver = screen.getByTestId("screensaver")
    expect(saver).toHaveTextContent("10:30")
    expect(saver).toHaveTextContent("12月5日（土）")
  })

  it("分が変わると時計が進む", () => {
    render(<Screensaver />)
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(screen.getByTestId("screensaver")).toHaveTextContent("10:31")
  })

  it("解除中はフェードアウトする", () => {
    render(<Screensaver closing />)
    expect(screen.getByTestId("screensaver").className).toContain("opacity-0")
  })
})
