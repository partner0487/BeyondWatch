import { NavLink, Outlet } from 'react-router'
import './Layout.css'

const links = [
  { to: '/draft', label: '陣容推薦' },
  { to: '/heroes', label: '英雄數據' },
  { to: '/bans', label: '禁用推薦' },
]

export default function Layout() {
  return (
    <>
      <header className="topbar">
        <NavLink to="/" className="brand">
          BEYOND<span>WATCH</span>
        </NavLink>
        <nav>
          {links.map((l) => (
            <NavLink key={l.to} to={l.to}>
              {l.label}
            </NavLink>
          ))}
        </nav>
      </header>
      <main className="page">
        <Outlet />
      </main>
    </>
  )
}
