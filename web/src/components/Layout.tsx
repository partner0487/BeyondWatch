import { NavLink, Outlet, useLocation } from 'react-router'
import { isDesktop } from '../lib/desktop.ts'
import Draft from '../pages/Draft.tsx'
import Brand from './Brand.tsx'
import OpenDesktop from './OpenDesktop.tsx'
import PlayerMenu from './PlayerMenu.tsx'
import SettingsMenu from './SettingsMenu.tsx'
import SoundToggle from './SoundToggle.tsx'
import ThemeToggle from './ThemeToggle.tsx'
import LangToggle from './LangToggle.tsx'
import './Layout.css'
import { isEn, t } from '../lib/i18n.ts'

const links = [
  { to: '/draft', label: t('陣容推薦', 'Draft') },
  { to: '/heroes', label: t('英雄數據', 'Heroes') },
  { to: '/bans', label: t('禁用推薦', 'Bans') },
  { to: '/player', label: t('玩家數據', 'Player') },
  // 對戰紀錄只有桌面版有（網站沒有畫面辨識）
  ...(isDesktop ? [{ to: '/history', label: t('對戰紀錄', 'History') }] : []),
]

export default function Layout() {
  const { pathname } = useLocation()
  return (
    <>
      <header className="topbar">
        <NavLink to="/" className="brand" aria-label={t('超越手錶 BeyondWatch 首頁', 'BeyondWatch home')}>
          <Brand />
        </NavLink>
        <nav>
          {links.map((l) => (
            <NavLink key={l.to} to={l.to}>
              {l.label}
            </NavLink>
          ))}
        </nav>
        <div className="topbar-right">
          <PlayerMenu />
          {!isDesktop && <OpenDesktop />}
          {!isDesktop && (
            <a
              className="download-btn"
              href="/download/BeyondWatch-setup.exe"
              download
              title={t('Windows 10／11 桌面版：自動辨識遊戲畫面、填好陣容與禁用（安裝檔約 6 MB）', 'Windows 10/11 desktop app: reads your game screen and fills in teams and bans automatically (about 6 MB)')}
            >
              {t('下載桌面版', 'Download App')}
            </a>
          )}
          {/* 桌面版的主題、音效收在「設定」裡 */}
          {!isDesktop && <LangToggle />}
          {!isDesktop && <ThemeToggle />}
          {!isDesktop && <SoundToggle />}
          {isDesktop && <SettingsMenu />}
        </div>
      </header>
      <main className="page">
        {/* 桌面版：陣容推薦頁一直在背景執行（切到別頁也繼續自動填入、更新浮動視窗），只是藏起來 */}
        {isDesktop && (
          <div style={pathname === '/draft' ? undefined : { display: 'none' }}>
            <Draft />
          </div>
        )}
        <Outlet />
      </main>
      <footer className="site-footer">
        {isEn ? (
          <>
            BeyondWatch is a fan-made site and is not affiliated with Blizzard Entertainment. Hero stats from the{' '}
            <a href="https://overwatch.blizzard.com/en-us/rates/" target="_blank" rel="noreferrer">official Overwatch hero statistics</a>; game
            name, hero names and icons are property of Blizzard Entertainment.
          </>
        ) : (
          <>
            超越手錶 BeyondWatch 為玩家自製網站，與暴雪娛樂（Blizzard Entertainment）無關。英雄數據來自{' '}
            <a href="https://overwatch.blizzard.com/zh-tw/rates/" target="_blank" rel="noreferrer">鬥陣特攻官方英雄數據</a>
            ；遊戲名稱、英雄名稱與圖示為暴雪娛樂所有。
          </>
        )}
      </footer>
    </>
  )
}
