"use client"

import { useEffect, useRef, useState } from "react"
import { cn } from "@/lib/utils"

export interface TemperatureChartProps {
  /** きょうの 0〜23 時の気温 */
  today: (number | null)[]
  /** きのうの 0〜23 時の気温 (無ければ null) */
  yesterday: (number | null)[] | null
  /** 現在時刻 (時を小数で。7:30 → 7.5)。null なら「いま」を描かない */
  nowHour?: number | null
  className?: string
}

// 色。きょう = アプリの青 (実線)、きのう = 控えめなグレー (破線)。
// 文字は系列の色を使わず、通常の文字色で書く。
const TODAY_COLOR = "var(--primary)"
const YESTERDAY_COLOR = "#868c96"
const GRID_COLOR = "var(--border)"
const AXIS_COLOR = "#b4bcc6"
const INK = "var(--foreground)"
const INK_SECONDARY = "var(--muted-foreground)"
const SURFACE = "var(--card)"

const MARGIN = { top: 26, right: 54, bottom: 28, left: 38 }
/** jsdom など大きさを測れない環境での既定サイズ */
const FALLBACK_SIZE = { width: 640, height: 300 }
/** 最高・最低のラベルを置くために、線の上下に確保する余白 (px) */
const LABEL_ROOM = 30

export interface YAxis {
  min: number
  max: number
  ticks: number[]
}

const STEPS = [1, 2, 5, 10, 20, 50]

/**
 * 気温の縦軸を決める。目盛りはきりのいい数字 (1/2/5/10… 度きざみ) にし、
 * グラフの高さに対して目盛りが混みすぎない、いちばん細かいきざみを選ぶ。
 * labeled (数字のラベルを付ける値 = きょうの最高・最低) の上下にラベルが入るよう、
 * 余白が足りなければ 1 目盛りぶんずつ広げる。
 */
export function computeYAxis(
  values: number[],
  plotHeight: number,
  labeled: number[] = values,
  labelRoom: number = LABEL_ROOM
): YAxis {
  if (values.length === 0) return { min: 0, max: 20, ticks: [0, 5, 10, 15, 20] }
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const maxIntervals = Math.max(2, Math.min(6, Math.floor(plotHeight / 28)))
  // 背の低いグラフでは、ラベル用の余白も控えめにする
  const room = Math.min(labelRoom, plotHeight * 0.18)

  for (const step of STEPS) {
    let min = Math.floor(lo / step) * step
    let max = Math.ceil(hi / step) * step
    if (max === min) max = min + step
    if (labeled.length > 0) {
      const labeledHi = Math.max(...labeled)
      const labeledLo = Math.min(...labeled)
      for (let i = 0; i < 3; i++) {
        const pxPerDegree = plotHeight / (max - min)
        const headroom = (max - labeledHi) * pxPerDegree
        const footroom = (labeledLo - min) * pxPerDegree
        if (headroom >= room && footroom >= room) break
        if (headroom < room) max += step
        if (footroom < room) min -= step
      }
    }
    const intervals = Math.round((max - min) / step)
    if (intervals <= maxIntervals || step === STEPS[STEPS.length - 1]) {
      return { min, max, ticks: Array.from({ length: intervals + 1 }, (_, i) => min + i * step) }
    }
  }
  return { min: lo, max: hi, ticks: [lo, hi] }
}

/** 欠けている値 (null) のところで線を切りながら、折れ線の path を作る */
export function linePath(
  values: (number | null)[],
  x: (hour: number) => number,
  y: (value: number) => number
): string {
  let d = ""
  let penDown = false
  values.forEach((v, hour) => {
    if (v === null || v === undefined) {
      penDown = false
      return
    }
    d += `${penDown ? "L" : "M"}${x(hour).toFixed(1)} ${y(v).toFixed(1)}`
    penDown = true
  })
  return d
}

/** 時刻 (小数) の値を、前後の時刻から直線でおぎなう */
export function interpolate(values: (number | null)[], hour: number): number | null {
  const lower = Math.floor(hour)
  const a = values[lower]
  if (a === null || a === undefined) return null
  const b = values[lower + 1]
  if (b === null || b === undefined) return a
  return a + (b - a) * (hour - lower)
}

function extremeIndex(values: (number | null)[], pick: "max" | "min"): number | null {
  let best: number | null = null
  values.forEach((v, i) => {
    if (v === null || v === undefined) return
    const current = best === null ? null : (values[best] as number)
    if (current === null || (pick === "max" ? v > current : v < current)) best = i
  })
  return best
}

function lastIndex(values: (number | null)[]): number | null {
  for (let i = values.length - 1; i >= 0; i--) {
    if (values[i] !== null && values[i] !== undefined) return i
  }
  return null
}

function degrees(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined) return "—"
  const text = Math.abs(value).toFixed(digits)
  // "-0" を避け、マイナスは記号の「−」にそろえる
  return `${value < 0 && Number(text) !== 0 ? "−" : ""}${text}°`
}

function anchorFor(hour: number): "start" | "middle" | "end" {
  if (hour <= 1) return "start"
  if (hour >= 22) return "end"
  return "middle"
}

/**
 * きょう (実線) と きのう (破線) の気温の折れ線グラフ。
 * 親要素の大きさいっぱいに描く。
 */
export function TemperatureChart({ today, yesterday, nowHour = null, className }: TemperatureChartProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  const [hover, setHover] = useState<number | null>(null)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const measure = () => {
      const rect = el.getBoundingClientRect()
      setSize(
        rect.width > 0 && rect.height > 0
          ? { width: Math.round(rect.width), height: Math.round(rect.height) }
          : FALLBACK_SIZE
      )
    }
    measure()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const { width, height } = size ?? FALLBACK_SIZE
  const plotW = Math.max(width - MARGIN.left - MARGIN.right, 24)
  const plotH = Math.max(height - MARGIN.top - MARGIN.bottom, 24)
  const plotBottom = MARGIN.top + plotH

  const allValues = [...today, ...(yesterday ?? [])].filter(
    (v): v is number => v !== null && v !== undefined
  )
  const todayValues = today.filter((v): v is number => v !== null && v !== undefined)
  const axis = computeYAxis(allValues, plotH, todayValues)
  const x = (hour: number) => MARGIN.left + (hour / 24) * plotW
  const y = (value: number) => MARGIN.top + (1 - (value - axis.min) / (axis.max - axis.min)) * plotH

  const xTicks = plotW >= 420 ? [0, 3, 6, 9, 12, 15, 18, 21, 24] : [0, 6, 12, 18, 24]

  const maxIdx = extremeIndex(today, "max")
  const minIdx = extremeIndex(today, "min")
  const todayEnd = lastIndex(today)
  const yesterdayEnd = yesterday ? lastIndex(yesterday) : null
  const todayEndY = todayEnd !== null ? y(today[todayEnd] as number) : null
  const yesterdayEndY =
    yesterday && yesterdayEnd !== null ? y(yesterday[yesterdayEnd] as number) : null
  // 線の終わりが近すぎるときは、きのうのラベルを出さない (凡例があるので困らない)
  const showYesterdayEndLabel =
    yesterdayEndY !== null && (todayEndY === null || Math.abs(todayEndY - yesterdayEndY) >= 18)

  const nowInRange = nowHour !== null && nowHour >= 0 && nowHour < 24
  const nowValue = nowInRange ? interpolate(today, Math.min(nowHour, 23)) : null

  const hoverToday = hover !== null ? (today[hover] ?? null) : null
  const hoverYesterday = hover !== null && yesterday ? (yesterday[hover] ?? null) : null

  const hourFromPointer = (e: React.PointerEvent<SVGRectElement>): number => {
    const svg = e.currentTarget.ownerSVGElement
    const left = svg ? svg.getBoundingClientRect().left : 0
    const hour = Math.round(((e.clientX - left - MARGIN.left) / plotW) * 24)
    return Math.min(Math.max(hour, 0), 23)
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault()
      const delta = e.key === "ArrowRight" ? 1 : -1
      setHover((h) => {
        const start = h ?? (nowInRange ? Math.floor(nowHour) : 12) - delta
        return Math.min(Math.max(start + delta, 0), 23)
      })
    } else if (e.key === "Escape") {
      setHover(null)
    }
  }

  const tooltipOnLeft = hover !== null && x(hover) > width * 0.6

  return (
    <div
      ref={containerRef}
      className={cn(
        "relative min-h-40 w-full rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className
      )}
      tabIndex={0}
      role="group"
      aria-label="気温のグラフ。きょうは実線、きのうは破線。左右の矢印キーで時刻ごとの値を確認できます"
      onKeyDown={onKeyDown}
      onBlur={() => setHover(null)}
      data-testid="temperature-chart"
    >
      {size && (
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          className="absolute inset-0 touch-none select-none"
          aria-hidden="true"
        >
          {/* 横の目盛り線と気温の目盛り */}
          {axis.ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={MARGIN.left}
                x2={MARGIN.left + plotW}
                y1={y(tick)}
                y2={y(tick)}
                stroke={tick === axis.min ? AXIS_COLOR : GRID_COLOR}
                strokeWidth={1}
              />
              <text
                x={MARGIN.left - 8}
                y={y(tick) + 4.5}
                textAnchor="end"
                fontSize={13}
                fill={INK_SECONDARY}
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {degrees(tick)}
              </text>
            </g>
          ))}

          {/* 時刻の目盛り */}
          {xTicks.map((hour) => (
            <text
              key={hour}
              x={x(hour)}
              y={plotBottom + 19}
              textAnchor="middle"
              fontSize={13}
              fill={INK_SECONDARY}
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {hour}時
            </text>
          ))}

          {/* いま */}
          {nowInRange && (
            <g data-testid="now-marker">
              <line
                x1={x(nowHour)}
                x2={x(nowHour)}
                y1={MARGIN.top}
                y2={plotBottom}
                stroke={AXIS_COLOR}
                strokeWidth={1}
              />
              <text
                x={Math.min(Math.max(x(nowHour), MARGIN.left + 12), MARGIN.left + plotW - 12)}
                y={MARGIN.top - 9}
                textAnchor="middle"
                fontSize={13}
                fontWeight={700}
                fill={INK}
              >
                いま
              </text>
            </g>
          )}

          {/* きのう (破線) */}
          {yesterday && (
            <path
              data-testid="line-yesterday"
              d={linePath(yesterday, x, y)}
              fill="none"
              stroke={YESTERDAY_COLOR}
              strokeWidth={2}
              strokeDasharray="7 6"
              strokeLinejoin="round"
            />
          )}

          {/* きょう (実線) */}
          <path
            data-testid="line-today"
            d={linePath(today, x, y)}
            fill="none"
            stroke={TODAY_COLOR}
            strokeWidth={3}
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {/* 線の終わりに系列名 */}
          {showYesterdayEndLabel && yesterdayEnd !== null && yesterdayEndY !== null && (
            <text
              x={x(yesterdayEnd) + 9}
              y={yesterdayEndY + 4.5}
              fontSize={13}
              fontWeight={600}
              fill={INK_SECONDARY}
            >
              きのう
            </text>
          )}
          {todayEnd !== null && todayEndY !== null && (
            <text x={x(todayEnd) + 9} y={todayEndY + 4.5} fontSize={13} fontWeight={700} fill={INK}>
              きょう
            </text>
          )}

          {/* きょうの最高・最低だけ、点と数字を出す */}
          {[
            { idx: maxIdx, dy: -12, key: "max" },
            { idx: minIdx, dy: 23, key: "min" },
          ].map(({ idx, dy, key }) => {
            if (idx === null || (key === "min" && idx === maxIdx)) return null
            const value = today[idx] as number
            return (
              <g key={key} data-testid={`extreme-${key}`}>
                <circle
                  cx={x(idx)}
                  cy={y(value)}
                  r={5}
                  fill={TODAY_COLOR}
                  stroke={SURFACE}
                  strokeWidth={2}
                />
                <text
                  x={x(idx)}
                  y={y(value) + dy}
                  textAnchor={anchorFor(idx)}
                  fontSize={15}
                  fontWeight={700}
                  fill={INK}
                  stroke={SURFACE}
                  strokeWidth={4}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                >
                  {degrees(value)}
                </text>
              </g>
            )
          })}

          {/* いまの位置の点 */}
          {nowInRange && nowValue !== null && (
            <circle
              cx={x(nowHour)}
              cy={y(nowValue)}
              r={6}
              fill={SURFACE}
              stroke={TODAY_COLOR}
              strokeWidth={3}
            />
          )}

          {/* なぞったときの縦線と点 */}
          {hover !== null && (
            <g data-testid="crosshair">
              <line
                x1={x(hover)}
                x2={x(hover)}
                y1={MARGIN.top}
                y2={plotBottom}
                stroke={INK_SECONDARY}
                strokeWidth={1}
              />
              {hoverYesterday !== null && (
                <circle
                  cx={x(hover)}
                  cy={y(hoverYesterday)}
                  r={4.5}
                  fill={YESTERDAY_COLOR}
                  stroke={SURFACE}
                  strokeWidth={2}
                />
              )}
              {hoverToday !== null && (
                <circle
                  cx={x(hover)}
                  cy={y(hoverToday)}
                  r={5}
                  fill={TODAY_COLOR}
                  stroke={SURFACE}
                  strokeWidth={2}
                />
              )}
            </g>
          )}

          {/* 指やマウスを受ける面 (線そのものより広い) */}
          <rect
            x={MARGIN.left}
            y={0}
            width={plotW}
            height={height}
            fill="transparent"
            onPointerDown={(e) => setHover(hourFromPointer(e))}
            onPointerMove={(e) => {
              if (e.pointerType === "mouse" || e.buttons > 0 || e.pressure > 0) {
                setHover(hourFromPointer(e))
              }
            }}
            onPointerUp={(e) => {
              if (e.pointerType !== "mouse") setHover(null)
            }}
            onPointerCancel={() => setHover(null)}
            onPointerLeave={() => setHover(null)}
          />
        </svg>
      )}

      {/* なぞった時刻の値 */}
      {hover !== null && (
        <div
          role="status"
          className="pointer-events-none absolute z-10 rounded-xl border border-border bg-card/95 px-3 py-2 shadow-md"
          style={{
            top: MARGIN.top + 4,
            left: x(hover),
            transform: tooltipOnLeft ? "translateX(calc(-100% - 12px))" : "translateX(12px)",
          }}
        >
          <p className="text-sm font-medium text-muted-foreground tabular-nums">{hover}時</p>
          <p className="flex items-center gap-2 text-base whitespace-nowrap">
            <svg width="18" height="6" aria-hidden="true">
              <line x1="0" y1="3" x2="18" y2="3" stroke={TODAY_COLOR} strokeWidth="3" strokeLinecap="round" />
            </svg>
            <strong className="font-bold text-foreground tabular-nums">{degrees(hoverToday, 1)}</strong>
            <span className="text-sm text-muted-foreground">きょう</span>
          </p>
          {yesterday && (
            <p className="flex items-center gap-2 text-base whitespace-nowrap">
              <svg width="18" height="6" aria-hidden="true">
                <line x1="0" y1="3" x2="18" y2="3" stroke={YESTERDAY_COLOR} strokeWidth="2" strokeDasharray="5 4" />
              </svg>
              <strong className="font-bold text-foreground tabular-nums">{degrees(hoverYesterday, 1)}</strong>
              <span className="text-sm text-muted-foreground">きのう</span>
            </p>
          )}
        </div>
      )}

      {/* グラフと同じ内容の表 (読み上げ用)。table は overflow を無視して広がるので div で包んで隠す */}
      <div className="sr-only">
        <table>
          <caption>時刻ごとの気温</caption>
          <thead>
            <tr>
              <th scope="col">時刻</th>
              <th scope="col">きょう</th>
              {yesterday && <th scope="col">きのう</th>}
            </tr>
          </thead>
          <tbody>
            {today.map((value, hour) => (
              <tr key={hour}>
                <th scope="row">{hour}時</th>
                <td>{degrees(value, 1)}</td>
                {yesterday && <td>{degrees(yesterday[hour], 1)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** グラフの凡例 (きょう = 実線、きのう = 破線)。グラフの見出しの横に置く */
export function TemperatureLegend({ showYesterday = true }: { showYesterday?: boolean }) {
  return (
    <ul className="flex items-center gap-4 text-sm font-semibold text-foreground" aria-label="凡例">
      <li className="flex items-center gap-1.5">
        <svg width="28" height="8" aria-hidden="true">
          <line x1="2" y1="4" x2="26" y2="4" stroke={TODAY_COLOR} strokeWidth="3" strokeLinecap="round" />
        </svg>
        きょう
      </li>
      {showYesterday && (
        <li className="flex items-center gap-1.5">
          <svg width="28" height="8" aria-hidden="true">
            <line x1="1" y1="4" x2="27" y2="4" stroke={YESTERDAY_COLOR} strokeWidth="2" strokeDasharray="7 5" />
          </svg>
          きのう
        </li>
      )}
    </ul>
  )
}
