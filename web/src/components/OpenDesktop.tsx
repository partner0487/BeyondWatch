import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import './OpenDesktop.css'
import { t } from '../lib/i18n.ts'

/**
 * 網站右上角「開啟桌面版」：用 beyondwatch:// 叫出已安裝的桌面版並跳到同一頁。
 * 瀏覽器不讓網站知道有沒有裝，所以只能試著開：1.5 秒內網頁沒失去焦點（瀏覽器沒跳出「要開啟 BeyondWatch 嗎？」），
 * 就當作還沒安裝，提示下載。
 */
export default function OpenDesktop() {
  const { pathname } = useLocation()
  const [hint, setHint] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => () => window.clearTimeout(timer.current), [])
  useEffect(() => {
    if (!hint) return
    const close = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setHint(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [hint])

  const open = () => {
    setHint(false)
    let left = false
    const onBlur = () => (left = true)
    window.addEventListener('blur', onBlur, { once: true })
    // 桌面版認得 draft、heroes、bans、player、player/名字-1234
    const page = pathname.replace(/^\/+|\/+$/g, '') || 'draft'
    location.href = 'beyondwatch://' + page
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      window.removeEventListener('blur', onBlur)
      if (!left && document.visibilityState === 'visible') setHint(true)
    }, 1500)
  }

  return (
    <div className="od" ref={box}>
      <button className="icon-btn" title={t('在已安裝的桌面版開啟這一頁', 'Open this page in the installed desktop app')} onClick={open}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="4" width="18" height="13" rx="2" />
          <path d="M8 21h8M12 17v4" />
        </svg>
        <span>{t('開啟桌面版', 'Open App')}</span>
      </button>
      {hint && (
        <div className="od-pop" role="status">
          <b>{t('沒有反應嗎？', 'Nothing happened?')}</b>
          <p>
            {t(
              '可能還沒安裝桌面版，或桌面版是 0.2.7 以前的舊版（舊版不能從網站開啟，更新後就可以）。',
              'The desktop app may not be installed, or it is older than 0.2.7 (older versions can’t be opened from the site; update it first).',
            )}
          </p>
          <a className="download-btn" href="/download/BeyondWatch-setup.exe" download onClick={() => setHint(false)}>
            {t('下載桌面版', 'Download App')}
          </a>
        </div>
      )}
    </div>
  )
}
