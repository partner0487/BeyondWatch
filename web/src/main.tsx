import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { interceptExternalLinks, isDesktop } from './lib/desktop.ts'
import { bootVision } from './lib/vision.ts'

if (isDesktop) {
  document.documentElement.classList.add('is-desktop')
  interceptExternalLinks()
  bootVision()
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
