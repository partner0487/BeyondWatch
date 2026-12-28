import { NavLink, Outlet, useLocation } from 'react-router'
import { isDesktop } from '../lib/desktop.ts'
import Draft from '../pages/Draft.tsx'
import Brand from './Brand.tsx'
import OpenDesktop from './OpenDesktop.tsx'
import PlayerMenu from './PlayerMenu.tsx'
import SettingsMenu from './SettingsMenu.tsx'
import SoundToggle from './SoundToggle.tsx'
import ThemeToggle from './ThemeToggle.tsx'
import './Layout.css'

const links = [
  { to: '/draft', label: '陣容推薦' },
  { to: '/heroes', label: '英雄數據' },
  { to: '/bans', label: '禁用推薦' },
  { to: '/player', label: '玩家數據' },
]

export default function Layout() {
  const { pathname } = useLocation()
  return (
    <>
      <header className="topbar">
        <NavLink to="/" className="brand" aria-label="BeyondWatch 首頁">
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
              title="Windows 10／11 桌面版：自動辨識遊戲畫面、填好陣容與禁用（安裝檔約 6 MB）"
            >
              下載桌面版
            </a>
          )}
          {/* 桌面版的主題、音效收在「設定」裡 */}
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
        BeyondWatch 為玩家自製網站，與暴雪娛樂（Blizzard Entertainment）無關。英雄數據來自{' '}
        <a href="https://overwatch.blizzard.com/zh-tw/rates/" target="_blank" rel="noreferrer">鬥陣特攻官方英雄數據</a>
        ；遊戲名稱、英雄名稱與圖示為暴雪娛樂所有。
      </footer>
    </>
  )
}
