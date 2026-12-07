// 「いつ何を表示するか」を決める純粋関数群。
// すべて端末のローカル時刻で判定する (iPad は自宅に置いてある前提)。

export type AppTab = "weather" | "timer"

/** 「平日の朝」とみなす時間帯。開始は含み、終了は含まない */
export const MORNING_START_HOUR = 5
export const MORNING_END_HOUR = 9

/** 最後の操作からこの時間が経ったらスクリーンセーバーにする */
export const SCREENSAVER_IDLE_MS = 30 * 60 * 1000

/** 月〜金の朝か (祝日は考慮しない) */
export function isWeekdayMorning(date: Date): boolean {
  const day = date.getDay()
  if (day === 0 || day === 6) return false
  const hour = date.getHours()
  return hour >= MORNING_START_HOUR && hour < MORNING_END_HOUR
}

/** その時刻に自動で表示するタブ */
export function defaultTabFor(date: Date): AppTab {
  return isWeekdayMorning(date) ? "weather" : "timer"
}

/** 操作がないまま放置されているか (タイマー稼働中は放置とみなさない) */
export function isIdle(params: {
  now: number
  lastActivity: number
  timerRunning: boolean
  idleMs?: number
}): boolean {
  const { now, lastActivity, timerRunning, idleMs = SCREENSAVER_IDLE_MS } = params
  if (timerRunning) return false
  return now - lastActivity >= idleMs
}

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"] as const

/** "月" などの曜日 1 文字 */
export function weekdayJa(date: Date): string {
  return WEEKDAYS[date.getDay()]
}

/** "12月7日" */
export function formatDateJa(date: Date): string {
  return `${date.getMonth() + 1}月${date.getDate()}日`
}

/** "7:05" (24 時間表記、時は 0 埋めしない) */
export function formatClock(date: Date): string {
  return `${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`
}

/** "YYYY-MM-DD" をローカル時刻の Date (その日の正午) にする。壊れた文字列なら null */
export function parseDateKey(key: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key)
  if (!match) return null
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12)
  return Number.isNaN(date.getTime()) ? null : date
}

/** ローカル日付の "YYYY-MM-DD" */
export function localDateKey(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, "0")
  const d = String(date.getDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}
