"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { localDateKey } from "@/lib/schedule"
import {
  type WeatherData,
  WEATHER_REFRESH_MS,
  WEATHER_RETRY_MS,
  fetchWeather,
  loadCachedWeather,
  saveCachedWeather,
} from "@/lib/weather"

export interface UseWeatherResult {
  /** きょうの天気 (まだ無ければ null) */
  data: WeatherData | null
  /** 直近の取得に失敗したか */
  failed: boolean
  /** すぐに取り直す */
  retry: () => void
}

/**
 * きょうの天気を取得する。
 * - 取得できたものは localStorage に残し、次に開いたときはまずそれを表示する
 * - 一定時間ごとに取り直す (now が変わるたび = 1 分ごとに古さを確認)
 * - 日付が変わったら、前の日のデータは使わない
 */
export function useWeather(now: Date): UseWeatherResult {
  const todayKey = localDateKey(now)
  const [data, setData] = useState<WeatherData | null>(() => loadCachedWeather(todayKey))
  const [failed, setFailed] = useState(false)
  const keyRef = useRef(todayKey)
  const inFlight = useRef(false)
  const lastAttempt = useRef(0)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const refresh = useCallback(async () => {
    if (inFlight.current) return
    inFlight.current = true
    lastAttempt.current = Date.now()
    const key = keyRef.current
    try {
      const fresh = await fetchWeather(key)
      // 待っている間に日付が変わった/画面を閉じた場合は捨てる
      if (!alive.current || key !== keyRef.current) return
      saveCachedWeather(fresh)
      setData(fresh)
      setFailed(false)
    } catch {
      if (alive.current && key === keyRef.current) setFailed(true)
    } finally {
      inFlight.current = false
    }
  }, [])

  // 表示する日付が決まった/変わったとき
  useEffect(() => {
    keyRef.current = todayKey
    const cached = loadCachedWeather(todayKey)
    setData(cached)
    setFailed(false)
    if (!cached || Date.now() - cached.fetchedAt >= WEATHER_REFRESH_MS) void refresh()
  }, [todayKey, refresh])

  // 1 分ごとの見直し: 古くなっていたら取り直す (失敗直後は少し待つ)
  useEffect(() => {
    const t = now.getTime()
    if (t - lastAttempt.current < WEATHER_RETRY_MS) return
    if (!data || t - data.fetchedAt >= WEATHER_REFRESH_MS) void refresh()
  }, [now, data, refresh])

  const retry = useCallback(() => {
    void refresh()
  }, [refresh])

  return {
    data: data && data.today.date === todayKey ? data : null,
    failed,
    retry,
  }
}
