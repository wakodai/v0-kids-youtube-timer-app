import { describe, expect, it } from "vitest"
import { fireEvent, render, screen, within } from "@testing-library/react"
import {
  TemperatureChart,
  TemperatureLegend,
  computeYAxis,
  interpolate,
  linePath,
} from "./temperature-chart"

// きょう: 最低 4 (3時) / 最高 18 (14時)。きのうは全体に 2 度低い
const today = Array.from({ length: 24 }, (_, h) => (h <= 3 ? 7 - h : h <= 14 ? 4 + (h - 3) * (14 / 11) : 18 - (h - 14)))
  .map((v) => Math.round(v * 10) / 10)
const yesterday = today.map((v) => v - 2)

describe("computeYAxis", () => {
  it("目盛りはきりのいい数字で、すべての値を含む", () => {
    const axis = computeYAxis([10.9, 17], 400, [])
    expect(axis.min).toBeLessThanOrEqual(10.9)
    expect(axis.max).toBeGreaterThanOrEqual(17)
    expect(axis.ticks).toEqual([10, 12, 14, 16, 18])
  })

  it("幅が広いときは 5 度きざみにする", () => {
    const axis = computeYAxis([-3, 19], 400, [])
    expect(axis.ticks).toEqual([-5, 0, 5, 10, 15, 20])
  })

  it("ラベルを付ける値の上下に余白が足りなければ 1 目盛り広げる", () => {
    // 220px に 10〜18 度 → 1 度 27.5px。17.9 の上は 2.75px しか無いので広げる
    const axis = computeYAxis([10.5, 17.9], 220, [10.5, 17.9])
    expect(axis.max).toBe(20)
    expect(axis.min).toBe(8)
  })

  it("背の低いグラフでは目盛りを減らす", () => {
    const tall = computeYAxis([2, 19], 300, [4.5, 19])
    const short = computeYAxis([2, 19], 110, [4.5, 19])
    expect(short.ticks.length).toBeLessThanOrEqual(5)
    expect(short.ticks.length).toBeLessThan(tall.ticks.length + 1)
    expect(short.min).toBeLessThanOrEqual(2)
    expect(short.max).toBeGreaterThanOrEqual(19)
  })

  it("値が 1 つも無いときは既定の軸を返す", () => {
    expect(computeYAxis([], 200).ticks.length).toBeGreaterThan(1)
  })

  it("すべて同じ値でも幅 0 の軸にならない", () => {
    const axis = computeYAxis([10, 10], 300, [])
    expect(axis.max).toBeGreaterThan(axis.min)
  })
})

describe("linePath / interpolate", () => {
  const x = (h: number) => h * 10
  const y = (v: number) => 100 - v

  it("値をつないだ path を作る", () => {
    expect(linePath([1, 2, 3], x, y)).toBe("M0.0 99.0L10.0 98.0L20.0 97.0")
  })

  it("null のところで線を切る", () => {
    expect(linePath([1, null, 3, 4], x, y)).toBe("M0.0 99.0M20.0 97.0L30.0 96.0")
  })

  it("時刻の途中の値を直線でおぎなう", () => {
    expect(interpolate([10, 20], 0.5)).toBe(15)
    expect(interpolate([10, null], 0.5)).toBe(10)
    expect(interpolate([null, 20], 0.5)).toBeNull()
  })
})

describe("TemperatureChart", () => {
  it("きょうは実線、きのうは破線で描く", () => {
    render(<TemperatureChart today={today} yesterday={yesterday} nowHour={7.5} />)
    const todayLine = screen.getByTestId("line-today")
    const yesterdayLine = screen.getByTestId("line-yesterday")
    expect(todayLine).not.toHaveAttribute("stroke-dasharray")
    expect(yesterdayLine).toHaveAttribute("stroke-dasharray")
    expect(todayLine.getAttribute("d")).toMatch(/^M/)
    expect(yesterdayLine.getAttribute("d")).toMatch(/^M/)
  })

  it("きのうのデータが無ければ破線を描かない", () => {
    render(<TemperatureChart today={today} yesterday={null} />)
    expect(screen.getByTestId("line-today")).toBeInTheDocument()
    expect(screen.queryByTestId("line-yesterday")).not.toBeInTheDocument()
  })

  it("きょうの最高と最低にだけ数字を出す", () => {
    render(<TemperatureChart today={today} yesterday={yesterday} />)
    expect(within(screen.getByTestId("extreme-max")).getByText("18°")).toBeInTheDocument()
    expect(within(screen.getByTestId("extreme-min")).getByText("4°")).toBeInTheDocument()
  })

  it("nowHour があれば「いま」の印を出し、無ければ出さない", () => {
    const { unmount } = render(<TemperatureChart today={today} yesterday={yesterday} nowHour={7.5} />)
    expect(within(screen.getByTestId("now-marker")).getByText("いま")).toBeInTheDocument()
    unmount()
    render(<TemperatureChart today={today} yesterday={yesterday} />)
    expect(screen.queryByTestId("now-marker")).not.toBeInTheDocument()
  })

  it("矢印キーで時刻ごとの値 (きょう・きのう) を確認できる", () => {
    render(<TemperatureChart today={today} yesterday={yesterday} nowHour={14.2} />)
    expect(screen.queryByRole("status")).not.toBeInTheDocument()
    fireEvent.keyDown(screen.getByTestId("temperature-chart"), { key: "ArrowRight" })
    const tip = screen.getByRole("status")
    expect(tip).toHaveTextContent("14時")
    expect(tip).toHaveTextContent("18.0°")
    expect(tip).toHaveTextContent("16.0°")
    fireEvent.keyDown(screen.getByTestId("temperature-chart"), { key: "ArrowRight" })
    expect(screen.getByRole("status")).toHaveTextContent("15時")
    fireEvent.keyDown(screen.getByTestId("temperature-chart"), { key: "Escape" })
    expect(screen.queryByRole("status")).not.toBeInTheDocument()
  })

  it("グラフと同じ内容の表を持つ (読み上げ用)", () => {
    render(<TemperatureChart today={today} yesterday={yesterday} />)
    const table = screen.getByRole("table")
    expect(within(table).getAllByRole("row")).toHaveLength(25)
    expect(within(table).getByRole("columnheader", { name: "きのう" })).toBeInTheDocument()
  })

  it("氷点下はマイナス記号つきで表示する", () => {
    const cold = today.map((v) => v - 20)
    render(<TemperatureChart today={cold} yesterday={null} />)
    expect(within(screen.getByTestId("extreme-min")).getByText("−16°")).toBeInTheDocument()
  })
})

describe("TemperatureLegend", () => {
  it("きょう・きのうの凡例を出す", () => {
    render(<TemperatureLegend />)
    const legend = screen.getByRole("list", { name: "凡例" })
    expect(within(legend).getByText("きょう")).toBeInTheDocument()
    expect(within(legend).getByText("きのう")).toBeInTheDocument()
  })

  it("きのうが無ければ きょう だけ", () => {
    render(<TemperatureLegend showYesterday={false} />)
    expect(screen.queryByText("きのう")).not.toBeInTheDocument()
  })
})
