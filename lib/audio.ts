// Web Audio API based sound generation for iOS/iPadOS compatibility.
// iOS requires AudioContext to be created/resumed inside a user gesture.
//
// iPadOS で画面オフ → 復帰すると、AudioContext が "interrupted" になったり、
// state は "running" なのに無音のまま (ゾンビ状態) になったりする。
// そのため:
//   1. 復帰を検知したら resume を試み、次のタップで AudioContext を作り直す
//   2. タップのたびに (初回だけでなく) アンロック処理を行う
//   3. アラームは <audio> 要素で鳴らす (一度ユーザー操作内で load() しておけば、
//      以後はタップなしでも再生でき、消音モードの影響も受けない)。
//      失敗したときだけ Web Audio にフォールバックする。

let audioContext: AudioContext | null = null
/** 画面オフ等から復帰した後。次のユーザー操作で AudioContext を作り直す */
let needsRecreate = false
let wasHidden = false

let alarmElement: HTMLAudioElement | null = null
let alarmUrl: string | null = null
let alarmUnlocked = false

export type AudioStatus =
  | "uninitialized" // まだユーザー操作されていない
  | "running" // 音は鳴らせる
  | "suspended" // ブラウザによりサスペンド中 (タップで復帰要)
  | "unsupported" // Web Audio 自体が使えない

function getCtor(): typeof AudioContext | null {
  if (typeof window === "undefined") return null
  const w = window as unknown as {
    AudioContext?: typeof AudioContext
    webkitAudioContext?: typeof AudioContext
  }
  return w.AudioContext ?? w.webkitAudioContext ?? null
}

function tryResume(ctx: AudioContext) {
  try {
    const p = ctx.resume()
    if (p && typeof p.then === "function") p.then(emitStatus, emitStatus)
  } catch {
    // ignore
  }
}

function getAudioContext(): AudioContext {
  const Ctor = getCtor()
  if (!Ctor) {
    throw new Error("AudioContext is not supported")
  }
  if (!audioContext || audioContext.state === "closed") {
    audioContext = new Ctor()
    try {
      audioContext.addEventListener?.("statechange", emitStatus)
    } catch {
      // ignore
    }
  }
  // "suspended" だけでなく iOS 独自の "interrupted" も含めて再開を試みる
  if (audioContext.state !== "running") {
    tryResume(audioContext)
  }
  return audioContext
}

/**
 * 現在の AudioContext の状態を返す。
 * UI に「音が鳴るか」を表示するために使う。
 */
export function getAudioStatus(): AudioStatus {
  if (!getCtor()) return "unsupported"
  if (!audioContext || audioContext.state === "closed") return "uninitialized"
  if (audioContext.state === "running" && !needsRecreate) return "running"
  return "suspended"
}

/** 状態購読 (UI に再描画させたい場合用) */
type Listener = (status: AudioStatus) => void
const listeners = new Set<Listener>()

export function subscribeAudioStatus(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function emitStatus() {
  const status = getAudioStatus()
  listeners.forEach((l) => l(status))
}

/** iOS のアンロック用に、ユーザー操作内で無音を1サンプル鳴らす */
function playSilence(ctx: AudioContext) {
  try {
    const buffer = ctx.createBuffer(1, 1, 22050)
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.connect(ctx.destination)
    source.start(0)
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// アラーム音 (WAV を JS で合成して <audio> 要素で鳴らす)
// ---------------------------------------------------------------------------

const ALARM_SAMPLE_RATE = 22050
const ALARM_ROUNDS = 3
const ALARM_ROUND_INTERVAL = 2 // 秒

type Note = { freq: number; start: number; peak: number; duration: number }

function alarmNotes(): Note[] {
  const notes: Note[] = []
  for (let round = 0; round < ALARM_ROUNDS; round++) {
    const base = round * ALARM_ROUND_INTERVAL
    ;[523.25, 659.25, 783.99].forEach((freq, i) =>
      notes.push({ freq, start: base + i * 0.2, peak: 0.3, duration: 0.6 })
    )
    ;[659.25, 783.99, 1046.5].forEach((freq, i) =>
      notes.push({ freq, start: base + 0.7 + i * 0.2, peak: 0.25, duration: 0.8 })
    )
  }
  return notes
}

/** Web Audio 版と同じ和音 (×3 回) を 16bit mono WAV として生成する */
export function buildAlarmWav(): ArrayBuffer {
  const notes = alarmNotes()
  const totalSeconds = Math.max(...notes.map((n) => n.start + n.duration)) + 0.1
  const sampleCount = Math.ceil(totalSeconds * ALARM_SAMPLE_RATE)
  const mix = new Float32Array(sampleCount)
  const attack = 0.05

  for (const note of notes) {
    const startIdx = Math.floor(note.start * ALARM_SAMPLE_RATE)
    const len = Math.floor(note.duration * ALARM_SAMPLE_RATE)
    const ratio = 0.001 / note.peak
    for (let j = 0; j < len && startIdx + j < sampleCount; j++) {
      const t = j / ALARM_SAMPLE_RATE
      const env =
        t < attack
          ? (note.peak * t) / attack
          : note.peak * Math.pow(ratio, (t - attack) / (note.duration - attack))
      mix[startIdx + j] += env * Math.sin(2 * Math.PI * note.freq * t)
    }
  }

  const buffer = new ArrayBuffer(44 + sampleCount * 2)
  const view = new DataView(buffer)
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i))
  }
  writeStr(0, "RIFF")
  view.setUint32(4, 36 + sampleCount * 2, true)
  writeStr(8, "WAVE")
  writeStr(12, "fmt ")
  view.setUint32(16, 16, true) // fmt chunk size
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, ALARM_SAMPLE_RATE, true)
  view.setUint32(28, ALARM_SAMPLE_RATE * 2, true) // byte rate
  view.setUint16(32, 2, true) // block align
  view.setUint16(34, 16, true) // bits per sample
  writeStr(36, "data")
  view.setUint32(40, sampleCount * 2, true)
  for (let i = 0; i < sampleCount; i++) {
    const v = Math.max(-1, Math.min(1, mix[i]))
    view.setInt16(44 + i * 2, Math.round(v * 0x7fff), true)
  }
  return buffer
}

/**
 * ユーザー操作内で呼ぶ。アラーム用 <audio> 要素を用意して load() する。
 * iOS ではユーザー操作内で load() した要素は、以後タップなしで play() できる。
 */
function prepareAlarmElement(forceReload: boolean) {
  if (typeof window === "undefined" || typeof Audio === "undefined") return
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return
  try {
    if (!alarmElement) {
      alarmUrl = URL.createObjectURL(new Blob([buildAlarmWav()], { type: "audio/wav" }))
      alarmElement = new Audio()
      alarmElement.preload = "auto"
      alarmElement.setAttribute("x-webkit-airplay", "deny")
      alarmElement.src = alarmUrl
    }
    if ((!alarmUnlocked || forceReload) && alarmElement.paused) {
      alarmElement.load()
      alarmUnlocked = true
    }
  } catch {
    // ignore
  }
}

/**
 * ユーザー操作 (タップ/クリック/キー入力) の中で呼ぶアンロック処理。
 * 何度呼んでもよい。復帰後は AudioContext を作り直す。
 */
export function unlockAudio(): AudioStatus {
  const reload = needsRecreate
  if (getCtor()) {
    try {
      const state = audioContext?.state as string | undefined
      const broken = state !== undefined && state !== "running" && state !== "suspended"
      if (audioContext && (needsRecreate || broken)) {
        const old = audioContext
        audioContext = null
        try {
          old.removeEventListener?.("statechange", emitStatus)
          void old.close().catch(() => {})
        } catch {
          // ignore
        }
      }
      needsRecreate = false
      playSilence(getAudioContext())
    } catch {
      // Silently fail
    }
  }
  prepareAlarmElement(reload)
  emitStatus()
  return getAudioStatus()
}

/**
 * ユーザー操作内で呼ばれる前提の初期化 (unlockAudio の別名)。
 */
export function initAudio(): AudioStatus {
  return unlockAudio()
}

/**
 * ページ全体にアンロック用リスナーと、画面復帰の検知を仕掛ける。
 * 戻り値はクリーンアップ関数。
 */
export function installAudioUnlock(): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") return () => {}

  const onGesture = () => {
    unlockAudio()
  }
  const markResumed = () => {
    if (!audioContext) return
    needsRecreate = true
    // タップがなくてもアラームが鳴るよう、まずは resume を試みる
    tryResume(audioContext)
    emitStatus()
  }
  const onVisibility = () => {
    if (document.visibilityState === "hidden") {
      wasHidden = true
      return
    }
    if (wasHidden) {
      wasHidden = false
      markResumed()
    }
  }
  const onPageShow = (e: PageTransitionEvent) => {
    if (e.persisted) markResumed()
  }

  const gestureEvents = ["touchend", "click", "keydown"] as const
  const opts: AddEventListenerOptions = { capture: true, passive: true }
  gestureEvents.forEach((t) => document.addEventListener(t, onGesture, opts))
  document.addEventListener("visibilitychange", onVisibility)
  window.addEventListener("pageshow", onPageShow)

  return () => {
    gestureEvents.forEach((t) => document.removeEventListener(t, onGesture, opts))
    document.removeEventListener("visibilitychange", onVisibility)
    window.removeEventListener("pageshow", onPageShow)
  }
}

// ---------------------------------------------------------------------------
// 効果音
// ---------------------------------------------------------------------------

export function playClickSound() {
  try {
    const ctx = getAudioContext()
    const oscillator = ctx.createOscillator()
    const gainNode = ctx.createGain()

    oscillator.connect(gainNode)
    gainNode.connect(ctx.destination)

    oscillator.type = "sine"
    oscillator.frequency.setValueAtTime(800, ctx.currentTime)
    oscillator.frequency.exponentialRampToValueAtTime(600, ctx.currentTime + 0.05)

    gainNode.gain.setValueAtTime(0.15, ctx.currentTime)
    gainNode.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08)

    oscillator.start(ctx.currentTime)
    oscillator.stop(ctx.currentTime + 0.08)
  } catch {
    // Silently fail
  } finally {
    emitStatus()
  }
}

function playAlarmWithWebAudio() {
  try {
    for (let round = 0; round < ALARM_ROUNDS; round++) {
      setTimeout(() => {
        try {
          const ctx = getAudioContext()
          const now = ctx.currentTime
          alarmNotes()
            .filter((n) => n.start >= round * ALARM_ROUND_INTERVAL && n.start < (round + 1) * ALARM_ROUND_INTERVAL)
            .forEach((note) => {
              const oscillator = ctx.createOscillator()
              const gainNode = ctx.createGain()
              oscillator.connect(gainNode)
              gainNode.connect(ctx.destination)
              oscillator.type = "sine"
              const startTime = now + note.start - round * ALARM_ROUND_INTERVAL
              oscillator.frequency.setValueAtTime(note.freq, startTime)
              gainNode.gain.setValueAtTime(0, startTime)
              gainNode.gain.linearRampToValueAtTime(note.peak, startTime + 0.05)
              gainNode.gain.exponentialRampToValueAtTime(0.001, startTime + note.duration)
              oscillator.start(startTime)
              oscillator.stop(startTime + note.duration)
            })
        } catch {
          // Silently fail
        } finally {
          emitStatus()
        }
      }, round * ALARM_ROUND_INTERVAL * 1000)
    }
  } catch {
    // Silently fail
  }
}

/** アラーム: <audio> 要素で鳴らし、使えない/失敗したら Web Audio で鳴らす */
export function playAlarmSound() {
  const el = alarmElement
  if (el && alarmUnlocked) {
    try {
      el.currentTime = 0
      const p = el.play()
      if (p && typeof p.then === "function") {
        p.catch(() => playAlarmWithWebAudio())
      }
      return
    } catch {
      // fall through
    }
  }
  playAlarmWithWebAudio()
}

export function playResetSound() {
  try {
    const ctx = getAudioContext()
    const oscillator = ctx.createOscillator()
    const gainNode = ctx.createGain()

    oscillator.connect(gainNode)
    gainNode.connect(ctx.destination)

    oscillator.type = "sine"
    oscillator.frequency.setValueAtTime(500, ctx.currentTime)
    oscillator.frequency.exponentialRampToValueAtTime(300, ctx.currentTime + 0.15)

    gainNode.gain.setValueAtTime(0.12, ctx.currentTime)
    gainNode.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15)

    oscillator.start(ctx.currentTime)
    oscillator.stop(ctx.currentTime + 0.15)
  } catch {
    // Silently fail
  } finally {
    emitStatus()
  }
}

/**
 * 音テスト用の短いビープ。
 * 「音が鳴るかどうか」を確認するために UI から呼ぶ。
 * 戻り値で AudioContext の現在状態を返す。
 */
export function playTestSound(): AudioStatus {
  try {
    const ctx = getAudioContext()
    const oscillator = ctx.createOscillator()
    const gainNode = ctx.createGain()

    oscillator.connect(gainNode)
    gainNode.connect(ctx.destination)

    oscillator.type = "sine"
    oscillator.frequency.setValueAtTime(880, ctx.currentTime)

    gainNode.gain.setValueAtTime(0, ctx.currentTime)
    gainNode.gain.linearRampToValueAtTime(0.2, ctx.currentTime + 0.05)
    gainNode.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4)

    oscillator.start(ctx.currentTime)
    oscillator.stop(ctx.currentTime + 0.4)
  } catch {
    // Silently fail
  } finally {
    emitStatus()
  }
  return getAudioStatus()
}

/** テストやリセット用に内部状態をクリア */
export function _resetAudioForTest() {
  try {
    audioContext?.close()
  } catch {
    // ignore
  }
  audioContext = null
  needsRecreate = false
  wasHidden = false
  try {
    alarmElement?.pause()
  } catch {
    // ignore
  }
  alarmElement = null
  if (alarmUrl && typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(alarmUrl)
  alarmUrl = null
  alarmUnlocked = false
  listeners.clear()
}
