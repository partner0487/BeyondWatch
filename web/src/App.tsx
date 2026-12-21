import { BrowserRouter, Route, Routes } from 'react-router'
import Layout from './components/Layout.tsx'
import Landing from './pages/Landing.tsx'
import Placeholder from './pages/Placeholder.tsx'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route index element={<Landing />} />
        <Route element={<Layout />}>
          <Route path="heroes" element={<Placeholder title="英雄數據" note="各地區、階級、地圖的勝率／選用率／禁用率（官方數據每日更新）" />} />
          <Route path="draft" element={<Placeholder title="陣容推薦" note="輸入雙方陣容與地圖，推薦最適合的英雄並說明原因" />} />
          <Route path="bans" element={<Placeholder title="禁用推薦" note="設定你的常用英雄，推薦競技模式該禁哪幾隻" />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
