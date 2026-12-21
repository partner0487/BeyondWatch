import { rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/** 桌面版（tauri build 會設 TAURI_ENV_PLATFORM）不要把網站上的安裝檔 public/download 一起包進 App */
const dropDownloads = (): Plugin => ({
  name: 'drop-downloads-in-desktop',
  apply: 'build',
  closeBundle() {
    if (process.env.TAURI_ENV_PLATFORM) rmSync(fileURLToPath(new URL('./dist/download', import.meta.url)), { recursive: true, force: true })
  },
})

// 部署在 Vercel 根目錄；vercel.json 把所有路徑導回 index.html（BrowserRouter 乾淨網址）
export default defineConfig({
  base: '/',
  plugins: [react(), dropDownloads()],
})
