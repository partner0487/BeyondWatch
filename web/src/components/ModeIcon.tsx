import type { CSSProperties } from 'react'
import { MAP_MODE_LABEL } from '../data/labels.ts'
import './ModeIcon.css'

/** 地圖模式圖示（控制、護送、混合、推進、閃點） */
export default function ModeIcon({ mode }: { mode: string }) {
  const label = MAP_MODE_LABEL[mode] ?? mode
  return <span className="mode-icon" role="img" aria-label={label} title={label} style={{ '--icon': `url(/modes/${mode}.png)` } as CSSProperties} />
}
