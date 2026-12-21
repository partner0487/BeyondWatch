/**
 * 網站音效（Web Audio）。
 * 瀏覽器規定：使用者在頁面上點擊或按鍵之前不能出聲（滑鼠移動不算），
 * 所以第一次進站、還沒點過任何東西時，指到大招不會有聲音；點一下或按任一鍵後就正常。
 */
const KEY = 'bw-sound'
/** 音量（0～1）。ult-ready.mp3 已先降到約 -22 LUFS（原始檔在 assets-src/sfx/） */
const READY_VOLUME = 0.9
let ctx: AudioContext | null = null
let readyBuf: AudioBuffer | null = null
/** 正在播的充滿音效（3 秒長：再次充滿時先停掉，施放時淡出） */
let readyVoice: { src: AudioBufferSourceNode; gain: GainNode } | null = null
let enabled = localStorage.getItem(KEY) !== 'off'
const listeners = new Set<(on: boolean) => void>()

function audio() {
  if (!ctx) {
    ctx = new AudioContext()
    fetch(`${import.meta.env.BASE_URL}sfx/ult-ready.mp3`)
      .then((r) => r.arrayBuffer())
      .then((b) => ctx!.decodeAudioData(b))
      .then((buf) => (readyBuf = buf))
      .catch(() => {})
  }
  return ctx
}

/** 第一次點擊／按鍵時解鎖音效 */
function unlock() {
  void audio().resume()
}
if (typeof window !== 'undefined') {
  for (const ev of ['pointerdown', 'keydown'] as const) window.addEventListener(ev, unlock, { capture: true, passive: true })
}

/** 淡出並停止正在播的充滿音效 */
function stopReady(fade: number) {
  if (!readyVoice || !ctx) return
  const { src, gain } = readyVoice
  const t = ctx.currentTime
  gain.gain.cancelScheduledValues(t)
  gain.gain.setValueAtTime(gain.gain.value, t)
  gain.gain.linearRampToValueAtTime(0, t + fade)
  src.stop(t + fade + 0.02)
  readyVoice = null
}

const canPlay = () => enabled && ctx?.state === 'running'

export const sound = {
  get enabled() {
    return enabled
  },
  setEnabled(on: boolean) {
    enabled = on
    localStorage.setItem(KEY, on ? 'on' : 'off')
    if (on) unlock()
    listeners.forEach((f) => f(on))
  },
  subscribe(f: (on: boolean) => void) {
    listeners.add(f)
    return () => void listeners.delete(f)
  },
  /** 先建立 AudioContext、預載音檔（不會出聲） */
  preload() {
    audio()
  },

  /** 大招充滿 */
  ready() {
    if (!canPlay() || !readyBuf) return
    const c = ctx!
    stopReady(0.05)
    const src = c.createBufferSource()
    const gain = c.createGain()
    src.buffer = readyBuf
    gain.gain.value = READY_VOLUME
    src.connect(gain).connect(c.destination)
    src.onended = () => {
      if (readyVoice?.src === src) readyVoice = null
    }
    src.start()
    readyVoice = { src, gain }
  },
}
