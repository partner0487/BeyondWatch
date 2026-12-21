import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// base './'：搭配 HashRouter，放在 GitHub Pages 子路徑或任何靜態主機都能直接開
export default defineConfig({
  base: './',
  plugins: [react()],
})
