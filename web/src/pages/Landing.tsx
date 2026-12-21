import { useNavigate } from 'react-router'
import SoundToggle from '../components/SoundToggle.tsx'
import UltMeter from '../components/UltMeter.tsx'
import './Landing.css'

export default function Landing() {
  const navigate = useNavigate()
  return (
    <main className="landing">
      <div className="landing-bg" aria-hidden="true" />
      <SoundToggle className="landing-sound" />
      <header className="landing-title">
        <h1>
          BEYOND<span>WATCH</span>
        </h1>
        <p>鬥陣特攻 2 ‧ 陣容推薦 ‧ 英雄數據 ‧ 禁用推薦</p>
      </header>
      <div className="landing-ult">
        <UltMeter onFire={() => navigate('/draft')} />
        <p className="landing-hint">把滑鼠移向大招，充滿後點擊或按 <kbd>Q</kbd> 進入</p>
      </div>
    </main>
  )
}
