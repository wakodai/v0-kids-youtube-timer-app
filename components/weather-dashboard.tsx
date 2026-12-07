"use client"

import { memo } from "react"
import { ArrowDown, ArrowUp, ChevronRight, MapPin, RefreshCw, Umbrella } from "lucide-react"
import { Button } from "@/components/ui/button"
import { TemperatureChart, TemperatureLegend } from "@/components/temperature-chart"
import { WeatherIcon } from "@/components/weather-icon"
import { useNow } from "@/hooks/use-now"
import { useWeather } from "@/hooks/use-weather"
import { formatClock, formatDateJa, parseDateKey, weekdayJa } from "@/lib/schedule"
import { cn } from "@/lib/utils"
import {
  BLOCK_SPAN_HOURS,
  type DailyForecast,
  WEATHER_LOCATION,
  type WeatherData,
  type WeatherKind,
  summarizeBlocks,
  weatherKind,
  weatherLabel,
} from "@/lib/weather"

/** この降水確率 (%) 以上を、雨として目立たせる */
const RAINY_THRESHOLD = 50

// カードの共通の形。
// iPad の縦向きは高さが足りないので、見出しを上ではなく左の細い列に折って置く (sm:portrait)。
// 横向き・スマホでは、見出しを上に 1 行で置く。
const CARD =
  "flex flex-col gap-1.5 rounded-3xl border border-border bg-card p-3 sm:portrait:flex-row sm:portrait:gap-2 lg:landscape:p-4"
const CARD_SIDE = "px-1 sm:portrait:w-12 sm:portrait:shrink-0 sm:portrait:px-0 sm:portrait:pt-1.5"

function CardTitle({ lines }: { lines: string[] }) {
  return (
    <h2 className="text-sm leading-tight font-bold text-muted-foreground lg:landscape:text-base">
      {lines.map((line) => (
        <span key={line} className="sm:portrait:block">
          {line}
        </span>
      ))}
    </h2>
  )
}

function degrees(value: number | null): string {
  if (value === null) return "—"
  const rounded = Math.round(value)
  // "-0" を避け、マイナスは記号の「−」にそろえる
  return `${rounded < 0 ? "−" : ""}${Math.abs(rounded)}°`
}

/** きのうとの差を「前日比 +3°」のように書く (表示と同じく整数で比べる) */
function compareWithYesterday(today: number | null, yesterday: number | null | undefined): string | null {
  if (today === null || yesterday === null || yesterday === undefined) return null
  const diff = Math.round(today) - Math.round(yesterday)
  if (diff === 0) return "前日比 ±0°"
  return `前日比 ${diff > 0 ? "+" : "−"}${Math.abs(diff)}°`
}

/** いまの天気に合わせた、パネルの空の色 */
function skyClass(kind: WeatherKind, isDay: boolean): string {
  if (kind === "rain" || kind === "drizzle" || kind === "thunder") return "from-slate-300 via-slate-200 to-sky-100"
  if (kind === "snow") return "from-sky-100 via-slate-50 to-white"
  if (kind === "cloudy" || kind === "fog") return "from-slate-200 via-slate-100 to-slate-50"
  if (!isDay) return "from-indigo-200 via-slate-200 to-slate-100"
  if (kind === "partly") return "from-sky-200 via-sky-100 to-slate-50"
  if (kind === "clear") return "from-sky-200 via-sky-100 to-amber-100"
  return "from-slate-100 to-slate-50"
}

/** 土曜は青、日曜は赤 */
function weekdayClass(day: number, weekday = "text-foreground/70"): string {
  if (day === 0) return "text-red-600"
  if (day === 6) return "text-blue-600"
  return weekday
}

/** 降水確率の数字。50% 以上は青い丸囲みにする */
function RainChance({ value, className }: { value: number | null; className?: string }) {
  const rainy = value !== null && value >= RAINY_THRESHOLD
  return (
    <span
      className={cn(
        "rounded-full font-bold tabular-nums",
        rainy ? "bg-blue-600 text-white" : "text-muted-foreground",
        className
      )}
    >
      {value === null ? (
        "—"
      ) : (
        <>
          {value}
          <span className="text-[0.7em]">%</span>
        </>
      )}
    </span>
  )
}

interface StatTileProps {
  label: string
  icon: React.ReactNode
  value: string
  valueClassName?: string
  note?: string | null
}

/** 最高・最低気温のタイル。縦向きは高さを抑えるため、見出しと数字を横に並べる */
function StatTile({ label, icon, value, valueClassName, note }: StatTileProps) {
  return (
    <div
      className={cn(
        "grid items-center justify-items-center rounded-2xl bg-card/85 px-2 py-2 shadow-sm [grid-template-areas:'label'_'value'_'note']",
        "sm:portrait:grid-cols-[minmax(0,1fr)_auto] sm:portrait:justify-items-start sm:portrait:gap-x-2 sm:portrait:px-4 sm:portrait:[grid-template-areas:'label_value'_'note_value']"
      )}
    >
      <p className="flex items-center gap-1 text-sm font-bold whitespace-nowrap text-muted-foreground [grid-area:label] sm:text-base sm:portrait:self-end">
        {icon}
        {label}
      </p>
      {/* 横向きは列が細いので、"−10°" でもはみ出さないよう画面幅に合わせる */}
      <p
        className={cn(
          "text-5xl leading-tight font-bold [grid-area:value] lg:landscape:text-[clamp(2.25rem,4vw,3rem)]",
          valueClassName
        )}
      >
        {value}
      </p>
      <p className="min-h-5 text-xs font-medium whitespace-nowrap text-muted-foreground [grid-area:note] sm:text-sm sm:portrait:self-start">
        {note}
      </p>
    </div>
  )
}

interface TodayPanelProps {
  now: Date
  data: WeatherData | null
  failed: boolean
  className?: string
}

function TodayPanel({ now, data, failed, className }: TodayPanelProps) {
  const hour = now.getHours()
  const hourPoint = data?.today.hours[hour]
  // 「いま」の値。取れていなければ、その時刻の予報で代用する
  const code = data?.current?.weatherCode ?? hourPoint?.weatherCode ?? null
  const temperature = data?.current?.temperature ?? hourPoint?.temperature ?? null
  const isDay = data?.current?.isDay ?? hourPoint?.isDay ?? true
  const nowLabel = weatherLabel(code)

  return (
    <section
      aria-label="きょうの天気"
      className={cn(
        "flex flex-col gap-3 rounded-3xl border border-black/5 bg-linear-to-br p-4",
        data ? skyClass(weatherKind(code), isDay) : "from-slate-100 to-slate-50",
        className
      )}
    >
      <div>
        <div className="flex items-baseline justify-between gap-3">
          <h1 className="flex flex-wrap items-baseline gap-x-2 font-bold tracking-tight text-foreground sm:gap-x-3">
            <span className="text-5xl sm:portrait:text-6xl" data-testid="weather-date">
              {formatDateJa(now)}
            </span>
            <span
              className={cn("text-2xl sm:portrait:text-3xl", weekdayClass(now.getDay()))}
              data-testid="weather-weekday"
            >
              {weekdayJa(now)}曜日
            </span>
          </h1>
          <p className="text-3xl font-light text-foreground/70 tabular-nums sm:text-4xl">{formatClock(now)}</p>
        </div>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 text-muted-foreground">
          <p className="flex items-center gap-1 text-base font-medium">
            <MapPin className="size-4" aria-hidden="true" />
            {WEATHER_LOCATION.name}
          </p>
          <p className="text-xs">
            <span data-testid="weather-updated">
              {data ? `${formatClock(new Date(data.fetchedAt))} 更新` : ""}
              {data && failed ? "（最新にできませんでした）" : ""}
            </span>
            {data ? "・" : ""}Weather data by Open-Meteo.com
          </p>
        </div>
      </div>

      {data && (
        <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
          <div className="flex items-center gap-3">
            <WeatherIcon code={code} isDay={isDay} className="size-24 drop-shadow-sm" />
            <div>
              <p className="text-sm font-bold text-muted-foreground sm:text-base">いまの天気</p>
              <p
                className={cn(
                  "leading-tight font-bold text-foreground",
                  // 長い名前 (晴れ時々くもり など) は小さめにして、右のタイルを押しつぶさない
                  nowLabel.length > 4
                    ? "text-xl sm:text-2xl lg:landscape:text-[clamp(1.125rem,1.9vw,1.5rem)]"
                    : "text-2xl sm:text-4xl"
                )}
                data-testid="weather-now-label"
              >
                {nowLabel}
              </p>
              <p className="text-2xl font-medium text-foreground/80 sm:text-3xl">{degrees(temperature)}</p>
            </div>
          </div>

          <div className="grid flex-1 grid-cols-2 gap-2 self-stretch sm:gap-3">
            <StatTile
              label="最高"
              icon={<ArrowUp className="size-4 text-red-600" aria-hidden="true" />}
              value={degrees(data.today.temperatureMax)}
              valueClassName="text-red-600"
              note={compareWithYesterday(data.today.temperatureMax, data.yesterday?.temperatureMax)}
            />
            <StatTile
              label="最低"
              icon={<ArrowDown className="size-4 text-blue-600" aria-hidden="true" />}
              value={degrees(data.today.temperatureMin)}
              valueClassName="text-blue-600"
              note={compareWithYesterday(data.today.temperatureMin, data.yesterday?.temperatureMin)}
            />
          </div>
        </div>
      )}
    </section>
  )
}

/** 週間天気の 1 日ぶんのマーク。午前と午後で天気が違う日は「午前 › 午後」と 2 つ並べる */
function DayIcons({ day }: { day: DailyForecast }) {
  const { morningCode, afternoonCode } = day
  const box = "flex h-9 items-center justify-center sm:h-10 lg:landscape:h-11"
  if (
    morningCode === null ||
    afternoonCode === null ||
    weatherKind(morningCode) === weatherKind(afternoonCode)
  ) {
    const code =
      morningCode === null
        ? afternoonCode
        : afternoonCode === null
          ? morningCode
          : Math.max(morningCode, afternoonCode)
    return (
      <span className={box}>
        <WeatherIcon code={code} className="size-9 sm:size-10 lg:landscape:size-11" />
      </span>
    )
  }
  const small = "size-[1.125rem] sm:size-8 lg:landscape:size-[1.625rem]"
  return (
    <span
      role="img"
      aria-label={`${weatherLabel(morningCode)}のち${weatherLabel(afternoonCode)}`}
      className={box}
    >
      <WeatherIcon code={morningCode} decorative className={small} />
      <ChevronRight className="-mx-0.5 size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
      <WeatherIcon code={afternoonCode} decorative className={small} />
    </span>
  )
}

function WeeklyForecast({ data, className }: { data: WeatherData; className?: string }) {
  return (
    <section aria-label="週間天気" className={cn(CARD, className)}>
      <div className={CARD_SIDE}>
        <CardTitle lines={["週間", "天気"]} />
      </div>
      {data.week.length === 0 ? (
        <p className="flex flex-1 items-center justify-center py-4 text-sm text-muted-foreground">
          週間天気は まだ ありません
        </p>
      ) : (
        <ol className="grid min-w-0 flex-1 grid-cols-7 gap-1">
          {data.week.map((day) => {
            const date = parseDateKey(day.date)
            return (
              <li
                key={day.date}
                data-testid={`weather-day-${day.date}`}
                className="flex flex-col items-center justify-center gap-0.5 py-1"
              >
                <span
                  className={cn(
                    "text-sm font-bold tabular-nums sm:text-base",
                    date ? weekdayClass(date.getDay(), "text-foreground") : "text-foreground"
                  )}
                >
                  {date ? date.getDate() : "—"}
                  {date && <span className="text-[0.8em]">({weekdayJa(date)})</span>}
                </span>
                <DayIcons day={day} />
                {/* 横向きとスマホは列が細いので、最高・最低を 2 段に重ねる */}
                <span className="flex flex-col items-center text-sm leading-tight font-bold tabular-nums sm:text-base sm:portrait:flex-row sm:portrait:gap-0.5 sm:portrait:text-lg">
                  <span className="text-red-600">
                    <span className="sr-only">最高 </span>
                    {degrees(day.temperatureMax)}
                  </span>
                  <span className="hidden text-muted-foreground/60 sm:portrait:inline" aria-hidden="true">
                    /
                  </span>
                  <span className="text-blue-600">
                    <span className="sr-only"> 最低 </span>
                    {degrees(day.temperatureMin)}
                  </span>
                </span>
                <span data-testid={`weather-day-rain-${day.date}`}>
                  <span className="sr-only"> 降水確率 </span>
                  <RainChance
                    value={day.precipitationProbability}
                    className="inline-block px-1.5 text-xs leading-5 sm:text-sm"
                  />
                </span>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}

function HourlyStrip({ now, data, className }: { now: Date; data: WeatherData; className?: string }) {
  const hour = now.getHours()
  const blocks = summarizeBlocks(data.today).map((block) => ({
    ...block,
    isNow: hour >= block.startHour && hour < block.startHour + BLOCK_SPAN_HOURS,
    isPast: hour >= block.startHour + BLOCK_SPAN_HOURS,
  }))
  return (
    <section aria-label="天気のうつりかわり" className={cn(CARD, className)}>
      <div className={cn(CARD_SIDE, "sm:portrait:flex sm:portrait:flex-col sm:portrait:justify-between")}>
        <CardTitle lines={["天気の", "うつり", "かわり"]} />
        {/* 縦向きのときの「降水確率」の見出し。下の行の左に置く */}
        <p
          aria-hidden="true"
          className="hidden h-8 items-center gap-0.5 text-xs leading-tight font-bold text-muted-foreground sm:portrait:flex"
        >
          <Umbrella className="size-4 shrink-0" />
          <span>
            降水
            <br />
            確率
          </span>
        </p>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <ol aria-label="時間帯ごとの天気" className="grid flex-1 grid-cols-6 gap-1 sm:gap-2 lg:landscape:gap-1">
          {blocks.map((block) => (
            <li
              key={block.startHour}
              data-testid={`weather-block-${block.startHour}`}
              aria-current={block.isNow ? "time" : undefined}
              className={cn(
                "flex flex-col items-center justify-center gap-0.5 rounded-2xl px-1 pt-1.5 pb-1 lg:landscape:justify-evenly",
                block.isNow && "bg-primary/10 ring-2 ring-primary",
                block.isPast && "opacity-45"
              )}
            >
              <span className="text-base font-bold tabular-nums text-foreground sm:text-lg lg:landscape:text-xl">
                {block.startHour}時
              </span>
              <WeatherIcon
                code={block.weatherCode}
                isDay={block.isDay}
                className="size-11 lg:landscape:size-[clamp(3.5rem,9dvh,4.5rem)]"
              />
              <span className="text-xl font-bold text-foreground sm:text-2xl lg:landscape:text-3xl">
                {degrees(block.temperature)}
              </span>
            </li>
          ))}
        </ol>

        {/* 降水確率は天気・気温とは別の行にして、上の列と位置をそろえる */}
        <div className="my-1.5 flex items-center gap-2">
          <p
            aria-hidden="true"
            className="flex items-center gap-1 text-sm font-bold text-muted-foreground sm:portrait:hidden"
          >
            <Umbrella className="size-4" />
            降水確率
          </p>
          <div className="h-px flex-1 bg-border" aria-hidden="true" />
        </div>
        <ol aria-label="時間帯ごとの降水確率" className="grid grid-cols-6 gap-1 sm:gap-2 lg:landscape:gap-1">
          {blocks.map((block) => {
            const chance = block.precipitationProbability
            return (
              <li
                key={block.startHour}
                data-testid={`weather-block-rain-${block.startHour}`}
                data-rainy={chance !== null && chance >= RAINY_THRESHOLD ? "true" : undefined}
                className={cn("flex justify-center", block.isPast && "opacity-45")}
              >
                <span className="sr-only">{block.startHour}時 </span>
                <RainChance
                  value={chance}
                  className="px-1.5 py-0.5 text-base leading-tight sm:px-2 sm:text-[1.375rem] lg:landscape:text-[clamp(1.25rem,2.05vw,1.375rem)]"
                />
              </li>
            )
          })}
        </ol>
      </div>
    </section>
  )
}

/**
 * 平日の朝に出す、お天気ダッシュボード。
 * 親 (AppShell) はタイマー稼働中に毎秒描き直されるので、memo でそれに巻き込まれないようにする。
 *
 * 並び:
 * - 縦向き: きょうの天気 → 週間天気 → 天気のうつりかわり → 気温グラフ (グラフが残りの高さを使う)
 * - 横向き: 左に きょうの天気 + 気温グラフ、右に 週間天気 + 天気のうつりかわり
 */
export const WeatherDashboard = memo(function WeatherDashboard({ className }: { className?: string }) {
  const now = useNow()
  const { data, failed, retry } = useWeather(now)
  const statusPlacement =
    "sm:row-span-3 lg:landscape:col-start-2 lg:landscape:row-start-1 lg:landscape:row-span-2"

  return (
    <div
      data-testid="weather-dashboard"
      className={cn(
        "grid grid-cols-1 gap-3 p-3",
        // タブレット以上は、スクロールなしで画面の高さに収める
        "sm:h-full sm:min-h-[34rem] sm:grid-rows-[auto_auto_auto_minmax(12rem,1fr)]",
        "lg:landscape:grid-cols-2 lg:landscape:grid-rows-[auto_minmax(min-content,1fr)]",
        className
      )}
    >
      <TodayPanel
        now={now}
        data={data}
        failed={failed}
        className={cn("lg:landscape:col-start-1 lg:landscape:row-start-1", !data && "lg:landscape:row-span-2")}
      />

      {data ? (
        <>
          <WeeklyForecast data={data} className="lg:landscape:col-start-2 lg:landscape:row-start-1" />
          <HourlyStrip
            now={now}
            data={data}
            className="lg:landscape:col-start-2 lg:landscape:row-start-2"
          />
          <section
            aria-label="気温のグラフ"
            className="flex min-h-0 flex-col rounded-3xl border border-border bg-card p-3 lg:landscape:col-start-1 lg:landscape:row-start-2 lg:landscape:p-4"
          >
            <div className="mb-1 flex items-center justify-between gap-3 px-1">
              <h2 className="text-base font-bold text-muted-foreground">気温</h2>
              <TemperatureLegend showYesterday={data.yesterday !== null} />
            </div>
            <TemperatureChart
              className="min-h-44 flex-1 sm:min-h-0"
              today={data.today.hours.map((h) => h.temperature)}
              yesterday={data.yesterday ? data.yesterday.hours.map((h) => h.temperature) : null}
              nowHour={now.getHours() + now.getMinutes() / 60}
            />
          </section>
        </>
      ) : failed ? (
        <section
          role="alert"
          className={cn(
            "flex min-h-64 flex-col items-center justify-center gap-4 rounded-3xl border border-border bg-card p-6 text-center",
            statusPlacement
          )}
        >
          <p className="text-2xl font-bold text-foreground">天気を よみこめませんでした</p>
          <p className="text-base text-muted-foreground">インターネットに つながっているか たしかめてください</p>
          <Button className="h-14 rounded-2xl px-8 text-xl font-bold" onClick={retry}>
            <RefreshCw className="size-5" aria-hidden="true" />
            もういちど
          </Button>
        </section>
      ) : (
        <section
          role="status"
          className={cn(
            "flex min-h-64 flex-col items-center justify-center gap-4 rounded-3xl border border-border bg-card p-6",
            statusPlacement
          )}
        >
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          <p className="text-lg font-medium text-muted-foreground">天気を よみこんでいます…</p>
        </section>
      )}
    </div>
  )
})
