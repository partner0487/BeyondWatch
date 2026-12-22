import { useEffect, useState } from 'react'
import { theme, type ThemePref } from '../lib/theme.ts'

const NEXT: Record<ThemePref, ThemePref> = { system: 'light', light: 'dark', dark: 'system' }
const LABEL: Record<ThemePref, string> = { system: '跟隨系統', light: '淺色', dark: '深色' }

/** 按一下輪流切換：跟隨系統 → 淺色 → 深色 */
export default function ThemeToggle() {
  const [pref, setPref] = useState(theme.pref)
  useEffect(() => theme.subscribe(setPref), [])
  const title = `外觀：${LABEL[pref]}（按一下換成${LABEL[NEXT[pref]]}）`
  return (
    <button className="sound-toggle" onClick={() => theme.set(NEXT[pref])} aria-label={title} title={title}>
      <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {pref === 'system' && (
          <>
            <rect x="3" y="4" width="18" height="12" rx="2" />
            <path d="M8 20h8M12 16v4" />
          </>
        )}
        {pref === 'light' && (
          <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
          </>
        )}
        {pref === 'dark' && <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />}
      </svg>
    </button>
  )
}
