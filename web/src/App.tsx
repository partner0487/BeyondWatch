import { BrowserRouter, Route, Routes } from 'react-router'
import DeepLinkNav from './components/DeepLinkNav.tsx'
import FullscreenNotice from './components/FullscreenNotice.tsx'
import Layout from './components/Layout.tsx'
import PageMeta from './components/PageMeta.tsx'
import UpdateNotice from './components/UpdateNotice.tsx'
import VisionNav from './components/VisionNav.tsx'
import { isDesktop } from './lib/desktop.ts'
import Bans from './pages/Bans.tsx'
import Draft from './pages/Draft.tsx'
import Hero from './pages/Hero.tsx'
import Heroes from './pages/Heroes.tsx'
import History from './pages/History.tsx'
import Landing from './pages/Landing.tsx'
import Player from './pages/Player.tsx'

export default function App() {
  return (
    <BrowserRouter>
      <PageMeta />
      {isDesktop && <VisionNav />}
      {isDesktop && <DeepLinkNav />}
      {isDesktop && <UpdateNotice />}
      {isDesktop && <FullscreenNotice />}
      <Routes>
        <Route index element={<Landing />} />
        <Route element={<Layout />}>
          <Route path="heroes" element={<Heroes />} />
          <Route path="heroes/:id" element={<Hero />} />
          <Route path="draft" element={isDesktop ? null : <Draft />} />
          <Route path="bans" element={<Bans />} />
          <Route path="player" element={<Player />} />
          <Route path="player/:id" element={<Player />} />
          <Route path="history" element={<History />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
