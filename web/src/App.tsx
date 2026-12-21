import { BrowserRouter, Route, Routes } from 'react-router'
import Layout from './components/Layout.tsx'
import Draft from './pages/Draft.tsx'
import Heroes from './pages/Heroes.tsx'
import Landing from './pages/Landing.tsx'
import Placeholder from './pages/Placeholder.tsx'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route index element={<Landing />} />
        <Route element={<Layout />}>
          <Route path="heroes" element={<Heroes />} />
          <Route path="draft" element={<Draft />} />
          <Route path="bans" element={<Placeholder title="禁用推薦" note="設定你的常用英雄，推薦競技模式該禁哪幾隻" />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
