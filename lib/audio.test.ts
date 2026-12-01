import { describe, expect, it, beforeEach, afterEach, vi } from "vitest"
import {
  _resetAudioForTest,
  buildAlarmWav,
  getAudioStatus,
  initAudio,
  installAudioUnlock,
  playAlarmSound,
  playClickSound,
  playResetSound,
  playTestSound,
  subscribeAudioStatus,
} from "./audio"

describe("audio", () => {
  beforeEach(() => {
    _resetAudioForTest()
  })

  it("初期状態は uninitialized", () => {
    expect(getAudioStatus()).toBe("uninitialized")
  })

  it("initAudio を呼ぶと running になる (Mock AudioContext)", () => {
    initAudio()
    expect(getAudioStatus()).toBe("running")
  })

  it("playTestSound は AudioContext を初期化して running を返す", () => {
    const status = playTestSound()
    expect(status).toBe("running")
    expect(getAudioStatus()).toBe("running")
  })

  it("playClickSound / playResetSound / playAlarmSound は例外を投げない", () => {
    expect(() => playClickSound()).not.toThrow()
    expect(() => playResetSound()).not.toThrow()
    expect(() => playAlarmSound()).not.toThrow()
  })

  it("subscribeAudioStatus はステータスを通知する", () => {
    const events: string[] = []
    const unsub = subscribeAudioStatus((s) => events.push(s))
    initAudio()
    playTestSound()
    expect(events.length).toBeGreaterThanOrEqual(1)
    expect(events[events.length - 1]).toBe("running")
    unsub()
  })

  it("AudioContext がサポートされない場合は unsupported", () => {
    const original = (globalThis as unknown as { AudioContext: unknown }).AudioContext
    const win = window as unknown as { AudioContext?: unknown; webkitAudioContext?: unknown }
    const originalWin = win.AudioContext
    const originalWinWebkit = win.webkitAudioContext
    ;(globalThis as unknown as { AudioContext: unknown }).AudioContext = undefined
    win.AudioContext = undefined
    win.webkitAudioContext = undefined
    try {
      expect(getAudioStatus()).toBe("unsupported")
    } finally {
      ;(globalThis as unknown as { AudioContext: unknown }).AudioContext = original
      win.AudioContext = originalWin
      win.webkitAudioContext = originalWinWebkit
    }
  })
})

type CtxLike = { state: string; resume: () => Promise<void> }

// 直近に生成された AudioContext (コンストラクタを差し替えて捕捉する)
let lastCreated: unknown = null

function currentCtx(): CtxLike {
  return lastCreated as CtxLike
}

function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  })
  document.dispatchEvent(new Event("visibilitychange"))
}

describe("audio: 画面オフからの復帰 (iPadOS)", () => {
  const Original = (globalThis as unknown as { AudioContext: new () => unknown }).AudioContext
  let uninstall: () => void = () => {}

  beforeEach(() => {
    _resetAudioForTest()
    ;(window as unknown as { AudioContext: unknown }).AudioContext = class extends (Original as new () => object) {
      constructor() {
        super()
        lastCreated = this
      }
    }
    uninstall = installAudioUnlock()
  })

  afterEach(() => {
    uninstall()
    ;(window as unknown as { AudioContext: unknown }).AudioContext = Original
    setVisibility("visible")
  })

  it("復帰後は suspended 表示になり、次のタップで AudioContext を作り直して running に戻る", () => {
    initAudio()
    const first = currentCtx()
    expect(getAudioStatus()).toBe("running")

    setVisibility("hidden")
    setVisibility("visible")
    expect(getAudioStatus()).toBe("suspended")

    document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    expect(currentCtx()).not.toBe(first)
    expect(first.state).toBe("closed")
    expect(getAudioStatus()).toBe("running")
  })

  it("iOS 独自の interrupted 状態でも、音を鳴らすときに resume を試みる", () => {
    initAudio()
    const ctx = currentCtx()
    ctx.state = "interrupted"
    const resume = vi.spyOn(ctx, "resume")
    playClickSound()
    expect(resume).toHaveBeenCalled()
  })

  it("タップ時に interrupted のままなら AudioContext を作り直す", () => {
    initAudio()
    const first = currentCtx()
    first.state = "interrupted"
    document.body.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true }))
    expect(currentCtx()).not.toBe(first)
    expect(getAudioStatus()).toBe("running")
  })
})

describe("audio: アラームは <audio> 要素で鳴らす", () => {
  let play: ReturnType<typeof vi.fn>
  const originalCreate = URL.createObjectURL
  const originalRevoke = URL.revokeObjectURL

  beforeEach(() => {
    _resetAudioForTest()
    URL.createObjectURL = vi.fn(() => "blob:alarm")
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLMediaElement.prototype, "load")
    play = vi.fn(() => Promise.resolve())
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(play as () => Promise<void>)
  })

  afterEach(() => {
    _resetAudioForTest()
    URL.createObjectURL = originalCreate
    URL.revokeObjectURL = originalRevoke
    vi.mocked(HTMLMediaElement.prototype.load).mockClear()
    vi.mocked(HTMLMediaElement.prototype.play).mockImplementation(() => Promise.resolve())
  })

  it("タップ後なら <audio> 要素の play() で鳴らす", () => {
    initAudio()
    expect(HTMLMediaElement.prototype.load).toHaveBeenCalled()
    playAlarmSound()
    expect(play).toHaveBeenCalledTimes(1)
  })

  it("play() が失敗したら Web Audio にフォールバックする", async () => {
    vi.useFakeTimers()
    try {
      initAudio()
      play.mockImplementation(() => Promise.reject(new Error("NotAllowedError")))
      const proto = (globalThis as unknown as { AudioContext: { prototype: { createOscillator: () => unknown } } })
        .AudioContext.prototype
      const spy = vi.spyOn(proto, "createOscillator")
      playAlarmSound()
      await Promise.resolve()
      await Promise.resolve()
      vi.advanceTimersByTime(5000)
      expect(spy).toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it("buildAlarmWav は妥当な WAV ヘッダを持つ", () => {
    const buf = buildAlarmWav()
    const view = new DataView(buf)
    const tag = (o: number) => String.fromCharCode(...new Uint8Array(buf, o, 4))
    expect(tag(0)).toBe("RIFF")
    expect(tag(8)).toBe("WAVE")
    expect(tag(36)).toBe("data")
    expect(view.getUint32(40, true)).toBe(buf.byteLength - 44)
    // 約 6 秒 (22050Hz, 16bit mono)
    expect(buf.byteLength).toBeGreaterThan(22050 * 2 * 5)
  })
})

