import { useEffect, useState } from 'react'
import Brand from '../components/Brand.tsx'
import { useNavigate } from 'react-router'
import SoundToggle from '../components/SoundToggle.tsx'
import UltMeter from '../components/UltMeter.tsx'
import { gameRunning, isDesktop, skipIntro } from '../lib/desktop.ts'
import './Landing.css'
import { isEn, t } from '../lib/i18n.ts'

// 只在程式剛開啟時檢查一次；之後從導覽列回到首頁就照常顯示
let launchChecked = false

/** 沒有滑鼠的裝置（手機、平板）：大招自動充能，點一下進入 */
const touchOnly = typeof window !== 'undefined' && window.matchMedia('(hover: none)').matches

export default function Landing() {
  const navigate = useNavigate()
  // 桌面版剛開啟：略過開場或遊戲正在跑就直接進陣容推薦，檢查完之前不畫開場畫面（避免閃一下）
  const [checking, setChecking] = useState(isDesktop && !launchChecked)
  useEffect(() => {
    if (!checking) return
    launchChecked = true
    // 設定裡開了「略過開場畫面」：直接進陣容推薦
    if (skipIntro()) {
      navigate('/draft', { replace: true })
      return
    }
    let alive = true
    gameRunning().then((running) => {
      if (!alive) return
      if (running) navigate('/draft', { replace: true })
      else setChecking(false)
    })
    return () => {
      alive = false
    }
  }, [checking, navigate])
  if (checking) return <main className="landing force-dark" />
  return (
    <main className="landing force-dark">
      <div className="landing-bg" aria-hidden="true" />
      <SoundToggle className="landing-sound" />
      <header className="landing-title">
        <h1>
          <Brand />
        </h1>
        <p>{t('鬥陣特攻 ‧ 陣容推薦 ‧ 英雄數據 ‧ 禁用推薦', 'Overwatch ‧ Draft ‧ Hero Stats ‧ Ban Picks')}</p>
      </header>
      <div className="landing-ult">
        <UltMeter onFire={() => navigate('/draft')} />
        <p className="landing-hint">
          {touchOnly ? (
            t('點一下進入', 'Tap to enter')
          ) : isEn ? (
            <>
              Move your mouse to the ultimate; when it’s full, click or press <kbd>Q</kbd> to enter
            </>
          ) : (
            <>
              把滑鼠移向大招，充滿後點擊或按 <kbd>Q</kbd> 進入
            </>
          )}
        </p>
      </div>
    </main>
  )
}
