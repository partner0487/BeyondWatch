import { useEffect, useRef, useState } from 'react'
import { appVersion, checkUpdateResult, isAutostart, setAutostart, setSkipIntro, skipIntro, UPDATE_FOUND } from '../lib/desktop.ts'
import { sound } from '../lib/sound.ts'
import { theme, type ThemePref } from '../lib/theme.ts'
import { updateVisionSettings, useVisionSettings, type VisionSettings } from '../lib/vision.ts'
import './SettingsMenu.css'

type Item = { key: keyof VisionSettings; label: string; hint: string }
type UpdState = 'idle' | 'checking' | 'latest' | 'error'
const UPD_TEXT: Record<Exclude<UpdState, 'idle'>, string> = {
  checking: '檢查中…',
  latest: '已是最新版本',
  error: '連不上更新伺服器，稍後再試',
}
const THEME_LABEL: Record<ThemePref, string> = { system: '跟隨系統', light: '淺色', dark: '深色' }
const MASTER: Item = { key: 'enabled', label: '自動偵測', hint: '辨識遊戲畫面（Tab 計分面板、禁用、預選），英雄、地圖、牌位自動填進陣容推薦' }
const DETECT: Item[] = [
  { key: 'overlay', label: 'Tab 浮動視窗', hint: '按住 Tab、禁用投票時在遊戲上顯示推薦，單螢幕不用切出遊戲' },
]

/** 桌面版右上角的齒輪：辨識選項、開機自動啟動 */
export default function SettingsMenu() {
  const settings = useVisionSettings()
  const [open, setOpen] = useState(false)
  // 開機自動啟動：狀態存在 Windows 的啟動項目，不是網頁設定
  const [autostart, setAutostartState] = useState<boolean | null>(null)
  const box = useRef<HTMLDivElement>(null)
  // 外觀與音效：桌面版收進這裡，上方列才不會太擠
  const [themePref, setThemePref] = useState(theme.pref)
  const [soundOn, setSoundOn] = useState(sound.enabled)
  const [skip, setSkip] = useState(skipIntro)
  useEffect(() => theme.subscribe(setThemePref), [])
  useEffect(() => sound.subscribe(setSoundOn), [])

  useEffect(() => {
    isAutostart().then(setAutostartState, () => {})
  }, [])
  // 版本與手動檢查更新：找到新版就叫出右下角的更新提醒（可以一鍵更新）並關掉選單
  const [version, setVersion] = useState<string | null>(null)
  const [upd, setUpd] = useState<UpdState>('idle')
  useEffect(() => {
    appVersion().then(setVersion, () => {})
  }, [])
  const checkNow = async () => {
    setUpd('checking')
    const r = await checkUpdateResult()
    if (typeof r === 'object') {
      window.dispatchEvent(new CustomEvent(UPDATE_FOUND, { detail: r }))
      setUpd('idle')
      setOpen(false)
    } else {
      setUpd(r)
    }
  }
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const check = (it: Item, disabled = false) => (
    <label key={it.key} className={`set-item${disabled ? ' off' : ''}`}>
      <input
        type="checkbox"
        checked={!!settings[it.key]}
        disabled={disabled}
        onChange={(e) => updateVisionSettings({ [it.key]: e.target.checked })}
      />
      <span>
        {it.label}
        <small>{it.hint}</small>
      </span>
    </label>
  )

  return (
    <div className="settings" ref={box}>
      <button className="icon-btn" aria-pressed={open} aria-haspopup="true" title="設定" onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
        <span>設定</span>
      </button>
      {open && (
        <div className="settings-pop" role="menu">
          <h4>遊戲辨識</h4>
          {check(MASTER)}
          {DETECT.map((it) => check(it, !settings.enabled))}
          <h4>外觀</h4>
          <div className="set-theme seg" role="radiogroup" aria-label="主題">
            {(['system', 'light', 'dark'] as ThemePref[]).map((p) => (
              <button key={p} role="radio" aria-checked={themePref === p} onClick={() => theme.set(p)}>
                {THEME_LABEL[p]}
              </button>
            ))}
          </div>
          <label className="set-item">
            <input type="checkbox" checked={soundOn} onChange={(e) => sound.setEnabled(e.target.checked)} />
            <span>
              音效
              <small>首頁大招充能、進入的聲音</small>
            </span>
          </label>
          <h4>一般</h4>
          <label className="set-item">
            <input
              type="checkbox"
              checked={skip}
              onChange={(e) => {
                setSkipIntro(e.target.checked)
                setSkip(e.target.checked)
              }}
            />
            <span>
              略過開場畫面
              <small>開啟 BeyondWatch 時直接進入陣容推薦（遊戲執行中本來就會略過）</small>
            </span>
          </label>
          {autostart !== null && (
            <label className="set-item">
              <input
                type="checkbox"
                checked={autostart}
                onChange={(e) => {
                  const on = e.target.checked
                  setAutostartState(on)
                  setAutostart(on).catch(() => isAutostart().then(setAutostartState, () => {}))
                }}
              />
              <span>
                開機自動啟動
                <small>開機後自動開啟 BeyondWatch，視窗先縮到工作列</small>
              </span>
            </label>
          )}
          <div className="set-update">
            <span>
              版本 {version ?? '—'}
              {upd !== 'idle' && <small className={upd === 'error' ? 'err' : undefined}>{UPD_TEXT[upd]}</small>}
            </span>
            <button className="link" disabled={upd === 'checking'} onClick={() => void checkNow()}>
              檢查更新
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
