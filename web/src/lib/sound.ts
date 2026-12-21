/**
 * 網站音效（Web Audio）。
 * 瀏覽器規定：使用者在頁面上點擊或按鍵之前不能出聲（滑鼠移動不算），
 * 所以第一次進站、還沒點過任何東西時，指到大招不會有聲音；點一下或按任一鍵後就正常。
 */
const KEY = 'bw-sound'
/** 音量（0～1）。ult-ready.mp3 已先降到約 -22 LUFS（原始檔在 assets-src/sfx/） */
const READY_VOLUME = 0.9
const FIRE_VOLUME = 0.35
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

  /** 施放大招：往上掃的噪音「咻」＋低頻「碰」 */
  fire() {
    if (!enabled) return
    // 施放一定是點擊或按鍵觸發，這時可以 resume（resume 是非同步，排好的聲音會在恢復後立刻播出）
    const c = audio()
    void c.resume()
    const t = c.currentTime
    stopReady(0.15)
    const out = c.createGain()
    out.gain.value = FIRE_VOLUME
    out.connect(c.destination)

    const len = 0.9
    const noise = c.createBuffer(1, c.sampleRate * len, c.sampleRate)
    const d = noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    const ns = c.createBufferSource()
    ns.buffer = noise
    const bp = c.createBiquadFilter()
    bp.type = 'bandpass'
    bp.Q.value = 1.2
    bp.frequency.setValueAtTime(400, t)
    bp.frequency.exponentialRampToValueAtTime(5000, t + 0.45)
    const ng = c.createGain()
    ng.gain.setValueAtTime(0.0001, t)
    ng.gain.exponentialRampToValueAtTime(0.9, t + 0.35)
    ng.gain.exponentialRampToValueAtTime(0.0001, t + len)
    ns.connect(bp).connect(ng).connect(out)
    ns.start(t)

    const osc = c.createOscillator()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(140, t + 0.3)
    osc.frequency.exponentialRampToValueAtTime(40, t + 0.9)
    const og = c.createGain()
    og.gain.setValueAtTime(0.0001, t + 0.3)
    og.gain.exponentialRampToValueAtTime(1, t + 0.34)
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.95)
    osc.connect(og).connect(out)
    osc.start(t + 0.3)
    osc.stop(t + 1)
  },
}
