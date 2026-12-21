import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// 部署在 Vercel 根目錄；vercel.json 把所有路徑導回 index.html（BrowserRouter 乾淨網址）
export default defineConfig({
  base: '/',
  plugins: [react()],
})
