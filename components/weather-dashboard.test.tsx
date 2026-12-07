import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { WeatherDashboard } from "./weather-dashboard"
import { WEATHER_CACHE_KEY, parseWeatherResponse } from "@/lib/weather"
import { makeWeatherResponse, type WeatherFixtureOptions } from "@/lib/weather.fixture"

// 2026-12-07 (月) 7:30。時計だけ固定し、タイマーや Promise は本物のまま動かす
const NOW = new Date(2026, 11, 7, 7, 30, 0)

function mockFetch(options?: WeatherFixtureOptions) {
  const fetchMock = vi.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => makeWeatherResponse(options),
  }))
  vi.stubGlobal("fetch", fetchMock)
  return fetchMock
}

describe("WeatherDashboard", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(NOW)
    localStorage.clear()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it("日付・曜日・場所を出す", async () => {
    mockFetch()
    render(<WeatherDashboard />)
    expect(screen.getByTestId("weather-date")).toHaveTextContent("12月7日")
    expect(screen.getByTestId("weather-weekday")).toHaveTextContent("月曜日")
    expect(screen.getByText("知立市内幸町")).toBeInTheDocument()
    await screen.findByTestId("line-today")
  })

  it("知立市内幸町の天気を取得する", async () => {
    const fetchMock = mockFetch()
    render(<WeatherDashboard />)
    await screen.findByTestId("line-today")
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const url = new URL(String((fetchMock.mock.calls[0] as unknown[])[0]))
    expect(url.hostname).toBe("api.open-meteo.com")
    expect(url.searchParams.get("latitude")).toBe("35.0038")
    expect(url.searchParams.get("longitude")).toBe("137.0465")
  })

  it("最高・最低気温と、きのうとの差を出す", async () => {
    mockFetch()
    render(<WeatherDashboard />)
    const panel = await screen.findByRole("region", { name: "きょうの天気" })
    await within(panel).findByText("最高")
    expect(within(panel).getByText("17°")).toBeInTheDocument()
    expect(within(panel).getByText("3°")).toBeInTheDocument()
    expect(within(panel).getAllByText("前日比 +2°")).toHaveLength(2)
  })

  it("いまの天気を出す", async () => {
    mockFetch()
    render(<WeatherDashboard />)
    expect(await screen.findByTestId("weather-now-label")).toHaveTextContent("くもり")
  })

  it("天気のうつりかわりを 3 時間ごとに出し、いまの時間帯に印を付ける", async () => {
    mockFetch({ code: (h) => (h >= 12 && h < 15 ? 63 : 1) })
    render(<WeatherDashboard />)
    const strip = await screen.findByRole("region", { name: "天気のうつりかわり" })
    const items = within(within(strip).getByRole("list", { name: "時間帯ごとの天気" })).getAllByRole("listitem")
    expect(items).toHaveLength(6)
    expect(items.map((li) => li.textContent?.match(/^\d+時/)?.[0])).toEqual([
      "6時", "9時", "12時", "15時", "18時", "21時",
    ])
    // 7:30 は 6 時のブロック
    expect(screen.getByTestId("weather-block-6")).toHaveAttribute("aria-current", "time")
    expect(screen.getByTestId("weather-block-9")).not.toHaveAttribute("aria-current")
    // 12 時のブロックは雨
    expect(within(screen.getByTestId("weather-block-12")).getByRole("img", { name: "雨" })).toBeInTheDocument()
    expect(within(screen.getByTestId("weather-block-9")).getByRole("img", { name: "晴れ" })).toBeInTheDocument()
  })

  it("気温のグラフは きょう実線・きのう破線で、凡例がある", async () => {
    mockFetch()
    render(<WeatherDashboard />)
    const todayLine = await screen.findByTestId("line-today")
    expect(todayLine).not.toHaveAttribute("stroke-dasharray")
    expect(screen.getByTestId("line-yesterday")).toHaveAttribute("stroke-dasharray")
    const legend = screen.getByRole("list", { name: "凡例" })
    expect(within(legend).getByText("きょう")).toBeInTheDocument()
    expect(within(legend).getByText("きのう")).toBeInTheDocument()
    expect(screen.getByTestId("now-marker")).toBeInTheDocument()
  })

  it("降水確率は、天気・気温とは別の行に時間帯ごとに出す", async () => {
    mockFetch({ probability: (h) => (h === 13 ? 70 : h === 20 ? 100 : 10) })
    render(<WeatherDashboard />)
    const strip = await screen.findByRole("region", { name: "天気のうつりかわり" })
    // 行の見出し (縦向き用と横向き用の 2 つを CSS で出し分けている)
    expect(within(strip).getAllByText("降水確率").length).toBeGreaterThan(0)

    const rainRow = within(strip).getByRole("list", { name: "時間帯ごとの降水確率" })
    const values = within(rainRow).getAllByRole("listitem")
    expect(values.map((li) => li.textContent)).toEqual([
      "6時 10%", "9時 10%", "12時 70%", "15時 10%", "18時 100%", "21時 10%",
    ])
    // 天気・気温の行には降水確率を入れない
    const weatherRow = within(strip).getByRole("list", { name: "時間帯ごとの天気" })
    expect(weatherRow).not.toHaveTextContent("%")
  })

  it("降水確率が 50% 以上の時間帯だけ目立たせる", async () => {
    mockFetch({ probability: (h) => (h === 13 ? 50 : h === 20 ? 100 : 49) })
    render(<WeatherDashboard />)
    await screen.findByRole("region", { name: "天気のうつりかわり" })
    expect(screen.getByTestId("weather-block-rain-9")).not.toHaveAttribute("data-rainy")
    expect(screen.getByTestId("weather-block-rain-12")).toHaveAttribute("data-rainy", "true")
    expect(screen.getByTestId("weather-block-rain-18")).toHaveAttribute("data-rainy", "true")
  })

  describe("週間天気", () => {
    it("あすから 7 日ぶんを、日付と曜日つきで出す", async () => {
      mockFetch()
      render(<WeatherDashboard />)
      const weekly = await screen.findByRole("region", { name: "週間天気" })
      const days = within(weekly).getAllByRole("listitem")
      expect(days).toHaveLength(7)
      // 2026-12-07 は月曜なので、あすは 8 日 (火)
      expect(days.map((li) => li.textContent?.match(/^\d+\(.\)/)?.[0])).toEqual([
        "8(火)", "9(水)", "10(木)", "11(金)", "12(土)", "13(日)", "14(月)",
      ])
    })

    it("天気のうつりかわりの上 (前) に置く", async () => {
      mockFetch()
      render(<WeatherDashboard />)
      const weekly = await screen.findByRole("region", { name: "週間天気" })
      const strip = screen.getByRole("region", { name: "天気のうつりかわり" })
      const today = screen.getByRole("region", { name: "きょうの天気" })
      expect(today.compareDocumentPosition(weekly) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(weekly.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it("日ごとの最高・最低気温と降水確率を出す", async () => {
      mockFetch({ weekProbability: (day) => (day === 3 ? 80 : 20) })
      render(<WeatherDashboard />)
      await screen.findByRole("region", { name: "週間天気" })
      // あす: 最高 18 / 最低 4。3 日後 (12/10): 最高 20 / 最低 6
      expect(screen.getByTestId("weather-day-2026-12-08")).toHaveTextContent("最高 18°")
      expect(screen.getByTestId("weather-day-2026-12-08")).toHaveTextContent("最低 4°")
      expect(screen.getByTestId("weather-day-rain-2026-12-08")).toHaveTextContent("20%")
      expect(screen.getByTestId("weather-day-2026-12-10")).toHaveTextContent("最高 20°")
      expect(screen.getByTestId("weather-day-rain-2026-12-10")).toHaveTextContent("80%")
    })

    it("1 日を通して同じ天気なら、マークは 1 つ", async () => {
      mockFetch({ weekCode: () => 3 })
      render(<WeatherDashboard />)
      await screen.findByRole("region", { name: "週間天気" })
      const day = screen.getByTestId("weather-day-2026-12-08")
      expect(within(day).getAllByRole("img")).toHaveLength(1)
      expect(within(day).getByRole("img", { name: "くもり" })).toBeInTheDocument()
    })

    it("午前と午後で天気が違う日は「のち」で 2 つ並べる", async () => {
      mockFetch({
        // あす: 午前は雨、午後は快晴
        weekCode: (day, hour) => (day === 1 ? (hour < 12 ? 63 : 0) : 3),
        weekProbability: (day, hour) => (day === 1 && hour < 12 ? 90 : 10),
      })
      render(<WeatherDashboard />)
      await screen.findByRole("region", { name: "週間天気" })
      const day = screen.getByTestId("weather-day-2026-12-08")
      expect(within(day).getByRole("img", { name: "雨のち快晴" })).toBeInTheDocument()
      expect(day.querySelectorAll("svg[data-weather-kind]")).toHaveLength(2)
      // ほかの日は 1 つのまま
      expect(screen.getByTestId("weather-day-2026-12-09").querySelectorAll("svg[data-weather-kind]")).toHaveLength(1)
    })

    it("あす以降のデータが無いときは、その旨を出す", async () => {
      mockFetch({ weekDays: 0 })
      render(<WeatherDashboard />)
      const weekly = await screen.findByRole("region", { name: "週間天気" })
      expect(weekly).toHaveTextContent("週間天気は まだ ありません")
      expect(within(weekly).queryAllByRole("listitem")).toHaveLength(0)
    })
  })

  it("最高・最低気温の並びに降水確率のタイルは出さない", async () => {
    mockFetch({ probability: () => 90 })
    render(<WeatherDashboard />)
    const panel = await screen.findByRole("region", { name: "きょうの天気" })
    await within(panel).findByText("最高")
    expect(within(panel).getByText("最低")).toBeInTheDocument()
    expect(within(panel).queryByText("降水確率")).not.toBeInTheDocument()
    expect(panel).not.toHaveTextContent("%")
  })

  it("天気の名前が長いときは、文字を小さくして 1 行に収める", async () => {
    mockFetch({ current: { temperature_2m: 9.4, weather_code: 2, is_day: 1 } })
    render(<WeatherDashboard />)
    const label = await screen.findByTestId("weather-now-label")
    expect(label).toHaveTextContent("晴れ時々くもり")
    expect(label.className).toContain("sm:text-2xl")
    expect(label.className).not.toContain("sm:text-4xl")
  })

  it("取得に失敗したら案内を出し、「もういちど」で取り直せる", async () => {
    const fetchMock = vi.fn<() => Promise<unknown>>(async () => {
      throw new Error("offline")
    })
    vi.stubGlobal("fetch", fetchMock)
    const user = userEvent.setup()
    render(<WeatherDashboard />)
    expect(await screen.findByRole("alert")).toHaveTextContent("天気を よみこめませんでした")
    // 日付は天気が取れなくても出る
    expect(screen.getByTestId("weather-date")).toHaveTextContent("12月7日")

    fetchMock.mockImplementation(async () => ({
      ok: true,
      status: 200,
      json: async () => makeWeatherResponse(),
    }))
    await user.click(screen.getByRole("button", { name: /もういちど/ }))
    expect(await screen.findByTestId("line-today")).toBeInTheDocument()
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("新しいキャッシュがあれば、通信せずにそれを出す", async () => {
    const cached = parseWeatherResponse(makeWeatherResponse(), "2026-12-07", NOW.getTime() - 60_000)
    localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(cached))
    const fetchMock = mockFetch()
    render(<WeatherDashboard />)
    expect(screen.getByTestId("line-today")).toBeInTheDocument()
    expect(screen.getByTestId("weather-updated")).toHaveTextContent("7:29 更新")
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("古いキャッシュはまず表示し、裏で取り直す", async () => {
    const cached = parseWeatherResponse(
      makeWeatherResponse(),
      "2026-12-07",
      NOW.getTime() - 60 * 60_000
    )
    localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(cached))
    const fetchMock = mockFetch()
    render(<WeatherDashboard />)
    expect(screen.getByTestId("weather-updated")).toHaveTextContent("6:30 更新")
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByTestId("weather-updated")).toHaveTextContent("7:30 更新"))
  })

  it("前の日のキャッシュは使わない", async () => {
    const cached = parseWeatherResponse(
      makeWeatherResponse({ today: "2026-12-06", yesterday: "2026-12-05" }),
      "2026-12-06",
      NOW.getTime() - 60_000
    )
    localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(cached))
    const fetchMock = mockFetch()
    render(<WeatherDashboard />)
    expect(screen.queryByTestId("line-today")).not.toBeInTheDocument()
    await screen.findByTestId("line-today")
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
