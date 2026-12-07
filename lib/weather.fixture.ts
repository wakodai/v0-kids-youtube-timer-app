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
  /** あす以降の日数。既定は 7 */
  weekDays?: number
  /** (あすを 1 とした日数, 時刻) → 天気コード。既定は 3 (くもり) */
  weekCode?: (day: number, hour: number) => number
  /** (あすを 1 とした日数, 時刻) → 降水確率。既定は 20 */
  weekProbability?: (day: number, hour: number) => number
}

/** きょう: 最高 17.0 (14時) / 最低 3.0 (2時)。きのうは全体に 2 度低い */
export function fixtureTemperature(hour: number, offset = 0): number {
  const value = 10 + offset + 7 * Math.sin(((hour - 8) / 24) * 2 * Math.PI)
  return Math.round(value * 10) / 10
}

/** "YYYY-MM-DD" の days 日後 */
export function addDays(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

export function makeWeatherResponse(options: WeatherFixtureOptions = {}) {
  const {
    today = "2026-12-07",
    yesterday = "2026-12-06",
    code = () => 1,
    probability = () => 10,
    current = { temperature_2m: 9.4, weather_code: 3, is_day: 1 },
    omitDaily = false,
    weekDays = 7,
    weekCode = () => 3,
    weekProbability = () => 20,
  } = options

  // あす以降は 1 日ごとに 1 度ずつ高くする (最高 18, 19, … / 最低 4, 5, …)
  const days: { date: string; offset: number; index: number }[] = [
    { date: yesterday, offset: -2, index: -1 },
    { date: today, offset: 0, index: 0 },
    ...Array.from({ length: weekDays }, (_, i) => ({
      date: addDays(today, i + 1),
      offset: i + 1,
      index: i + 1,
    })),
  ]

  const time: string[] = []
  const temperature: number[] = []
  const weatherCode: number[] = []
  const precipitation: number[] = []
  const isDay: number[] = []
  const daily = {
    time: [] as string[],
    temperature_2m_max: [] as number[],
    temperature_2m_min: [] as number[],
    weather_code: [] as number[],
    precipitation_probability_max: [] as number[],
  }

  for (const { date, offset, index } of days) {
    const codes: number[] = []
    const probs: number[] = []
    for (let hour = 0; hour < 24; hour++) {
      time.push(`${date}T${String(hour).padStart(2, "0")}:00`)
      temperature.push(fixtureTemperature(hour, offset))
      codes.push(index < 0 ? 3 : index === 0 ? code(hour) : weekCode(index, hour))
      probs.push(index < 0 ? 0 : index === 0 ? probability(hour) : weekProbability(index, hour))
      isDay.push(hour >= 7 && hour < 17 ? 1 : 0)
    }
    weatherCode.push(...codes)
    precipitation.push(...probs)
    daily.time.push(date)
    daily.temperature_2m_max.push(17 + offset)
    daily.temperature_2m_min.push(3 + offset)
    // 本物の API と同じく、1 日単位のコードは「いちばん崩れた天気」
    daily.weather_code.push(Math.max(...codes))
    daily.precipitation_probability_max.push(Math.max(...probs))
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
    ...(omitDaily ? {} : { daily }),
  }
}
