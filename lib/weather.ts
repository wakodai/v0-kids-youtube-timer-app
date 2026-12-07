// 天気データ (Open-Meteo) の取得・整形。
// API キー不要で CORS も許可されているので、静的サイトのブラウザから直接呼べる。
// https://open-meteo.com/ (CC BY 4.0)

export const WEATHER_LOCATION = {
  name: "知立市内幸町",
  latitude: 35.0038,
  longitude: 137.0465,
} as const

/** この時間が経ったら取り直す */
export const WEATHER_REFRESH_MS = 15 * 60 * 1000
/** 失敗したあと、次に試すまでの最短間隔 */
export const WEATHER_RETRY_MS = 2 * 60 * 1000

export const WEATHER_CACHE_KEY = "weather-cache-v2"

/** 週間天気に出す日数 (あす以降) */
export const WEEK_DAYS = 7

export type WeatherKind =
  | "clear"
  | "partly"
  | "cloudy"
  | "fog"
  | "drizzle"
  | "rain"
  | "snow"
  | "thunder"
  | "unknown"

export interface HourlyPoint {
  /** 0–23 */
  hour: number
  temperature: number | null
  weatherCode: number | null
  /** 降水確率 (%) */
  precipitationProbability: number | null
  isDay: boolean
}

export interface DayWeather {
  /** "YYYY-MM-DD" */
  date: string
  /** 0 時〜23 時 (欠けている時刻は値が null) */
  hours: HourlyPoint[]
  temperatureMax: number | null
  temperatureMin: number | null
}

export interface CurrentWeather {
  temperature: number | null
  weatherCode: number | null
  isDay: boolean
}

/** 週間天気の 1 日ぶん */
export interface DailyForecast {
  /** "YYYY-MM-DD" */
  date: string
  /** 午前 (6〜11 時台) を代表する天気コード */
  morningCode: number | null
  /** 午後 (12〜17 時台) を代表する天気コード */
  afternoonCode: number | null
  temperatureMax: number | null
  temperatureMin: number | null
  /** その日の最大の降水確率 (%) */
  precipitationProbability: number | null
}

export interface WeatherData {
  today: DayWeather
  yesterday: DayWeather | null
  /** あす以降の週間天気 (日付順、最大 WEEK_DAYS 日) */
  week: DailyForecast[]
  current: CurrentWeather | null
  /** 取得した時刻 (epoch ms) */
  fetchedAt: number
}

export function buildWeatherUrl(
  location: { latitude: number; longitude: number } = WEATHER_LOCATION
): string {
  const params = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    hourly: "temperature_2m,weather_code,precipitation_probability,is_day",
    daily: "temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max",
    current: "temperature_2m,weather_code,is_day",
    timezone: "Asia/Tokyo",
    // きのう (グラフの破線用) + きょう + 週間天気の 7 日
    past_days: "1",
    forecast_days: String(1 + WEEK_DAYS),
  })
  return `https://api.open-meteo.com/v1/forecast?${params.toString()}`
}

/** WMO 天気コード → アイコンの種類 */
export function weatherKind(code: number | null | undefined): WeatherKind {
  if (code === null || code === undefined || Number.isNaN(code)) return "unknown"
  if (code <= 1) return "clear"
  if (code === 2) return "partly"
  if (code === 3) return "cloudy"
  if (code === 45 || code === 48) return "fog"
  if (code >= 51 && code <= 57) return "drizzle"
  if (code >= 61 && code <= 67) return "rain"
  if (code >= 71 && code <= 77) return "snow"
  if (code >= 80 && code <= 82) return "rain"
  if (code === 85 || code === 86) return "snow"
  if (code >= 95) return "thunder"
  return "unknown"
}

/** WMO 天気コード → 日本語の天気 */
export function weatherLabel(code: number | null | undefined): string {
  if (code === null || code === undefined || Number.isNaN(code)) return "—"
  if (code === 0) return "快晴"
  if (code === 1) return "晴れ"
  if (code === 2) return "晴れ時々くもり"
  if (code === 3) return "くもり"
  if (code === 45 || code === 48) return "きり"
  if (code >= 51 && code <= 57) return "小雨"
  if (code === 65 || code === 67) return "大雨"
  if (code >= 61 && code <= 66) return "雨"
  if (code >= 71 && code <= 77) return "雪"
  if (code === 82) return "はげしいにわか雨"
  if (code === 80 || code === 81) return "にわか雨"
  if (code === 85 || code === 86) return "にわか雪"
  if (code >= 95) return "雷雨"
  return "—"
}

/** 雨・雪など、降るものの天気コードか */
export function isWetCode(code: number | null | undefined): boolean {
  const kind = weatherKind(code)
  return kind === "drizzle" || kind === "rain" || kind === "snow" || kind === "thunder"
}

export const MORNING_HOURS = [6, 12] as const
export const AFTERNOON_HOURS = [12, 18] as const
/** この降水確率 (%) に届かない雨のコードは、降るとは数えない */
const WET_PROBABILITY = 50
/** 半日のうち、これだけの時間降るなら雨・雪の日として扱う */
const WET_HOURS = 2
// 降らない天気の、くもっている順
const DRY_ORDER: WeatherKind[] = ["clear", "partly", "fog", "cloudy"]

/**
 * ある時間帯 (fromHour 以上 toHour 未満) を代表する天気コードを決める。
 *
 * 予報モデルは 0.1mm でも降ると「小雨」のコードを出すので、1 日でいちばん崩れたコードを
 * そのまま使うと、ほとんどの日が雨のマークになってしまう。そこで:
 * - 雨・雪のコードで、かつ降水確率が 50% 以上の時間が 2 時間以上あれば、その中でいちばん強いもの
 * - そうでなければ、いちばん長く続く天気 (確率の低い雨のコードは「くもり」に数える)
 */
export function representativeCode(
  hours: HourlyPoint[],
  fromHour: number,
  toHour: number
): number | null {
  const slots = hours.filter((h) => h.hour >= fromHour && h.hour < toHour && h.weatherCode !== null)
  if (slots.length === 0) return null

  const wet = slots.filter(
    (h) =>
      isWetCode(h.weatherCode) &&
      (h.precipitationProbability === null || h.precipitationProbability >= WET_PROBABILITY)
  )
  if (wet.length >= WET_HOURS) return Math.max(...wet.map((h) => h.weatherCode as number))

  // 降らない天気の中で、いちばん多いもの。同数ならくもっているほうを選ぶ
  const counts = new Map<WeatherKind, { count: number; code: number }>()
  for (const slot of slots) {
    const code = isWetCode(slot.weatherCode) ? 3 : (slot.weatherCode as number)
    const kind = weatherKind(code)
    const entry = counts.get(kind)
    if (entry) {
      entry.count += 1
      entry.code = Math.max(entry.code, code)
    } else {
      counts.set(kind, { count: 1, code })
    }
  }
  let best: { kind: WeatherKind; count: number; code: number } | null = null
  for (const [kind, entry] of counts) {
    if (
      best === null ||
      entry.count > best.count ||
      (entry.count === best.count && DRY_ORDER.indexOf(kind) > DRY_ORDER.indexOf(best.kind))
    ) {
      best = { kind, ...entry }
    }
  }
  return best ? best.code : null
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null
}

function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function emptyDay(date: string): DayWeather {
  return {
    date,
    hours: Array.from({ length: 24 }, (_, hour) => ({
      hour,
      temperature: null,
      weatherCode: null,
      precipitationProbability: null,
      // 値が来なかった時刻は、ざっくり 6〜17 時を昼として扱う
      isDay: hour >= 6 && hour < 18,
    })),
    temperatureMax: null,
    temperatureMin: null,
  }
}

function extremes(day: DayWeather): { max: number | null; min: number | null } {
  const temps = day.hours.map((h) => h.temperature).filter((t): t is number => t !== null)
  if (temps.length === 0) return { max: null, min: null }
  return { max: Math.max(...temps), min: Math.min(...temps) }
}

/**
 * Open-Meteo の応答を「きょう」「きのう」に分けて整形する。
 * きょうのデータが 1 つも無ければ例外を投げる。
 */
export function parseWeatherResponse(
  json: unknown,
  todayKey: string,
  fetchedAt: number
): WeatherData {
  const root = (json ?? {}) as Record<string, unknown>
  const hourly = (root.hourly ?? {}) as Record<string, unknown>
  const times = arr(hourly.time)
  const temps = arr(hourly.temperature_2m)
  const codes = arr(hourly.weather_code)
  const probs = arr(hourly.precipitation_probability)
  const isDay = arr(hourly.is_day)

  const days = new Map<string, DayWeather>()
  times.forEach((t, i) => {
    if (typeof t !== "string" || t.length < 13) return
    const date = t.slice(0, 10)
    const hour = Number(t.slice(11, 13))
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) return
    let day = days.get(date)
    if (!day) {
      day = emptyDay(date)
      days.set(date, day)
    }
    const fallback = day.hours[hour].isDay
    day.hours[hour] = {
      hour,
      temperature: num(temps[i]),
      weatherCode: num(codes[i]),
      precipitationProbability: num(probs[i]),
      isDay: num(isDay[i]) === null ? fallback : isDay[i] === 1,
    }
  })

  const today = days.get(todayKey)
  if (!today || today.hours.every((h) => h.temperature === null)) {
    throw new Error("weather: no data for today")
  }
  // きょうより前で、いちばん新しい日を「きのう」とする
  const yesterdayKey = [...days.keys()].filter((d) => d < todayKey).sort().pop()
  const yesterday = yesterdayKey ? (days.get(yesterdayKey) ?? null) : null

  const daily = (root.daily ?? {}) as Record<string, unknown>
  const dailyTimes = arr(daily.time)
  const dailyMax = arr(daily.temperature_2m_max)
  const dailyMin = arr(daily.temperature_2m_min)
  const dailyCode = arr(daily.weather_code)
  const dailyProb = arr(daily.precipitation_probability_max)
  for (const day of [...days.values()]) {
    const idx = dailyTimes.indexOf(day.date)
    const fromHourly = extremes(day)
    day.temperatureMax = (idx >= 0 ? num(dailyMax[idx]) : null) ?? fromHourly.max
    day.temperatureMin = (idx >= 0 ? num(dailyMin[idx]) : null) ?? fromHourly.min
  }

  // あす以降を週間天気にする
  const week: DailyForecast[] = [...days.keys()]
    .filter((d) => d > todayKey)
    .sort()
    .slice(0, WEEK_DAYS)
    .map((date) => {
      const day = days.get(date) as DayWeather
      const idx = dailyTimes.indexOf(date)
      // 時間ごとの値が無い日は、1 日単位のコードで代用する
      const fallbackCode = idx >= 0 ? num(dailyCode[idx]) : null
      const probs = day.hours
        .map((h) => h.precipitationProbability)
        .filter((p): p is number => p !== null)
      return {
        date,
        morningCode: representativeCode(day.hours, ...MORNING_HOURS) ?? fallbackCode,
        afternoonCode: representativeCode(day.hours, ...AFTERNOON_HOURS) ?? fallbackCode,
        temperatureMax: day.temperatureMax,
        temperatureMin: day.temperatureMin,
        precipitationProbability:
          (idx >= 0 ? num(dailyProb[idx]) : null) ?? (probs.length ? Math.max(...probs) : null),
      }
    })

  const cur = root.current as Record<string, unknown> | undefined
  const current: CurrentWeather | null = cur
    ? {
        temperature: num(cur.temperature_2m),
        weatherCode: num(cur.weather_code),
        isDay: cur.is_day !== 0,
      }
    : null

  return { today, yesterday, week, current, fetchedAt }
}

export interface WeatherBlock {
  /** ブロックの開始時刻 (例: 9 → 9〜11 時台) */
  startHour: number
  /** 開始時刻の気温 */
  temperature: number | null
  /** ブロック内でいちばん崩れた天気 (雨を見落とさないため) */
  weatherCode: number | null
  /** ブロック内の最大の降水確率 */
  precipitationProbability: number | null
  isDay: boolean
}

export const BLOCK_START_HOURS = [6, 9, 12, 15, 18, 21] as const
export const BLOCK_SPAN_HOURS = 3

/** 3 時間ごとの「天気の推移」を作る */
export function summarizeBlocks(
  day: DayWeather,
  startHours: readonly number[] = BLOCK_START_HOURS,
  span: number = BLOCK_SPAN_HOURS
): WeatherBlock[] {
  return startHours.map((startHour) => {
    const hours = day.hours.filter((h) => h.hour >= startHour && h.hour < startHour + span)
    const codes = hours.map((h) => h.weatherCode).filter((c): c is number => c !== null)
    const probs = hours
      .map((h) => h.precipitationProbability)
      .filter((p): p is number => p !== null)
    const first = day.hours[startHour]
    return {
      startHour,
      temperature: first?.temperature ?? null,
      weatherCode: codes.length ? Math.max(...codes) : null,
      precipitationProbability: probs.length ? Math.max(...probs) : null,
      isDay: first?.isDay ?? true,
    }
  })
}

function defaultStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage
  } catch {
    return null
  }
}

/** きょうの分のキャッシュだけを返す (日付が変わっていたら null) */
export function loadCachedWeather(
  todayKey: string,
  storage: Pick<Storage, "getItem"> | null = defaultStorage()
): WeatherData | null {
  if (!storage) return null
  try {
    const raw = storage.getItem(WEATHER_CACHE_KEY)
    if (!raw) return null
    const data = JSON.parse(raw) as WeatherData
    if (
      !data ||
      typeof data.fetchedAt !== "number" ||
      data.today?.date !== todayKey ||
      !Array.isArray(data.today.hours) ||
      data.today.hours.length !== 24 ||
      !Array.isArray(data.week)
    ) {
      return null
    }
    if (data.yesterday && (!Array.isArray(data.yesterday.hours) || data.yesterday.hours.length !== 24)) {
      return null
    }
    return data
  } catch {
    return null
  }
}

export function saveCachedWeather(
  data: WeatherData,
  storage: Pick<Storage, "setItem"> | null = defaultStorage()
) {
  if (!storage) return
  try {
    storage.setItem(WEATHER_CACHE_KEY, JSON.stringify(data))
  } catch {
    // ignore
  }
}

export async function fetchWeather(
  todayKey: string,
  fetchImpl: typeof fetch = fetch
): Promise<WeatherData> {
  const res = await fetchImpl(buildWeatherUrl(), { cache: "no-store" })
  if (!res.ok) throw new Error(`weather: HTTP ${res.status}`)
  return parseWeatherResponse(await res.json(), todayKey, Date.now())
}
