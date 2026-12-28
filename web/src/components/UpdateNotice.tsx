import { useEffect, useState } from 'react'
import { checkUpdate, installUpdate, LATEST_SETUP_URL, UPDATE_FOUND, type UpdateInfo } from '../lib/desktop.ts'
import './UpdateNotice.css'
import { t } from '../lib/i18n.ts'

type Step = { kind: 'idle' } | { kind: 'downloading'; ratio: number | null } | { kind: 'installing' } | { kind: 'failed' }

/** 只在桌面版掛載：開啟時查一次有沒有新版，有就在右下角提醒，按一下自動更新；設定裡手動檢查找到新版也會叫出來 */
export default function UpdateNotice() {
  const [info, setInfo] = useState<UpdateInfo | null>(null)
  const [closed, setClosed] = useState(false)
  const [step, setStep] = useState<Step>({ kind: 'idle' })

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
  useEffect(() => {
    const onFound = (e: Event) => {
      setInfo((e as CustomEvent<UpdateInfo>).detail)
      setClosed(false)
      setStep({ kind: 'idle' })
    }
    window.addEventListener(UPDATE_FOUND, onFound)
    return () => window.removeEventListener(UPDATE_FOUND, onFound)
  }, [])

  if (!info || closed) return null

  const update = async () => {
    setStep({ kind: 'downloading', ratio: null })
    try {
      await installUpdate((ratio) => setStep(ratio === 1 ? { kind: 'installing' } : { kind: 'downloading', ratio }))
      // Windows 上安裝程式啟動後 App 就會關掉；走到這裡代表還沒關，先顯示安裝中
      setStep({ kind: 'installing' })
    } catch {
      setStep({ kind: 'failed' })
    }
  }

  const busy = step.kind === 'downloading' || step.kind === 'installing'
  return (
    <div className="update-notice" role="status">
      {!busy && (
        <button className="update-close" onClick={() => setClosed(true)} aria-label={t('關閉', 'Close')} title={t('這次先不要', 'Not now')}>
          ×
        </button>
      )}
      <strong>{t(`有新版本 ${info.latest}`, `Version ${info.latest} available`)}</strong>
      <span className="update-cur">{t(`目前是 ${info.current}`, `You have ${info.current}`)}</span>
      {info.notes && <p className="update-notes">{info.notes}</p>}

      {step.kind === 'downloading' && (
        <div className="update-progress">
          <div className="update-bar">
            <div
              className={step.ratio === null ? 'indeterminate' : undefined}
              style={step.ratio === null ? undefined : { width: `${Math.round(step.ratio * 100)}%` }}
            />
          </div>
          <span>{t('下載中', 'Downloading')}{step.ratio === null ? '…' : ` ${Math.round(step.ratio * 100)}%`}</span>
        </div>
      )}
      {step.kind === 'installing' && <p className="update-hint">{t('下載完成，正在安裝，裝好會自動重新開啟…', 'Downloaded. Installing; the app will restart when done…')}</p>}

      {!busy && (
        <div className="update-actions">
          {info.auto && step.kind !== 'failed' ? (
            <button className="update-get" onClick={update}>
              {t('立即更新', 'Update now')}
            </button>
          ) : (
            <a className="update-get" href={LATEST_SETUP_URL}>
              {t('下載新版', 'Download')}
            </a>
          )}
          <a className="update-more" href={info.url}>
            {t('更新內容', 'What’s new')}
          </a>
        </div>
      )}
      {step.kind === 'failed' && <p className="update-hint update-err">{t('自動更新失敗，可以改用「下載新版」手動安裝。', 'Auto-update failed. Use “Download” to install manually.')}</p>}
      {step.kind === 'idle' && (
        <p className="update-hint">
          {info.auto
            ? t('按下後會自動下載、安裝並重新開啟，設定和紀錄都會保留。', 'Downloads, installs and restarts automatically. Your settings are kept.')
            : t('下載後執行安裝檔就會直接更新，設定和紀錄都會保留。', 'Run the downloaded installer to update. Your settings are kept.')}
        </p>
      )}
    </div>
  )
}
