import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen } from "@testing-library/react"
import { AppShell } from "./app-shell"
import { _resetAudioForTest } from "@/lib/audio"
import { STORAGE_KEY } from "@/lib/timer-utils"

// next/image を素の img に置き換え
vi.mock("next/image", () => ({
  default: ({ src, alt }: { src: string; alt: string }) => {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt={alt} />
  },
}))

// 天気の中身は別のテストで見る。ここでは「出ているか」だけ分かればよい
vi.mock("@/components/weather-dashboard", () => ({
  WeatherDashboard: () => <div data-testid="weather-dashboard" />,
}))

const MIN = 60_000
// 2026-12-07 は月曜、12-05 は土曜
const monday = (h: number, m = 0) => new Date(2026, 11, 7, h, m, 0)
const saturday = (h: number, m = 0) => new Date(2026, 11, 5, h, m, 0)

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

const weatherTab = () => screen.getByRole("tab", { name: /てんき/ })
const timerTab = () => screen.getByRole("tab", { name: /タイマー/ })
const timerPanel = () => screen.getByTestId("timer-app").closest('[role="tabpanel"]') as HTMLElement

describe("AppShell", () => {
  beforeEach(() => {
    _resetAudioForTest()
    localStorage.clear()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe("最初に出すタブ", () => {
    it("平日の朝は天気", () => {
      vi.setSystemTime(monday(7, 0))
      render(<AppShell />)
      expect(weatherTab()).toHaveAttribute("aria-selected", "true")
      expect(screen.getByTestId("weather-dashboard")).toBeInTheDocument()
      expect(timerPanel()).not.toBeVisible()
    })

    it("平日の昼はタイマー", () => {
      vi.setSystemTime(monday(15, 0))
      render(<AppShell />)
      expect(timerTab()).toHaveAttribute("aria-selected", "true")
      expect(timerPanel()).toBeVisible()
      expect(screen.queryByTestId("weather-dashboard")).not.toBeInTheDocument()
    })

    it("土曜の朝はタイマー", () => {
      vi.setSystemTime(saturday(7, 0))
      render(<AppShell />)
      expect(timerTab()).toHaveAttribute("aria-selected", "true")
    })
  })

  describe("タブの切り替え", () => {
    it("タブを押すと切り替わる", () => {
      vi.setSystemTime(monday(15, 0))
      render(<AppShell />)
      fireEvent.click(weatherTab())
      expect(weatherTab()).toHaveAttribute("aria-selected", "true")
      expect(screen.getByTestId("weather-dashboard")).toBeInTheDocument()
      expect(timerPanel()).not.toBeVisible()

      fireEvent.click(timerTab())
      expect(timerTab()).toHaveAttribute("aria-selected", "true")
      expect(timerPanel()).toBeVisible()
      expect(screen.queryByTestId("weather-dashboard")).not.toBeInTheDocument()
    })

    it("天気を見ている間もタイマーは進み、タブに残り時間が出る", () => {
      vi.setSystemTime(monday(15, 0))
      render(<AppShell />)
      fireEvent.click(screen.getByLabelText("Start timer"))
      fireEvent.click(weatherTab())
      advance(5_000)
      expect(timerTab()).toHaveTextContent("09:55")

      fireEvent.click(timerTab())
      expect(screen.getByLabelText("09:55 remaining")).toBeInTheDocument()
      expect(screen.getByLabelText("Pause timer")).toBeInTheDocument()
    })

    it("天気を見ている間にタイマーが終わったら、タイマーに戻る", () => {
      vi.setSystemTime(monday(15, 0))
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          consumedMedals: 0,
          selectedDuration: 3,
          timeRemaining: 3,
          date: new Date().toISOString().slice(0, 10),
        })
      )
      render(<AppShell />)
      fireEvent.click(screen.getByLabelText("Start timer"))
      fireEvent.click(weatherTab())
      expect(weatherTab()).toHaveAttribute("aria-selected", "true")
      advance(4_000)
      expect(timerTab()).toHaveAttribute("aria-selected", "true")
      expect(screen.getByTestId("session-status")).toHaveTextContent("Session complete! 2 remaining today.")
    })

    it("時間帯が切り替わると、表示も自動で切り替わる", () => {
      vi.setSystemTime(monday(4, 58))
      render(<AppShell />)
      expect(timerTab()).toHaveAttribute("aria-selected", "true")
      advance(3 * MIN)
      expect(weatherTab()).toHaveAttribute("aria-selected", "true")
    })

    it("朝が終わるとタイマーに戻る", () => {
      vi.setSystemTime(monday(8, 58))
      render(<AppShell />)
      expect(weatherTab()).toHaveAttribute("aria-selected", "true")
      // 直前に操作していれば、スクリーンセーバーにはならずタイマーが出る
      advance(1 * MIN)
      fireEvent.pointerDown(document.body)
      advance(2 * MIN)
      expect(timerTab()).toHaveAttribute("aria-selected", "true")
      expect(screen.queryByTestId("screensaver")).not.toBeInTheDocument()
    })

    it("手で選んだタブは、時間帯が変わるまでそのまま", () => {
      vi.setSystemTime(monday(6, 0))
      render(<AppShell />)
      fireEvent.click(timerTab())
      advance(10 * MIN)
      expect(timerTab()).toHaveAttribute("aria-selected", "true")
    })
  })

  describe("スクリーンセーバー", () => {
    it("最後の操作から 30 分たつと出る", () => {
      vi.setSystemTime(saturday(10, 0))
      render(<AppShell />)
      advance(29 * MIN)
      expect(screen.queryByTestId("screensaver")).not.toBeInTheDocument()
      advance(1 * MIN + 5_000)
      expect(screen.getByTestId("screensaver")).toBeInTheDocument()
    })

    it("画面をタッチすると消える", () => {
      vi.setSystemTime(saturday(10, 0))
      render(<AppShell />)
      advance(31 * MIN)
      const saver = screen.getByTestId("screensaver")
      fireEvent.pointerDown(saver)
      // フェードアウトの間は画面を覆ったまま (解除のタッチを下のボタンに通さない)
      expect(screen.getByTestId("screensaver")).toBeInTheDocument()
      advance(400)
      expect(screen.queryByTestId("screensaver")).not.toBeInTheDocument()
      // タイマーは始まっていない
      expect(screen.getByLabelText("Start timer")).toBeInTheDocument()
    })

    it("キー入力でも消える", () => {
      vi.setSystemTime(saturday(10, 0))
      render(<AppShell />)
      advance(31 * MIN)
      fireEvent.keyDown(document.body, { key: "a" })
      advance(400)
      expect(screen.queryByTestId("screensaver")).not.toBeInTheDocument()
    })

    it("操作すると 30 分を数え直す", () => {
      vi.setSystemTime(saturday(10, 0))
      render(<AppShell />)
      advance(20 * MIN)
      fireEvent.pointerDown(document.body)
      advance(20 * MIN)
      expect(screen.queryByTestId("screensaver")).not.toBeInTheDocument()
      advance(11 * MIN)
      expect(screen.getByTestId("screensaver")).toBeInTheDocument()
    })

    it("解除したあと、また 30 分たてば出る", () => {
      vi.setSystemTime(saturday(10, 0))
      render(<AppShell />)
      advance(31 * MIN)
      fireEvent.pointerDown(screen.getByTestId("screensaver"))
      advance(400)
      advance(29 * MIN)
      expect(screen.queryByTestId("screensaver")).not.toBeInTheDocument()
      advance(2 * MIN)
      expect(screen.getByTestId("screensaver")).toBeInTheDocument()
    })

    it("タイマーが動いている間は出ない。止まってから 30 分で出る", () => {
      vi.setSystemTime(saturday(10, 0))
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          consumedMedals: 0,
          selectedDuration: 40 * 60,
          timeRemaining: 40 * 60,
          date: new Date().toISOString().slice(0, 10),
        })
      )
      render(<AppShell />)
      fireEvent.click(screen.getByLabelText("Start timer"))
      advance(35 * MIN)
      expect(screen.getByLabelText("Pause timer")).toBeInTheDocument()
      expect(screen.queryByTestId("screensaver")).not.toBeInTheDocument()

      // 40 分で完了。そこから数え直すので、完了の 25 分後はまだ出ない
      advance(5 * MIN + 2_000)
      expect(screen.getByTestId("session-status")).toHaveTextContent("Session complete!")
      advance(25 * MIN)
      expect(screen.queryByTestId("screensaver")).not.toBeInTheDocument()
      advance(6 * MIN)
      expect(screen.getByTestId("screensaver")).toBeInTheDocument()
    })

    it("平日の朝は出さず、天気を出したままにする", () => {
      vi.setSystemTime(monday(5, 30))
      render(<AppShell />)
      advance(120 * MIN)
      expect(screen.queryByTestId("screensaver")).not.toBeInTheDocument()
      expect(weatherTab()).toHaveAttribute("aria-selected", "true")
    })

    it("平日の朝にタイマーへ切り替えたまま放置したら、天気に戻す", () => {
      vi.setSystemTime(monday(5, 30))
      render(<AppShell />)
      fireEvent.pointerDown(document.body)
      fireEvent.click(timerTab())
      advance(31 * MIN)
      expect(screen.queryByTestId("screensaver")).not.toBeInTheDocument()
      expect(weatherTab()).toHaveAttribute("aria-selected", "true")
    })

    it("夜のうちに出ていても、平日の朝になったら消えて天気が出る", () => {
      vi.setSystemTime(monday(4, 0))
      render(<AppShell />)
      advance(31 * MIN)
      expect(screen.getByTestId("screensaver")).toBeInTheDocument()
      advance(30 * MIN)
      expect(screen.queryByTestId("screensaver")).not.toBeInTheDocument()
      expect(weatherTab()).toHaveAttribute("aria-selected", "true")
    })

    it("朝が終わっても放置されていれば出る", () => {
      vi.setSystemTime(monday(8, 0))
      render(<AppShell />)
      advance(59 * MIN)
      expect(screen.queryByTestId("screensaver")).not.toBeInTheDocument()
      advance(2 * MIN)
      expect(timerTab()).toHaveAttribute("aria-selected", "true")
      expect(screen.getByTestId("screensaver")).toBeInTheDocument()
    })
  })
})
