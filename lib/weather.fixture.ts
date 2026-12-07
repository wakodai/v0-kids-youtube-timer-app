// テスト用: Open-Meteo の応答と同じ形のデータを作る。

export interface WeatherFixtureOptions {
  today?: string
  yesterday?: string
  /** 時刻 → 天気コード (きょう)。既定は 1 (晴れ) */
  code?: (hour: number) => number
  /** 時刻 → 降水確率 (きょう)。既定は 10 */
  probability?: (hour: number) => number
  current?: { temperature_2m: number; weather_code: number; is_day: number } | null
  /** daily を含めない (時間ごとの値から最高・最低を出す経路の確認用) */
  omitDaily?: boolean
}

/** きょう: 最高 17.0 (14時) / 最低 3.0 (2時)。きのうは全体に 2 度低い */
export function fixtureTemperature(hour: number, offset = 0): number {
  const value = 10 + offset + 7 * Math.sin(((hour - 8) / 24) * 2 * Math.PI)
  return Math.round(value * 10) / 10
}

export function makeWeatherResponse(options: WeatherFixtureOptions = {}) {
  const {
    today = "2026-12-07",
    yesterday = "2026-12-06",
    code = () => 1,
    probability = () => 10,
    current = { temperature_2m: 9.4, weather_code: 3, is_day: 1 },
    omitDaily = false,
  } = options

  const time: string[] = []
  const temperature: number[] = []
  const weatherCode: number[] = []
  const precipitation: number[] = []
  const isDay: number[] = []
  for (const [date, offset, isToday] of [
    [yesterday, -2, false],
    [today, 0, true],
  ] as const) {
    for (let hour = 0; hour < 24; hour++) {
      time.push(`${date}T${String(hour).padStart(2, "0")}:00`)
      temperature.push(fixtureTemperature(hour, offset))
      weatherCode.push(isToday ? code(hour) : 3)
      precipitation.push(isToday ? probability(hour) : 0)
      isDay.push(hour >= 7 && hour < 17 ? 1 : 0)
    }
  }

  return {
    latitude: 35,
    longitude: 137.0625,
    timezone: "Asia/Tokyo",
    ...(current ? { current: { time: `${today}T07:30`, interval: 900, ...current } } : {}),
    hourly: {
      time,
      temperature_2m: temperature,
      weather_code: weatherCode,
      precipitation_probability: precipitation,
      is_day: isDay,
    },
    ...(omitDaily
      ? {}
      : {
          daily: {
            time: [yesterday, today],
            temperature_2m_max: [15, 17],
            temperature_2m_min: [1, 3],
          },
        }),
  }
}
