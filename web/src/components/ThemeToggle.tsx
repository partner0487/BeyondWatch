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
          // 半黑半白的圓：自動跟著系統切換亮暗（螢幕圖示留給「開啟桌面版」）
          <>
            <circle cx="12" cy="12" r="9" />
            <path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" stroke="none" />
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
