import { useEffect, useState } from 'react'
import { checkUpdate, LATEST_SETUP_URL, type UpdateInfo } from '../lib/desktop.ts'
import './UpdateNotice.css'

/** 只在桌面版掛載：開啟時查一次 GitHub 有沒有新版，有就在右下角提醒 */
export default function UpdateNotice() {
  const [info, setInfo] = useState<UpdateInfo | null>(null)
  const [closed, setClosed] = useState(false)

  useEffect(() => {
    let alive = true
    // 晚幾秒再查，不跟開啟畫面、遊戲偵測搶時間
    const t = setTimeout(() => {
      checkUpdate().then((u) => {
        if (alive) setInfo(u)
      })
    }, 3000)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [])

  if (!info || closed) return null
  return (
    <div className="update-notice" role="status">
      <button className="update-close" onClick={() => setClosed(true)} aria-label="關閉" title="這次先不要">
        ×
      </button>
      <strong>有新版本 {info.latest}</strong>
      <span className="update-cur">目前是 {info.current}</span>
      {info.notes && <p className="update-notes">{info.notes}</p>}
      <div className="update-actions">
        <a className="update-get" href={LATEST_SETUP_URL}>
          下載新版
        </a>
        <a className="update-more" href={info.url}>
          更新內容
        </a>
      </div>
      <p className="update-hint">下載後執行安裝檔就會直接更新，設定和紀錄都會保留。</p>
    </div>
  )
}
