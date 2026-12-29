import { useCallback, useEffect, useRef, useState } from 'react'
import { sound } from '../lib/sound.ts'
import './UltMeter.css'
import { t } from '../lib/i18n.ts'

const SEGMENTS = 36
const ULT_DIR = `${import.meta.env.BASE_URL}ult/`
const ultSrc = (id: string) => `${ULT_DIR}${id}.png`

/** 換一個跟上次不同的大招圖（圖示清單由 scraper/ult-icons.ts 產生） */
function randomUlt(list: string[], prev: string | null) {
  if (!list.length) return null
  if (list.length === 1) return list[0]
  let id = prev
  while (id === prev) id = list[Math.floor(Math.random() * list.length)]
  return id
}

type Props = { onFire: () => void }

/**
 * 大招充能環：滑鼠越靠近，充能越高；碰到環就是 100%，顯示隨機一個大招。
 * 沒有滑鼠的裝置（手機）自動充能。點擊、Enter 或按 Q 施放。
 */
export default function UltMeter({ onFire }: Props) {
  const ref = useRef<HTMLButtonElement>(null)
  const target = useRef(0)
  const [shown, setShown] = useState(0) // 畫面上的百分比（平滑追上 target）
  const ults = useRef<string[]>([])
  const [ult, setUlt] = useState<string | null>(null)
  const [firing, setFiring] = useState(false)
  const firingRef = useRef(false)
  const ready = shown >= 100

  // 滑鼠距離 → 充能目標值
  useEffect(() => {
    fetch(`${ULT_DIR}index.json`)
      .then((r) => r.json())
      .then((list: string[]) => {
        ults.current = Array.isArray(list) ? list : []
        setUlt((p) => p ?? randomUlt(ults.current, null))
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    sound.preload()
    const touchOnly = window.matchMedia('(hover: none)').matches
    if (touchOnly) {
      const start = performance.now()
      const id = setInterval(() => {
        target.current = Math.min(100, ((performance.now() - start) / 1600) * 100)
        if (target.current >= 100) clearInterval(id)
      }, 30)
      return () => clearInterval(id)
    }
    const onMove = (e: PointerEvent) => {
      const el = ref.current
      if (!el || firingRef.current) return // 施放後固定在大招，不再跟著滑鼠退回 %
      const r = el.getBoundingClientRect()
      const cx = r.left + r.width / 2
      const cy = r.top + r.height / 2
      const radius = r.width / 2
      const d = Math.hypot(e.clientX - cx, e.clientY - cy)
      // 離環最遠的畫面角落 = 0%，碰到環 = 100%
      const far = Math.max(
        ...[[0, 0], [innerWidth, 0], [0, innerHeight], [innerWidth, innerHeight]].map(([x, y]) => Math.hypot(x - cx, y - cy)),
      )
      const t = 1 - Math.max(0, d - radius) / Math.max(1, far - radius)
      target.current = Math.max(0, Math.min(100, t * 100))
    }
    window.addEventListener('pointermove', onMove)
    return () => window.removeEventListener('pointermove', onMove)
  }, [])

  // 數字平滑追上目標，像遊戲裡大招一格一格充
  useEffect(() => {
    let raf = 0
    const tick = () => {
      setShown((v) => {
        const goal = firingRef.current ? 100 : target.current
        if (Math.abs(goal - v) < 0.5) return goal
        return v + (goal - v) * 0.2
      })
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  // 每次充滿都換一個大招
  const wasReady = useRef(false)
  useEffect(() => {
    if (ready && !wasReady.current) {
      setUlt((p) => randomUlt(ults.current, p))
      if (!firingRef.current) sound.ready()
    }
    wasReady.current = ready
  }, [ready])

  const fire = useCallback(() => {
    if (firingRef.current) return
    firingRef.current = true
    target.current = 100
    setShown(100)
    setFiring(true)
    setTimeout(onFire, 700)
  }, [onFire])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'q' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) fire()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fire])

  // 手機（沒有滑鼠）：點畫面任何地方都進入，按鈕、連結（例如音效開關）除外
  useEffect(() => {
    if (!window.matchMedia('(hover: none)').matches) return
    const onTap = (e: MouseEvent) => {
      const hit = (e.target as Element | null)?.closest('button, a')
      if (hit && hit !== ref.current) return
      fire()
    }
    window.addEventListener('click', onTap)
    return () => window.removeEventListener('click', onTap)
  }, [fire])

  const lit = Math.round((shown / 100) * SEGMENTS)
  const pct = Math.floor(shown)

  return (
    <button
      ref={ref}
      className={`ult-meter${ready ? ' is-ready' : ''}${firing ? ' is-firing' : ''}`}
      onClick={fire}
      aria-label={t(`大招充能 ${pct}%，點擊進入網站`, `Ultimate charge ${pct}%, click to enter`)}
    >
      <svg viewBox="-100 -100 200 200" aria-hidden="true">
        <circle className="um-outer" r="90" />
        <g className="um-segments">
          {Array.from({ length: SEGMENTS }, (_, i) => (
            <rect
              key={i}
              className={i < lit ? 'on' : undefined}
              x="-3.4" y="-76" width="6.8" height="15" rx="1.6"
              transform={`rotate(${(i * 360) / SEGMENTS})`}
            />
          ))}
        </g>
        <circle className="um-dash" r="51" />
        {ready && ult ? (
          <image key={ult} className="um-icon" href={ultSrc(ult)} x="-36" y="-36" width="72" height="72" />
        ) : (
          <text className="um-pct" y="12">
            {pct}
            <tspan className="um-pct-sign" dx="2" dy="-1">%</tspan>
          </text>
        )}
        <g className="um-key" transform="translate(0 90)">
          <circle r="14" />
          <text y="6.5">Q</text>
        </g>
      </svg>
    </button>
  )
}
