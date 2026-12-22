import { useEffect, useState } from 'react'
import { isCompact, isPinned, onWindowResized, setCompact, setPinned, TOGGLE_HOTKEY } from '../lib/desktop.ts'

/** 桌面版導覽列右側：置頂、精簡模式（網站版不顯示） */
export default function DesktopControls() {
  const [pinned, setPinnedState] = useState(false)
  const [compact, setCompactState] = useState(false)
  // 重新整理（F5）後視窗可能還在置頂，按鈕要跟上
  useEffect(() => {
    isPinned().then(setPinnedState, () => {})
  }, [])
  // 精簡按鈕跟著視窗實際的樣子：精簡後又手動最大化、拉寬，就不再是精簡模式
  useEffect(() => {
    const sync = () => void isCompact().then(setCompactState, () => {})
    sync()
    let off: (() => void) | undefined
    let alive = true
    onWindowResized(sync).then(
      (un) => (alive ? (off = un) : un()),
      () => {},
    )
    return () => {
      alive = false
      off?.()
    }
  }, [])
  return (
    <div className="desktop-controls">
      <button
        className="icon-btn"
        aria-pressed={pinned}
        title={pinned ? '取消置頂' : `置頂（遊戲要設成無邊框視窗）；${TOGGLE_HOTKEY} 顯示／隱藏`}
        onClick={() => {
          setPinnedState(!pinned)
          void setPinned(!pinned)
        }}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 17v5" />
          <path d="M9 10.76V6h6v4.76a2 2 0 0 0 1.11 1.79l1.78.9A2 2 0 0 1 19 15.24V16H5v-.76a2 2 0 0 1 1.11-1.79l1.78-.9A2 2 0 0 0 9 10.76z" fill={pinned ? 'currentColor' : 'none'} />
          <path d="M8 6h8" />
        </svg>
        <span>置頂</span>
      </button>
      <button
        className="icon-btn"
        aria-pressed={compact}
        title={compact ? '恢復寬度' : '精簡模式：縮成窄長條，放在螢幕側邊'}
        onClick={async () => {
          // 以視窗實際的樣子為準（按鈕狀態可能還沒跟上）
          const on = !(await isCompact().catch(() => compact))
          setCompactState(on)
          await setCompact(on).catch(() => {})
        }}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <path d={compact ? 'M9 4v16' : 'M15 4v16'} />
        </svg>
        <span>精簡</span>
      </button>
    </div>
  )
}
