import { describe, expect, it } from "vitest"
import {
  SCREENSAVER_IDLE_MS,
  defaultTabFor,
  formatClock,
  formatDateJa,
  isIdle,
  isWeekdayMorning,
  localDateKey,
  parseDateKey,
  weekdayJa,
} from "./schedule"

// 2026-12-07 は月曜日。日付はローカル時刻で作る (実行環境のタイムゾーンに依存させない)
const mon = (h: number, m = 0) => new Date(2026, 11, 7, h, m)
const fri = (h: number, m = 0) => new Date(2026, 11, 11, h, m)
const sat = (h: number, m = 0) => new Date(2026, 11, 5, h, m)
const sun = (h: number, m = 0) => new Date(2026, 11, 6, h, m)

describe("isWeekdayMorning", () => {
  it("平日の 5:00〜8:59 は朝", () => {
    expect(isWeekdayMorning(mon(5, 0))).toBe(true)
    expect(isWeekdayMorning(mon(7, 30))).toBe(true)
    expect(isWeekdayMorning(mon(8, 59))).toBe(true)
    expect(isWeekdayMorning(fri(6, 0))).toBe(true)
  })

  it("平日でも 5:00 より前と 9:00 以降は朝ではない", () => {
    expect(isWeekdayMorning(mon(4, 59))).toBe(false)
    expect(isWeekdayMorning(mon(9, 0))).toBe(false)
    expect(isWeekdayMorning(mon(15, 0))).toBe(false)
    expect(isWeekdayMorning(mon(0, 0))).toBe(false)
  })

  it("土日は朝でも対象外", () => {
    expect(isWeekdayMorning(sat(7, 0))).toBe(false)
    expect(isWeekdayMorning(sun(7, 0))).toBe(false)
  })
})

describe("defaultTabFor", () => {
  it("平日の朝は天気、それ以外はタイマー", () => {
    expect(defaultTabFor(mon(7, 0))).toBe("weather")
    expect(defaultTabFor(mon(16, 0))).toBe("timer")
    expect(defaultTabFor(sat(7, 0))).toBe("timer")
  })
})

describe("isIdle", () => {
  const base = mon(10).getTime()

  it("最後の操作から 30 分たつと放置とみなす", () => {
    expect(isIdle({ now: base + SCREENSAVER_IDLE_MS - 1, lastActivity: base, timerRunning: false })).toBe(false)
    expect(isIdle({ now: base + SCREENSAVER_IDLE_MS, lastActivity: base, timerRunning: false })).toBe(true)
  })

  it("タイマーが動いている間は放置とみなさない", () => {
    expect(isIdle({ now: base + SCREENSAVER_IDLE_MS * 3, lastActivity: base, timerRunning: true })).toBe(false)
  })

  it("しきい値を変えられる", () => {
    expect(isIdle({ now: base + 1000, lastActivity: base, timerRunning: false, idleMs: 1000 })).toBe(true)
  })
})

describe("日付と時刻の表示", () => {
  it("formatDateJa は 月日 を返す", () => {
    expect(formatDateJa(mon(7))).toBe("12月7日")
    expect(formatDateJa(new Date(2027, 0, 1, 0, 0))).toBe("1月1日")
  })

  it("weekdayJa は曜日 1 文字を返す", () => {
    expect(weekdayJa(mon(7))).toBe("月")
    expect(weekdayJa(sat(7))).toBe("土")
    expect(weekdayJa(sun(7))).toBe("日")
  })

  it("formatClock は 24 時間表記で、分だけ 0 埋めする", () => {
    expect(formatClock(mon(7, 5))).toBe("7:05")
    expect(formatClock(mon(0, 0))).toBe("0:00")
    expect(formatClock(mon(23, 59))).toBe("23:59")
  })

  it("parseDateKey は YYYY-MM-DD をその日の Date にする", () => {
    const date = parseDateKey("2026-12-12")
    expect(date).not.toBeNull()
    expect(localDateKey(date as Date)).toBe("2026-12-12")
    expect(weekdayJa(date as Date)).toBe("土")
    expect(parseDateKey("2026-12")).toBeNull()
    expect(parseDateKey("こわれた値")).toBeNull()
  })

  it("localDateKey はローカル日付の YYYY-MM-DD を返す", () => {
    expect(localDateKey(mon(0, 0))).toBe("2026-12-07")
    expect(localDateKey(mon(23, 59))).toBe("2026-12-07")
    expect(localDateKey(new Date(2027, 0, 5, 12, 0))).toBe("2027-01-05")
  })
})
