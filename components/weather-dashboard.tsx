"use client"

import { memo } from "react"
import { ArrowDown, ArrowUp, MapPin, RefreshCw, Umbrella } from "lucide-react"
import { Button } from "@/components/ui/button"
import { TemperatureChart, TemperatureLegend } from "@/components/temperature-chart"
import { WeatherIcon } from "@/components/weather-icon"
import { useNow } from "@/hooks/use-now"
import { useWeather } from "@/hooks/use-weather"
import { formatClock, formatDateJa, weekdayJa } from "@/lib/schedule"
import { cn } from "@/lib/utils"
import {
  BLOCK_SPAN_HOURS,
  WEATHER_LOCATION,
  type WeatherData,
  type WeatherKind,
  maxPrecipitationFrom,
  summarizeBlocks,
  weatherKind,
  weatherLabel,
} from "@/lib/weather"

/** 傘をすすめる降水確率 (%) */
const UMBRELLA_THRESHOLD = 50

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

function weekdayClass(day: number): string {
  if (day === 0) return "text-red-600"
  if (day === 6) return "text-blue-600"
  return "text-foreground/70"
}

interface StatTileProps {
  label: string
  icon: React.ReactNode
  value: string
  /** 値のうしろに小さく添える単位 ("%" など) */
  unit?: string
  valueClassName?: string
  note?: string | null
  /** 目立たせる (塗りつぶして白抜きにする) */
  highlight?: boolean
  /** 数字をひとまわり大きくする (幅の広いタイル用) */
  large?: boolean
  testId?: string
}

// 数字の大きさ。横向きは左の列が細いので、"100%" や "−10°" がはみ出さないよう画面幅に合わせる
const VALUE_SIZE = "text-4xl sm:text-5xl lg:landscape:text-[clamp(1.75rem,3.6vw,3rem)]"
const VALUE_SIZE_LARGE =
  "text-5xl sm:text-[clamp(3rem,7vw,3.75rem)] lg:landscape:text-[clamp(2.25rem,4.6vw,3.75rem)]"

function StatTile({
  label,
  icon,
  value,
  unit,
  valueClassName,
  note,
  highlight = false,
  large = false,
  testId,
}: StatTileProps) {
  return (
    <div
      data-testid={testId}
      className={cn(
        "flex flex-col items-center justify-center rounded-2xl px-1 py-3 text-center shadow-sm",
        highlight ? "bg-blue-600 text-white" : "bg-card/85"
      )}
    >
      <dt
        className={cn(
          "flex items-center gap-1 text-sm font-bold whitespace-nowrap sm:text-base",
          highlight ? "text-white" : "text-muted-foreground"
        )}
      >
        {icon}
        {label}
      </dt>
      <dd className={cn("leading-tight font-bold", large ? VALUE_SIZE_LARGE : VALUE_SIZE, valueClassName)}>
        {value}
        {unit && <span className="text-[0.55em]">{unit}</span>}
      </dd>
      <dd
        className={cn(
          "min-h-5 text-xs whitespace-nowrap sm:text-sm",
          highlight ? "font-bold text-white" : "font-medium text-muted-foreground"
        )}
      >
        {note}
      </dd>
    </div>
  )
}

function TodayPanel({ now, data, className }: { now: Date; data: WeatherData | null; className?: string }) {
  const hour = now.getHours()
  const hourPoint = data?.today.hours[hour]
  // 「いま」の値。取れていなければ、その時刻の予報で代用する
  const code = data?.current?.weatherCode ?? hourPoint?.weatherCode ?? null
  const temperature = data?.current?.temperature ?? hourPoint?.temperature ?? null
  const isDay = data?.current?.isDay ?? hourPoint?.isDay ?? true
  const nowLabel = weatherLabel(code)
  const rainChance = data ? maxPrecipitationFrom(data.today, hour) : null
  const needsUmbrella = rainChance !== null && rainChance >= UMBRELLA_THRESHOLD

  return (
    <section
      aria-label="きょうの天気"
      className={cn(
        "flex flex-col gap-3 rounded-3xl border border-black/5 bg-linear-to-br p-4 sm:gap-4 sm:p-6",
        data ? skyClass(weatherKind(code), isDay) : "from-slate-100 to-slate-50",
        className
      )}
    >
      {/* 縦向き: 日付の右に時計。横向き (左の列が細い): 場所の右に時計 */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1 [grid-template-areas:'date_time'_'place_place'] lg:landscape:[grid-template-areas:'date_date'_'place_time']">
        <h1 className="flex flex-wrap items-baseline gap-x-2 font-bold tracking-tight text-foreground [grid-area:date] sm:gap-x-3">
          <span className="text-5xl sm:text-6xl" data-testid="weather-date">
            {formatDateJa(now)}
          </span>
          <span className={cn("text-2xl sm:text-3xl", weekdayClass(now.getDay()))} data-testid="weather-weekday">
            {weekdayJa(now)}曜日
          </span>
        </h1>
        <p className="text-3xl font-light text-foreground/70 tabular-nums [grid-area:time] sm:text-4xl">
          {formatClock(now)}
        </p>
        <p className="flex items-center gap-1 text-base font-medium text-muted-foreground [grid-area:place]">
          <MapPin className="size-4" aria-hidden="true" />
          {WEATHER_LOCATION.name}
        </p>
      </div>

      {data && (
        <div className="flex flex-1 flex-col items-stretch gap-4 sm:flex-row sm:items-center sm:gap-6 lg:landscape:flex-col lg:landscape:items-stretch lg:landscape:justify-evenly">
          <div className="flex items-center gap-3 sm:gap-4">
            <WeatherIcon
              code={code}
              isDay={isDay}
              className="size-24 drop-shadow-sm sm:size-32 lg:landscape:size-[clamp(7rem,22dvh,11rem)]"
            />
            <div>
              <p className="text-sm font-bold text-muted-foreground sm:text-base">いまの天気</p>
              <p
                className={cn(
                  "leading-tight font-bold text-foreground",
                  // 長い名前 (晴れ時々くもり など) は小さめにして、右のタイルを押しつぶさない
                  nowLabel.length > 4
                    ? "text-xl sm:text-2xl lg:landscape:text-[clamp(1.125rem,2vw,1.5rem)]"
                    : "text-2xl sm:text-4xl"
                )}
                data-testid="weather-now-label"
              >
                {nowLabel}
              </p>
              <p className="text-2xl font-medium text-foreground/80 sm:text-3xl">{degrees(temperature)}</p>
            </div>
          </div>

          {/* 降水確率は数字を大きく見せたいので、タイルを広めにとる */}
          <dl className="grid flex-1 grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.35fr)] gap-2 sm:gap-3">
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
            <StatTile
              testId="rain-tile"
              label="降水確率"
              icon={<Umbrella className="size-4" aria-hidden="true" />}
              value={rainChance === null ? "—" : String(rainChance)}
              unit={rainChance === null ? undefined : "%"}
              valueClassName={needsUmbrella ? "text-white" : "text-foreground"}
              note={needsUmbrella ? "かさが いるよ" : "このあと最大"}
              highlight={needsUmbrella}
              large
            />
          </dl>
        </div>
      )}
    </section>
  )
}

function HourlyStrip({ now, data, className }: { now: Date; data: WeatherData; className?: string }) {
  const hour = now.getHours()
  const blocks = summarizeBlocks(data.today)
  return (
    <section aria-label="天気のうつりかわり" className={cn("rounded-3xl border border-border bg-card p-3 sm:p-4", className)}>
      <h2 className="mb-2 px-1 text-base font-bold text-muted-foreground">天気のうつりかわり</h2>
      <ol className="grid grid-cols-6 gap-1 sm:gap-2">
        {blocks.map((block) => {
          const isNow = hour >= block.startHour && hour < block.startHour + BLOCK_SPAN_HOURS
          const isPast = hour >= block.startHour + BLOCK_SPAN_HOURS
          const rainy =
            block.precipitationProbability !== null && block.precipitationProbability >= UMBRELLA_THRESHOLD
          return (
            <li
              key={block.startHour}
              data-testid={`weather-block-${block.startHour}`}
              aria-current={isNow ? "time" : undefined}
              className={cn(
                "flex flex-col items-center gap-0.5 rounded-2xl px-1 py-2",
                isNow && "bg-primary/10 ring-2 ring-primary",
                isPast && "opacity-45"
              )}
            >
              <span className="text-base font-bold tabular-nums text-foreground sm:text-lg">{block.startHour}時</span>
              <WeatherIcon code={block.weatherCode} isDay={block.isDay} className="size-11 sm:size-14" />
              <span className="text-xl font-bold text-foreground sm:text-2xl">{degrees(block.temperature)}</span>
              <span
                data-testid={`weather-block-rain-${block.startHour}`}
                className={cn(
                  "flex items-baseline gap-0.5 text-base leading-tight tabular-nums sm:text-[1.375rem]",
                  rainy ? "font-bold text-blue-700" : "font-semibold text-muted-foreground"
                )}
              >
                <Umbrella className="size-3.5 self-center sm:size-[1.125rem]" aria-hidden="true" />
                {block.precipitationProbability === null ? (
                  "—"
                ) : (
                  <>
                    {block.precipitationProbability}
                    <span className="text-[0.7em]">%</span>
                  </>
                )}
              </span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

/**
 * 平日の朝に出す、お天気ダッシュボード。
 * 親 (AppShell) はタイマー稼働中に毎秒描き直されるので、memo でそれに巻き込まれないようにする。
 */
export const WeatherDashboard = memo(function WeatherDashboard({ className }: { className?: string }) {
  const now = useNow()
  const { data, failed, retry } = useWeather(now)
  const sidePlacement =
    "lg:landscape:col-start-2 lg:landscape:row-start-1 lg:landscape:row-span-2"

  return (
    <div
      data-testid="weather-dashboard"
      className={cn(
        "grid h-full min-h-[38rem] grid-rows-[auto_auto_minmax(14rem,1fr)_auto] gap-3 p-3 sm:gap-4 sm:p-4",
        "lg:landscape:min-h-[30rem] lg:landscape:grid-cols-[minmax(0,5fr)_minmax(0,8fr)] lg:landscape:grid-rows-[auto_minmax(0,1fr)_auto]",
        className
      )}
    >
      <TodayPanel
        now={now}
        data={data}
        className="lg:landscape:col-start-1 lg:landscape:row-start-1 lg:landscape:row-span-2"
      />

      {data ? (
        <>
          <HourlyStrip now={now} data={data} className="lg:landscape:col-start-2 lg:landscape:row-start-1" />
          <section
            aria-label="気温のグラフ"
            className="flex min-h-0 flex-col rounded-3xl border border-border bg-card p-3 sm:p-4 lg:landscape:col-start-2 lg:landscape:row-start-2"
          >
            <div className="mb-1 flex items-center justify-between gap-3 px-1">
              <h2 className="text-base font-bold text-muted-foreground">気温</h2>
              <TemperatureLegend showYesterday={data.yesterday !== null} />
            </div>
            <TemperatureChart
              className="min-h-0 flex-1"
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
            "row-span-2 flex flex-col items-center justify-center gap-4 rounded-3xl border border-border bg-card p-6 text-center",
            sidePlacement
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
            "row-span-2 flex flex-col items-center justify-center gap-4 rounded-3xl border border-border bg-card p-6",
            sidePlacement
          )}
        >
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          <p className="text-lg font-medium text-muted-foreground">天気を よみこんでいます…</p>
        </section>
      )}

      <footer className="flex flex-wrap items-center justify-between gap-x-4 px-2 text-xs text-muted-foreground lg:landscape:col-span-2">
        <p data-testid="weather-updated">
          {data ? `${formatClock(new Date(data.fetchedAt))} 更新` : ""}
          {data && failed ? "（最新にできませんでした）" : ""}
        </p>
        <p>Weather data by Open-Meteo.com</p>
      </footer>
    </div>
  )
})
