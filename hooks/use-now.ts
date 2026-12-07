"use client"

import { useEffect, useState } from "react"

/**
 * 現在時刻を返す。分が変わるたびと、画面に戻ってきたときに更新する。
 * (iPad はスリープ中にタイマーが止まるので、復帰時にも取り直す)
 */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    let id: ReturnType<typeof setTimeout>
    const schedule = () => {
      const msToNextMinute = 60_000 - (Date.now() % 60_000) + 50
      id = setTimeout(() => {
        setNow(new Date())
        schedule()
      }, msToNextMinute)
    }
    schedule()

    const onVisibility = () => {
      if (document.visibilityState === "visible") setNow(new Date())
    }
    document.addEventListener("visibilitychange", onVisibility)

    return () => {
      clearTimeout(id)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [])

  return now
}
