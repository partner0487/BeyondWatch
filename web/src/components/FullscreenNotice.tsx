import { useEffect, useState } from 'react'
import './UpdateNotice.css'
import { t } from '../lib/i18n.ts'

/**
 * 只在桌面版掛載：遊戲用「全螢幕」（獨占）模式時，任何視窗都蓋不上去，Tab 浮動視窗看不到。
 * 桌面版在浮動視窗要出現時偵測到就送 vision-fullscreen，這裡在左下角提醒改成無邊框視窗。
 */
export default function FullscreenNotice() {
  const [on, setOn] = useState(false)
  const [closed, setClosed] = useState(false)

  useEffect(() => {
    let off: (() => void) | undefined
    let alive = true
    void import('@tauri-apps/api/event').then(async ({ listen }) => {
      const un = await listen<boolean>('vision-fullscreen', (e) => {
        setOn(e.payload)
        if (e.payload) setClosed(false)
      })
      if (alive) off = un
      else un()
    })
    return () => {
      alive = false
      off?.()
    }
  }, [])

  if (!on || closed) return null
  return (
    <div className="update-notice fs-notice" role="status">
      <button className="update-close" onClick={() => setClosed(true)} aria-label={t('關閉', 'Close')} title={t('關閉', 'Close')}>
        ×
      </button>
      <strong>{t('浮動視窗被遊戲蓋住了', 'The overlay is hidden behind the game')}</strong>
      <p className="update-notes">
        {t(
          '遊戲目前是「全螢幕」模式，這個模式下任何視窗都蓋不上去，所以按 Tab 看不到推薦。請到遊戲的「選項 → 影像 → 顯示模式」改成「無邊框視窗」，畫面一樣是全螢幕。',
          'The game is in Fullscreen mode, where no window can appear on top, so the Tab overlay can’t be seen. In the game go to Options → Video → Display Mode and choose Borderless Windowed — it still fills the screen.',
        )}
      </p>
      <p className="update-hint">{t('畫面辨識和陣容推薦照常運作，只有浮動視窗看不到。', 'Screen reading and recommendations still work; only the overlay is hidden.')}</p>
    </div>
  )
}
