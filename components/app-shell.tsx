"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { CloudSun, Timer } from "lucide-react"
import { Screensaver } from "@/components/screensaver"
import { TimerApp, type TimerStatus } from "@/components/timer-app"
import { WeatherDashboard } from "@/components/weather-dashboard"
import { playClickSound } from "@/lib/audio"
import { type AppTab, defaultTabFor, isIdle } from "@/lib/schedule"
import { formatTime } from "@/lib/timer-utils"
import { cn } from "@/lib/utils"

/** 時間帯の切り替わりと放置を確認する間隔 */
const TICK_MS = 5_000
/** スクリーンセーバー解除のフェード時間。この間は画面を覆ったままにして、解除のタッチが下に届かないようにする */
const SCREENSAVER_FADE_MS = 300

type SaverState = "off" | "on" | "closing"

interface TabButtonProps {
  id: AppTab
  active: boolean
  onSelect: (tab: AppTab) => void
  icon: React.ReactNode
  label: string
  badge?: string | null
}

function TabButton({ id, active, onSelect, icon, label, badge }: TabButtonProps) {
  return (
    <button
      type="button"
      role="tab"
      id={`tab-${id}`}
      aria-selected={active}
      // 天気のパネルは表示中しか存在しないので、あるときだけ指す
      aria-controls={active || id === "timer" ? `panel-${id}` : undefined}
      onClick={() => onSelect(id)}
      className={cn(
        "flex flex-1 items-center justify-center gap-2 rounded-xl text-lg font-bold transition-colors active:scale-[0.98]",
        active
          ? "bg-primary text-primary-foreground shadow-sm"
          : "text-muted-foreground hover:bg-secondary"
      )}
    >
      {icon}
      <span>{label}</span>
      {badge && (
        <span className="rounded-full bg-primary/15 px-2 py-0.5 text-sm text-primary tabular-nums" aria-label={`のこり ${badge}`}>
          {badge}
        </span>
      )}
    </button>
  )
}

/**
 * 画面全体の枠。上部のタブで「てんき」と「タイマー」を切り替える。
 * - 平日の朝は天気、それ以外はタイマーを自動で表示する (時間帯が切り替わった瞬間にも追従)
 * - タイマーが動いておらず、最後の操作から 30 分たったらスクリーンセーバーを出す
 *   (平日の朝だけは、スクリーンセーバーの代わりに天気を出しておく)
 * - タイマーは裏で動かし続けたいので、TimerApp は常にマウントしたまま隠す
 */
export function AppShell() {
  // null = まだ時刻を見ていない (静的書き出しとの不一致を避けるため、マウント後に決める)
  const [tab, setTab] = useState<AppTab | null>(null)
  const [timer, setTimer] = useState<TimerStatus>({ isRunning: false, timeRemaining: 0 })
  const [saver, setSaver] = useState<SaverState>("off")

  const saverRef = useRef<SaverState>("off")
  const runningRef = useRef(false)
  const lastActivityRef = useRef(0)
  const autoTabRef = useRef<AppTab | null>(null)
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const dismissSaver = useCallback(() => {
    if (saverRef.current !== "on") return
    saverRef.current = "closing"
    setSaver("closing")
    closeTimerRef.current = setTimeout(() => {
      saverRef.current = "off"
      setSaver("off")
    }, SCREENSAVER_FADE_MS)
  }, [])

  const check = useCallback(() => {
    const now = new Date()
    const auto = defaultTabFor(now)

    if (autoTabRef.current === null) {
      autoTabRef.current = auto
      setTab(auto)
    } else if (auto !== autoTabRef.current) {
      // 朝の時間帯に入った/出た。タイマーが動いている間は邪魔しない
      autoTabRef.current = auto
      if (!runningRef.current) {
        setTab(auto)
        if (auto === "weather") dismissSaver()
      }
    }

    const idle = isIdle({
      now: now.getTime(),
      lastActivity: lastActivityRef.current,
      timerRunning: runningRef.current,
    })
    if (!idle) return
    if (auto === "weather") {
      // 平日の朝は、触らなくても天気が見えるようにしておく
      setTab("weather")
      dismissSaver()
    } else if (saverRef.current === "off") {
      saverRef.current = "on"
      setSaver("on")
    }
  }, [dismissSaver])

  useEffect(() => {
    lastActivityRef.current = Date.now()
    check()
    const intervalId = setInterval(check, TICK_MS)

    const onActivity = () => {
      lastActivityRef.current = Date.now()
      dismissSaver()
    }
    // スリープからの復帰やタブを開き直したときも「操作」として扱う
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return
      onActivity()
      check()
    }

    const activityEvents = ["pointerdown", "touchstart", "keydown", "wheel"] as const
    const opts: AddEventListenerOptions = { capture: true, passive: true }
    activityEvents.forEach((type) => document.addEventListener(type, onActivity, opts))
    document.addEventListener("visibilitychange", onVisibility)

    return () => {
      clearInterval(intervalId)
      activityEvents.forEach((type) => document.removeEventListener(type, onActivity, opts))
      document.removeEventListener("visibilitychange", onVisibility)
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current)
    }
  }, [check, dismissSaver])

  const handleTimerStatus = useCallback((status: TimerStatus) => {
    const wasRunning = runningRef.current
    runningRef.current = status.isRunning
    setTimer(status)
    if (wasRunning && !status.isRunning) {
      // タイマーが止まった時点から、放置時間を数え直す
      lastActivityRef.current = Date.now()
      // 天気を見ている間に終わっても結果が見えるよう、タイマーに戻す
      setTab("timer")
    }
  }, [])

  const handleSelectTab = useCallback((next: AppTab) => {
    playClickSound()
    setTab(next)
  }, [])

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background" data-testid="app-shell">
      <header className="shrink-0 border-b border-border bg-card">
        <div
          role="tablist"
          aria-label="表示の切り替え"
          className="mx-auto flex h-14 w-full max-w-lg items-stretch gap-2 px-3 py-1.5"
        >
          <TabButton
            id="weather"
            active={tab === "weather"}
            onSelect={handleSelectTab}
            icon={<CloudSun className="size-6" aria-hidden="true" />}
            label="てんき"
          />
          <TabButton
            id="timer"
            active={tab === "timer"}
            onSelect={handleSelectTab}
            icon={<Timer className="size-6" aria-hidden="true" />}
            label="タイマー"
            badge={timer.isRunning && tab !== "timer" ? formatTime(timer.timeRemaining) : null}
          />
        </div>
      </header>

      <div className="relative min-h-0 flex-1">
        <div
          role="tabpanel"
          id="panel-timer"
          aria-labelledby="tab-timer"
          hidden={tab !== "timer"}
          className="h-full overflow-y-auto"
        >
          <TimerApp onStatusChange={handleTimerStatus} />
        </div>
        {tab === "weather" && (
          <div
            role="tabpanel"
            id="panel-weather"
            aria-labelledby="tab-weather"
            className="h-full overflow-y-auto"
          >
            <WeatherDashboard />
          </div>
        )}
      </div>

      {saver !== "off" && <Screensaver closing={saver === "closing"} />}
    </div>
  )
}
