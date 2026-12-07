import { describe, expect, it, vi } from "vitest"
import {
  WEATHER_CACHE_KEY,
  WEATHER_LOCATION,
  buildWeatherUrl,
  fetchWeather,
  loadCachedWeather,
  maxPrecipitationFrom,
  parseWeatherResponse,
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
  it("知立市内幸町の座標で、きのうときょうの 2 日分を日本時間で要求する", () => {
    const url = new URL(buildWeatherUrl())
    expect(url.origin + url.pathname).toBe("https://api.open-meteo.com/v1/forecast")
    expect(url.searchParams.get("latitude")).toBe(String(WEATHER_LOCATION.latitude))
    expect(url.searchParams.get("longitude")).toBe(String(WEATHER_LOCATION.longitude))
    expect(url.searchParams.get("timezone")).toBe("Asia/Tokyo")
    expect(url.searchParams.get("past_days")).toBe("1")
    expect(url.searchParams.get("forecast_days")).toBe("1")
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

describe("maxPrecipitationFrom", () => {
  it("指定した時刻以降の最大の降水確率を返す", () => {
    const data = parseWeatherResponse(
      makeWeatherResponse({ probability: (h) => (h === 5 ? 100 : h === 20 ? 70 : 10) }),
      TODAY,
      0
    )
    expect(maxPrecipitationFrom(data.today, 0)).toBe(100)
    expect(maxPrecipitationFrom(data.today, 7)).toBe(70)
    expect(maxPrecipitationFrom(data.today, 21)).toBe(10)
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
