import { useEffect, useState } from 'react'
import './UpdateNotice.css'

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
      <button className="update-close" onClick={() => setClosed(true)} aria-label="關閉" title="關閉">
        ×
      </button>
      <strong>浮動視窗被遊戲蓋住了</strong>
      <p className="update-notes">
        遊戲目前是「全螢幕」模式，這個模式下任何視窗都蓋不上去，所以按 Tab 看不到推薦。請到遊戲的「選項 → 影像 →
        顯示模式」改成「無邊框視窗」，畫面一樣是全螢幕。
      </p>
      <p className="update-hint">畫面辨識和陣容推薦照常運作，只有浮動視窗看不到。</p>
    </div>
  )
}
