import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router'
import { loadSettings, onVisionMatch } from '../lib/vision.ts'

/**
 * 桌面版：禁用階段自動換頁（不用按 Tab）。
 * 看到「禁用英雄」投票畫面 → 禁用推薦（帶上地圖）；看到禁用結果或比賽開始 → 回陣容推薦。
 * 每一場只自動跳一次，之後手動換頁不會被拉回來。
 */
export default function VisionNav() {
  const navigate = useNavigate()
  /** 這一場已經自動跳到禁用推薦（場次編號） */
  const sentToBans = useRef(0)
  /** 這一場已經自動跳回陣容推薦 */
  const sentBack = useRef(0)

  useEffect(
    () =>
      onVisionMatch((m) => {
        if (!loadSettings().autoFill) return
        if (m.phase === 'ban') {
          if (sentToBans.current !== m.game) {
            sentToBans.current = m.game
            navigate(`/bans${m.map ? `?map=${m.map}` : ''}`)
          } else if (window.location.pathname === '/bans' && m.map && !window.location.search.includes(`map=${m.map}`)) {
            // 地圖比投票畫面晚讀到：補進網址
            navigate(`/bans?map=${m.map}`, { replace: true })
          }
          return
        }
        // 禁用結果出來或比賽開始：這一場是我們帶去禁用推薦的，就帶回陣容推薦（禁用、地圖會自動填）
        if (sentToBans.current === m.game && sentBack.current !== m.game && window.location.pathname === '/bans') {
          sentBack.current = m.game
          navigate('/draft')
        }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [navigate],
  )
  return null
}
