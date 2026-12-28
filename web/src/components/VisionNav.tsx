import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router'
import { loadSettings, onVisionMatch } from '../lib/vision.ts'

/**
 * 桌面版：禁用階段（不用按 Tab）自動切到陣容推薦，推薦禁用就在那一頁最上面，地圖、禁用結果會自動填。
 * 開著「Tab 浮動視窗」時，按 Tab 看到計分面板也切過去（快速對戰沒有禁用階段）。陣容推薦頁在背景一直執行，沒切過去也照樣自動填入、更新浮動視窗。
 * 每一場只自動切一次，之後手動換頁不會被拉回來。
 */
export default function VisionNav() {
  const navigate = useNavigate()
  /** 這一場已經自動切過（場次編號） */
  const sent = useRef(0)

  useEffect(
    () =>
      onVisionMatch((m) => {
        const s = loadSettings()
        const want = m.phase === 'ban' || (s.overlay && m.board)
        if (!s.enabled || !want || sent.current === m.game) return
        sent.current = m.game
        if (window.location.pathname !== '/draft') navigate('/draft')
      }),
    [navigate],
  )
  return null
}
