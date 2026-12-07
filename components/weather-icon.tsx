import { cn } from "@/lib/utils"
import { type WeatherKind, weatherKind, weatherLabel } from "@/lib/weather"

interface WeatherIconProps {
  /** WMO 天気コード */
  code: number | null
  /** 夜は太陽の代わりに月を描く */
  isDay?: boolean
  /** 飾りとして使う (読み上げない)。まわりの要素が天気の名前を持つとき用 */
  decorative?: boolean
  className?: string
}

const SUN = "#fbb024"
const MOON = "#f6c445"
const CLOUD_LIGHT = "#c3ccd9"
const CLOUD_DARK = "#8d9bb0"
const CLOUD_STORM = "#6b778c"
const RAIN = "#3b82f6"
const SNOW = "#38bdf8"
const BOLT = "#f59e0b"

const CLOUD_PATH =
  "M20 48H46A10 10 0 0 0 47.5 28.1A14 14 0 0 0 21 26.5A11 11 0 0 0 20 48Z"

function Sun({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  const inner = r * 1.5
  const outer = r * 2.05
  return (
    <g stroke={SUN} strokeWidth={r * 0.36} strokeLinecap="round">
      <circle cx={cx} cy={cy} r={r} fill={SUN} stroke="none" />
      {Array.from({ length: 8 }, (_, i) => {
        const a = (i * Math.PI) / 4
        const cos = Math.cos(a)
        const sin = Math.sin(a)
        return (
          <line
            key={i}
            x1={(cx + inner * cos).toFixed(2)}
            y1={(cy + inner * sin).toFixed(2)}
            x2={(cx + outer * cos).toFixed(2)}
            y2={(cy + outer * sin).toFixed(2)}
          />
        )
      })}
    </g>
  )
}

/** 三日月 (24x24 の形を拡大して置く) */
function Moon({ x, y, scale }: { x: number; y: number; scale: number }) {
  return (
    <path
      d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"
      transform={`translate(${x} ${y}) scale(${scale})`}
      fill={MOON}
    />
  )
}

function Cloud({ fill, dy = 0 }: { fill: string; dy?: number }) {
  return <path d={CLOUD_PATH} fill={fill} transform={dy ? `translate(0 ${dy})` : undefined} />
}

function glyph(kind: WeatherKind, isDay: boolean) {
  switch (kind) {
    case "clear":
      return isDay ? <Sun cx={32} cy={32} r={11} /> : <Moon x={9} y={8} scale={2} />
    case "partly":
      return (
        <>
          {isDay ? <Sun cx={23} cy={22} r={8} /> : <Moon x={6} y={4} scale={1.35} />}
          <Cloud fill={CLOUD_LIGHT} dy={4} />
        </>
      )
    case "cloudy":
      return (
        <>
          <path d={CLOUD_PATH} fill={CLOUD_DARK} transform="translate(13 -9) scale(0.72)" />
          <Cloud fill={CLOUD_LIGHT} dy={2} />
        </>
      )
    case "fog":
      return (
        <>
          <Cloud fill={CLOUD_LIGHT} dy={-8} />
          <g stroke={CLOUD_DARK} strokeWidth={4} strokeLinecap="round">
            <line x1={14} y1={48} x2={50} y2={48} />
            <line x1={20} y1={57} x2={44} y2={57} />
          </g>
        </>
      )
    case "drizzle":
      return (
        <>
          <Cloud fill={CLOUD_DARK} dy={-8} />
          <g stroke={RAIN} strokeWidth={4} strokeLinecap="round">
            <line x1={25} y1={48} x2={23} y2={53} />
            <line x1={41} y1={48} x2={39} y2={53} />
          </g>
        </>
      )
    case "rain":
      return (
        <>
          <Cloud fill={CLOUD_DARK} dy={-8} />
          <g stroke={RAIN} strokeWidth={4} strokeLinecap="round">
            <line x1={22} y1={47} x2={18} y2={57} />
            <line x1={34} y1={47} x2={30} y2={57} />
            <line x1={46} y1={47} x2={42} y2={57} />
          </g>
        </>
      )
    case "snow":
      return (
        <>
          <Cloud fill={CLOUD_LIGHT} dy={-8} />
          <g fill={SNOW}>
            <circle cx={21} cy={50} r={3.2} />
            <circle cx={33} cy={56} r={3.2} />
            <circle cx={45} cy={50} r={3.2} />
          </g>
        </>
      )
    case "thunder":
      return (
        <>
          <Cloud fill={CLOUD_STORM} dy={-8} />
          <path d="M35 40 25 52h7l-3 10 11-13h-7l3-9Z" fill={BOLT} />
        </>
      )
    case "unknown":
      return (
        <g fill={CLOUD_LIGHT}>
          <circle cx={20} cy={32} r={4} />
          <circle cx={32} cy={32} r={4} />
          <circle cx={44} cy={32} r={4} />
        </g>
      )
  }
}

/** 天気コードに対応する、塗りのアイコン (メダルと同じフラットな SVG) */
export function WeatherIcon({ code, isDay = true, decorative = false, className }: WeatherIconProps) {
  const kind = weatherKind(code)
  return (
    <svg
      viewBox="0 0 64 64"
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : weatherLabel(code)}
      aria-hidden={decorative ? "true" : undefined}
      data-weather-kind={kind}
      className={cn("shrink-0", className)}
    >
      {glyph(kind, isDay)}
    </svg>
  )
}
