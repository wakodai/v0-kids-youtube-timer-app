import { describe, expect, it, vi } from "vitest"
import {
  type HourlyPoint,
  WEATHER_CACHE_KEY,
  WEATHER_LOCATION,
  buildWeatherUrl,
  fetchWeather,
  isWetCode,
  loadCachedWeather,
  parseWeatherResponse,
  representativeCode,
  saveCachedWeather,
  summarizeBlocks,
  weatherKind,
  weatherLabel,
} from "./weather"
import { makeWeatherResponse } from "./weather.fixture"

const TODAY = "2026-12-07"

function memoryStorage(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  }
}

describe("buildWeatherUrl", () => {
  it("知立市内幸町の座標で、きのう・きょう・あすから 7 日分を日本時間で要求する", () => {
    const url = new URL(buildWeatherUrl())
    expect(url.origin + url.pathname).toBe("https://api.open-meteo.com/v1/forecast")
    expect(url.searchParams.get("latitude")).toBe(String(WEATHER_LOCATION.latitude))
    expect(url.searchParams.get("longitude")).toBe(String(WEATHER_LOCATION.longitude))
    expect(url.searchParams.get("timezone")).toBe("Asia/Tokyo")
    expect(url.searchParams.get("past_days")).toBe("1")
    expect(url.searchParams.get("forecast_days")).toBe("8")
    expect(url.searchParams.get("daily")).toContain("weather_code")
    expect(url.searchParams.get("daily")).toContain("precipitation_probability_max")
    expect(url.searchParams.get("hourly")).toContain("temperature_2m")
    expect(url.searchParams.get("hourly")).toContain("weather_code")
    expect(url.searchParams.get("hourly")).toContain("precipitation_probability")
  })
})

describe("天気コードの変換", () => {
  it.each([
    [0, "clear", "快晴"],
    [1, "clear", "晴れ"],
    [2, "partly", "晴れ時々くもり"],
    [3, "cloudy", "くもり"],
    [45, "fog", "きり"],
    [53, "drizzle", "小雨"],
    [61, "rain", "雨"],
    [65, "rain", "大雨"],
    [73, "snow", "雪"],
    [80, "rain", "にわか雨"],
    [86, "snow", "にわか雪"],
    [95, "thunder", "雷雨"],
  ])("コード %i → %s / %s", (code, kind, label) => {
    expect(weatherKind(code)).toBe(kind)
    expect(weatherLabel(code)).toBe(label)
  })

  it("値が無いときは unknown / —", () => {
    expect(weatherKind(null)).toBe("unknown")
    expect(weatherKind(undefined)).toBe("unknown")
    expect(weatherLabel(null)).toBe("—")
  })
})

describe("parseWeatherResponse", () => {
  it("きょうときのうに分け、24 時間ぶんの値を持つ", () => {
    const data = parseWeatherResponse(makeWeatherResponse(), TODAY, 1234)
    expect(data.fetchedAt).toBe(1234)
    expect(data.today.date).toBe("2026-12-07")
    expect(data.yesterday?.date).toBe("2026-12-06")
    expect(data.today.hours).toHaveLength(24)
    expect(data.yesterday?.hours).toHaveLength(24)
    expect(data.today.hours[14]).toMatchObject({ hour: 14, temperature: 17, weatherCode: 1, isDay: true })
    expect(data.today.hours[2]).toMatchObject({ hour: 2, temperature: 3, isDay: false })
    expect(data.yesterday?.hours[14].temperature).toBe(15)
  })

  it("最高・最低は daily の値を使う", () => {
    const data = parseWeatherResponse(makeWeatherResponse(), TODAY, 0)
    expect(data.today.temperatureMax).toBe(17)
    expect(data.today.temperatureMin).toBe(3)
    expect(data.yesterday?.temperatureMax).toBe(15)
    expect(data.yesterday?.temperatureMin).toBe(1)
  })

  it("daily が無ければ時間ごとの値から最高・最低を出す", () => {
    const data = parseWeatherResponse(makeWeatherResponse({ omitDaily: true }), TODAY, 0)
    expect(data.today.temperatureMax).toBe(17)
    expect(data.today.temperatureMin).toBe(3)
  })

  it("いまの天気を取り出す", () => {
    const data = parseWeatherResponse(makeWeatherResponse(), TODAY, 0)
    expect(data.current).toEqual({ temperature: 9.4, weatherCode: 3, isDay: true })
  })

  it("current が無くても壊れない", () => {
    const data = parseWeatherResponse(makeWeatherResponse({ current: null }), TODAY, 0)
    expect(data.current).toBeNull()
  })

  it("きょうのデータが無ければ例外を投げる", () => {
    expect(() => parseWeatherResponse(makeWeatherResponse(), "2026-12-25", 0)).toThrow()
    expect(() => parseWeatherResponse({}, TODAY, 0)).toThrow()
    expect(() => parseWeatherResponse(null, TODAY, 0)).toThrow()
  })

  it("きのうのデータが無いときは yesterday が null", () => {
    const json = makeWeatherResponse()
    // きょうの分だけ残す
    const keep = json.hourly.time.map((t) => t.startsWith(TODAY))
    const only = <T,>(values: T[]) => values.filter((_, i) => keep[i])
    const data = parseWeatherResponse(
      {
        ...json,
        hourly: {
          time: only(json.hourly.time),
          temperature_2m: only(json.hourly.temperature_2m),
          weather_code: only(json.hourly.weather_code),
          precipitation_probability: only(json.hourly.precipitation_probability),
          is_day: only(json.hourly.is_day),
        },
      },
      TODAY,
      0
    )
    expect(data.yesterday).toBeNull()
    expect(data.today.hours[14].temperature).toBe(17)
  })

  it("欠けている値は null として扱う", () => {
    const json = makeWeatherResponse()
    const temps: (number | null)[] = [...json.hourly.temperature_2m]
    temps[24 + 10] = null
    const data = parseWeatherResponse(
      { ...json, hourly: { ...json.hourly, temperature_2m: temps } },
      TODAY,
      0
    )
    expect(data.today.hours[10].temperature).toBeNull()
    expect(data.today.hours[11].temperature).not.toBeNull()
  })
})

describe("representativeCode", () => {
  // [天気コード, 降水確率] を 6 時から 1 時間ごとに並べる
  const from6 = (...slots: [number, number | null][]): HourlyPoint[] =>
    slots.map(([weatherCode, precipitationProbability], i) => ({
      hour: 6 + i,
      temperature: 10,
      weatherCode,
      precipitationProbability,
      isDay: true,
    }))

  it("いちばん長く続く天気を返す", () => {
    const hours = from6([1, 0], [1, 0], [1, 0], [1, 0], [3, 0], [3, 0])
    expect(representativeCode(hours, 6, 12)).toBe(1)
  })

  it("同じ長さなら、くもっているほうを返す", () => {
    const hours = from6([1, 0], [1, 0], [1, 0], [3, 0], [3, 0], [3, 0])
    expect(representativeCode(hours, 6, 12)).toBe(3)
  })

  it("降水確率の高い雨が 2 時間以上あれば、その中でいちばん強い雨を返す", () => {
    const hours = from6([1, 10], [51, 85], [63, 66], [0, 30], [0, 10], [0, 0])
    expect(representativeCode(hours, 6, 12)).toBe(63)
  })

  it("雨が 1 時間だけなら、ほかの天気を返す", () => {
    const hours = from6([61, 90], [3, 40], [3, 30], [3, 20], [2, 10], [2, 10])
    expect(representativeCode(hours, 6, 12)).toBe(3)
  })

  it("降水確率の低い雨のコードは雨と数えず、くもりとして扱う", () => {
    // 予報モデルは 0.1mm でも「小雨」を出す。確率 25% が続いても雨のマークにはしない
    const hours = from6([51, 25], [51, 25], [51, 25], [51, 24], [1, 19], [0, 16])
    expect(representativeCode(hours, 6, 12)).toBe(3)
  })

  it("降水確率が分からない雨のコードは雨と数える", () => {
    const hours = from6([61, null], [61, null], [1, null], [1, null], [1, null], [1, null])
    expect(representativeCode(hours, 6, 12)).toBe(61)
  })

  it("指定した時間帯だけを見る", () => {
    const hours = from6(
      [63, 90], [63, 90], [63, 90], [63, 90], [63, 90], [63, 90], // 6〜11 時
      [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0] // 12〜17 時
    )
    expect(representativeCode(hours, 6, 12)).toBe(63)
    expect(representativeCode(hours, 12, 18)).toBe(0)
  })

  it("値が無ければ null", () => {
    expect(representativeCode([], 6, 12)).toBeNull()
    const hours = from6([1, 0]).map((h) => ({ ...h, weatherCode: null }))
    expect(representativeCode(hours, 6, 12)).toBeNull()
  })

  it("isWetCode は雨・雪・雷だけ true", () => {
    expect([51, 61, 73, 80, 86, 95].every((c) => isWetCode(c))).toBe(true)
    expect([0, 1, 2, 3, 45, null].some((c) => isWetCode(c))).toBe(false)
  })
})

describe("週間天気 (parseWeatherResponse の week)", () => {
  it("あすから 7 日ぶんを日付順に返し、きょうは含めない", () => {
    const data = parseWeatherResponse(makeWeatherResponse(), TODAY, 0)
    expect(data.week.map((d) => d.date)).toEqual([
      "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14",
    ])
  })

  it("最高・最低気温と降水確率を持つ", () => {
    const data = parseWeatherResponse(
      makeWeatherResponse({ weekProbability: (day, hour) => (day === 2 && hour === 15 ? 80 : 20) }),
      TODAY,
      0
    )
    expect(data.week[0]).toMatchObject({ temperatureMax: 18, temperatureMin: 4, precipitationProbability: 20 })
    expect(data.week[1]).toMatchObject({ temperatureMax: 19, temperatureMin: 5, precipitationProbability: 80 })
    expect(data.week[6]).toMatchObject({ temperatureMax: 24, temperatureMin: 10 })
  })

  it("午前と午後の天気を別々に決める", () => {
    const data = parseWeatherResponse(
      makeWeatherResponse({
        // あす: 午前は雨、午後は晴れ
        weekCode: (day, hour) => (day === 1 ? (hour < 12 ? 63 : 0) : 3),
        weekProbability: (day, hour) => (day === 1 && hour < 12 ? 90 : 10),
      }),
      TODAY,
      0
    )
    expect(data.week[0]).toMatchObject({ morningCode: 63, afternoonCode: 0 })
    expect(data.week[1]).toMatchObject({ morningCode: 3, afternoonCode: 3 })
  })

  it("夜だけの弱い雨では、雨の日にしない (1 日単位のコードに引きずられない)", () => {
    const data = parseWeatherResponse(
      makeWeatherResponse({
        weekCode: (day, hour) => (day === 1 && hour >= 22 ? 51 : 1),
        weekProbability: (day, hour) => (day === 1 && hour >= 22 ? 60 : 0),
      }),
      TODAY,
      0
    )
    expect(data.week[0]).toMatchObject({ morningCode: 1, afternoonCode: 1, precipitationProbability: 60 })
  })

  it("あす以降のデータが無ければ空", () => {
    const data = parseWeatherResponse(makeWeatherResponse({ weekDays: 0 }), TODAY, 0)
    expect(data.week).toEqual([])
  })

  it("8 日以上あっても 7 日までにする", () => {
    const data = parseWeatherResponse(makeWeatherResponse({ weekDays: 10 }), TODAY, 0)
    expect(data.week).toHaveLength(7)
  })
})

describe("summarizeBlocks", () => {
  it("3 時間ごとに、いちばん崩れた天気と最大の降水確率をまとめる", () => {
    const data = parseWeatherResponse(
      makeWeatherResponse({
        // 10 時台だけ雨、降水確率は 11 時台が最大
        code: (h) => (h === 10 ? 63 : 1),
        probability: (h) => (h === 11 ? 90 : 20),
      }),
      TODAY,
      0
    )
    const blocks = summarizeBlocks(data.today)
    expect(blocks.map((b) => b.startHour)).toEqual([6, 9, 12, 15, 18, 21])
    const nine = blocks[1]
    expect(nine.weatherCode).toBe(63)
    expect(nine.precipitationProbability).toBe(90)
    // 気温はブロックの最初の時刻のもの
    expect(nine.temperature).toBe(data.today.hours[9].temperature)
    expect(nine.isDay).toBe(true)
    expect(blocks[0].weatherCode).toBe(1)
    expect(blocks[5].isDay).toBe(false)
  })
})

describe("キャッシュ", () => {
  it("保存したものを同じ日なら読み出せる", () => {
    const storage = memoryStorage()
    const data = parseWeatherResponse(makeWeatherResponse(), TODAY, 42)
    saveCachedWeather(data, storage)
    expect(loadCachedWeather(TODAY, storage)).toEqual(data)
  })

  it("日付が変わっていたら使わない", () => {
    const storage = memoryStorage()
    saveCachedWeather(parseWeatherResponse(makeWeatherResponse(), TODAY, 42), storage)
    expect(loadCachedWeather("2026-12-08", storage)).toBeNull()
  })

  it("壊れたデータや空のときは null", () => {
    expect(loadCachedWeather(TODAY, memoryStorage())).toBeNull()
    expect(loadCachedWeather(TODAY, memoryStorage({ [WEATHER_CACHE_KEY]: "{not json" }))).toBeNull()
    expect(loadCachedWeather(TODAY, memoryStorage({ [WEATHER_CACHE_KEY]: '{"today":{"date":"2026-12-07"}}' }))).toBeNull()
    // 週間天気を持たない古い形のキャッシュも使わない
    const { week: _week, ...old } = parseWeatherResponse(makeWeatherResponse(), TODAY, 42)
    void _week
    expect(loadCachedWeather(TODAY, memoryStorage({ [WEATHER_CACHE_KEY]: JSON.stringify(old) }))).toBeNull()
    expect(loadCachedWeather(TODAY, null)).toBeNull()
  })

  it("ストレージが無くても保存で例外を投げない", () => {
    const data = parseWeatherResponse(makeWeatherResponse(), TODAY, 42)
    expect(() => saveCachedWeather(data, null)).not.toThrow()
  })
})

describe("fetchWeather", () => {
  it("取得して整形する", async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, status: 200, json: async () => makeWeatherResponse() }))
    const data = await fetchWeather(TODAY, fetchImpl as unknown as typeof fetch)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(String((fetchImpl.mock.calls[0] as unknown[])[0])).toContain("api.open-meteo.com")
    expect(data.today.temperatureMax).toBe(17)
  })

  it("HTTP エラーは例外にする", async () => {
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) }))
    await expect(fetchWeather(TODAY, fetchImpl as unknown as typeof fetch)).rejects.toThrow("500")
  })
})
