import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './lib/theme.ts'
import App from './App.tsx'
import Overlay from './pages/Overlay.tsx'
import { interceptExternalLinks, isDesktop } from './lib/desktop.ts'
import { bootVision } from './lib/vision.ts'

// 桌面版按住 Tab 時的浮動小視窗（另一個視窗，網址 /overlay）：只顯示資料，不啟動辨識
const isOverlay = isDesktop && location.pathname === '/overlay'

if (isOverlay) {
  document.documentElement.classList.add('is-overlay')
} else if (isDesktop) {
  document.documentElement.classList.add('is-desktop')
  interceptExternalLinks()
  bootVision()
}

createRoot(document.getElementById('root')!).render(<StrictMode>{isOverlay ? <Overlay /> : <App />}</StrictMode>)
