"use client"

import { useNow } from "@/hooks/use-now"
import { formatClock, formatDateJa, weekdayJa } from "@/lib/schedule"
import { cn } from "@/lib/utils"

interface ScreensaverProps {
  /** 解除中 (フェードアウトしている間) */
  closing?: boolean
}

/**
 * 放置中に出す画面。黒地に時計と日付だけを出し、焼き付きを避けるために
 * ゆっくり位置を動かす (動きは globals.css の screensaver-drift-*)。
 * 解除 (タッチ/キー入力の検知) は親の AppShell が行う。この要素は画面全体を覆って、
 * 解除のタッチが下のボタンに届かないようにする役目も持つ。
 */
export function Screensaver({ closing = false }: ScreensaverProps) {
  const now = useNow()
  return (
    <div
      data-testid="screensaver"
      role="dialog"
      aria-label="スクリーンセーバー。画面にタッチすると戻ります"
      className={cn(
        "fixed inset-0 z-50 cursor-pointer touch-none overflow-hidden bg-black select-none",
        closing ? "opacity-0 transition-opacity duration-300 ease-out" : "animate-in fade-in duration-1000"
      )}
    >
      <div className="screensaver-drift-x w-fit">
        <div className="screensaver-drift-y w-fit p-8 sm:p-12">
          <p className="text-[clamp(5rem,17vw,11rem)] leading-none font-extralight tracking-tight text-white/80 tabular-nums">
            {formatClock(now)}
          </p>
          <p className="mt-3 text-[clamp(1.25rem,3.4vw,2.25rem)] font-medium text-white/50">
            {formatDateJa(now)}（{weekdayJa(now)}）
          </p>
          <p className="mt-5 text-sm text-white/25">がめんに タッチすると もどります</p>
        </div>
      </div>
    </div>
  )
}
