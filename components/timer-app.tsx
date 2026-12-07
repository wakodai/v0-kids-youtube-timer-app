"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import { TimerControls } from "@/components/timer-controls"
import { TimerProgress } from "@/components/timer-progress"
import { Medal } from "@/components/medal"
import { SoundStatus } from "@/components/sound-status"
import { playAlarmSound, playClickSound, installAudioUnlock } from "@/lib/audio"
import {
  DEFAULT_DURATION,
  MAX_MEDALS,
  getTodayString,
  loadPersistedState,
  reconcilePersistedState,
  savePersistedState,
} from "@/lib/timer-utils"
import Image from "next/image"

export interface TimerStatus {
  isRunning: boolean
  timeRemaining: number
}

interface TimerAppProps {
  /** タイマーの状態が変わるたびに呼ばれる (タブの残り時間表示やスクリーンセーバーの判定用) */
  onStatusChange?: (status: TimerStatus) => void
}

export function TimerApp({ onStatusChange }: TimerAppProps = {}) {
  const [selectedDuration, setSelectedDuration] = useState(DEFAULT_DURATION)
  const [timeRemaining, setTimeRemaining] = useState(DEFAULT_DURATION)
  const [isRunning, setIsRunning] = useState(false)
  const [isComplete, setIsComplete] = useState(false)
  const [consumedMedals, setConsumedMedals] = useState(0)
  const [hydrated, setHydrated] = useState(false)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const midnightRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const totalSeconds = selectedDuration
  const percentage = (timeRemaining / totalSeconds) * 100
  const allMedalsConsumed = consumedMedals >= MAX_MEDALS

  // Hydrate from localStorage on mount
  useEffect(() => {
    const saved = loadPersistedState()
    const reconciled = reconcilePersistedState(saved)
    setConsumedMedals(reconciled.consumedMedals)
    setSelectedDuration(reconciled.selectedDuration)
    setTimeRemaining(reconciled.timeRemaining)
    setHydrated(true)
  }, [])

  // Persist state to localStorage whenever it changes
  useEffect(() => {
    if (!hydrated) return
    savePersistedState({
      consumedMedals,
      selectedDuration,
      timeRemaining,
      date: getTodayString(),
    })
  }, [consumedMedals, selectedDuration, timeRemaining, hydrated])

  // 親 (AppShell) にタイマーの状態を伝える
  useEffect(() => {
    onStatusChange?.({ isRunning, timeRemaining })
  }, [isRunning, timeRemaining, onStatusChange])

  // iOS: タップのたびに音をアンロックし、画面オフからの復帰も検知する
  useEffect(() => installAudioUnlock(), [])

  // Set up midnight auto-reset
  useEffect(() => {
    function scheduleMidnightReset() {
      const now = new Date()
      const midnight = new Date(now)
      midnight.setHours(24, 0, 0, 0)
      const msUntilMidnight = midnight.getTime() - now.getTime()

      midnightRef.current = setTimeout(() => {
        setIsRunning(false)
        setIsComplete(false)
        setConsumedMedals(0)
        setTimeRemaining(selectedDuration)
        if (intervalRef.current) {
          clearInterval(intervalRef.current)
          intervalRef.current = null
        }
        scheduleMidnightReset()
      }, msUntilMidnight)
    }

    scheduleMidnightReset()

    return () => {
      if (midnightRef.current) {
        clearTimeout(midnightRef.current)
      }
    }
  }, [selectedDuration])

  // Timer countdown logic
  useEffect(() => {
    if (isRunning && timeRemaining > 0) {
      intervalRef.current = setInterval(() => {
        setTimeRemaining((prev) => {
          if (prev <= 1) {
            return 0
          }
          return prev - 1
        })
      }, 1000)
    }

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current)
        intervalRef.current = null
      }
    }
  }, [isRunning, timeRemaining])

  // Handle timer completion separately to avoid double-firing
  useEffect(() => {
    if (isRunning && timeRemaining === 0) {
      setIsRunning(false)
      setIsComplete(true)
      setConsumedMedals((c) => Math.min(c + 1, MAX_MEDALS))
      playAlarmSound()
      if (intervalRef.current) {
        clearInterval(intervalRef.current)
        intervalRef.current = null
      }
    }
  }, [isRunning, timeRemaining])

  const handleTogglePlay = useCallback(() => {
    if (isComplete || allMedalsConsumed) return
    setIsRunning((prev) => !prev)
  }, [isComplete, allMedalsConsumed])

  const handleReset = useCallback(() => {
    setIsRunning(false)
    setIsComplete(false)
    setTimeRemaining(selectedDuration)
    if (intervalRef.current) {
      clearInterval(intervalRef.current)
      intervalRef.current = null
    }
  }, [selectedDuration])

  const handleSelectDuration = useCallback(
    (seconds: number) => {
      if (allMedalsConsumed) return
      setSelectedDuration(seconds)
      setTimeRemaining(seconds)
      setIsRunning(false)
      setIsComplete(false)
    },
    [allMedalsConsumed]
  )

  const handleSecretReset = useCallback(() => {
    playClickSound()
    setIsRunning(false)
    setIsComplete(false)
    setConsumedMedals(0)
    setSelectedDuration(DEFAULT_DURATION)
    setTimeRemaining(DEFAULT_DURATION)
    if (intervalRef.current) {
      clearInterval(intervalRef.current)
      intervalRef.current = null
    }
  }, [])

  if (!hydrated) {
    return (
      <div
        className="min-h-full flex items-center justify-center bg-background"
        data-testid="timer-app-loading"
      >
        <div className="w-8 h-8 rounded-full border-4 border-primary border-t-transparent animate-spin" />
      </div>
    )
  }

  return (
    <div
      className="relative min-h-full flex flex-col items-center justify-center bg-background px-4 py-3 sm:px-6 sm:py-4"
      data-testid="timer-app"
    >
      <main className="w-full max-w-xl sm:max-w-2xl flex flex-col items-center gap-4 sm:gap-5 lg:landscape:max-w-6xl lg:landscape:grid lg:landscape:grid-cols-2 lg:landscape:gap-x-12 lg:landscape:gap-y-6 lg:landscape:items-center lg:landscape:justify-items-center">
        <div className="flex items-center justify-center gap-4 sm:gap-6 lg:landscape:col-start-1 lg:landscape:row-start-1">
          <div className="w-24 h-24 sm:w-28 sm:h-28 relative shrink-0">
            <Image
              src={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/images/construction-vehicle.jpg`}
              alt="Cute construction vehicle"
              fill
              className="object-contain rounded-2xl"
              priority
              unoptimized
            />
          </div>
          <SoundStatus />
        </div>

        <TimerControls
          isRunning={isRunning}
          selectedDuration={selectedDuration}
          onTogglePlay={handleTogglePlay}
          onReset={handleReset}
          onSelectDuration={handleSelectDuration}
          disabled={isComplete || allMedalsConsumed}
          className="lg:landscape:col-start-2 lg:landscape:row-start-1 lg:landscape:row-span-3"
        />

        <TimerProgress
          percentage={percentage}
          timeRemaining={timeRemaining}
          isRunning={isRunning}
          isComplete={isComplete}
          className="lg:landscape:col-start-1 lg:landscape:row-start-2"
        />

        <div className="flex flex-col items-center gap-2 lg:landscape:col-start-1 lg:landscape:row-start-3">
          <div className="flex items-center justify-center gap-1 sm:gap-3">
            {Array.from({ length: MAX_MEDALS }, (_, i) => (
              <Medal
                key={i}
                index={i + 1}
                consumed={i < consumedMedals}
                // タブレット縦向きでは、タブ・ボタン類 (合計およそ 47rem) を引いた残りの高さにメダルを合わせ、
                // スクロールなしで収める
                className="aspect-[6/7] h-[clamp(6rem,min(19dvh,34vw),16rem)] sm:h-[clamp(6rem,min(calc(100dvh-47rem),34vw),16rem)] lg:landscape:h-[clamp(6rem,26dvh,15rem)]"
              />
            ))}
          </div>
          <p
            className="text-base sm:text-lg font-medium text-muted-foreground text-center"
            data-testid="session-status"
          >
            {allMedalsConsumed
              ? "All sessions used for today. See you tomorrow!"
              : isComplete
                ? `Session complete! ${MAX_MEDALS - consumedMedals} remaining today.`
                : `${MAX_MEDALS - consumedMedals} of ${MAX_MEDALS} sessions remaining today`}
          </p>
        </div>
      </main>

      <button
        onClick={handleSecretReset}
        className="fixed bottom-2 right-2 w-8 h-8 opacity-[0.02] hover:opacity-10 transition-opacity bg-transparent border-none cursor-default focus:outline-none"
        aria-label="Full reset"
        tabIndex={-1}
      />
    </div>
  )
}
