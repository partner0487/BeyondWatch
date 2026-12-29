import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { loadMeta } from '../data/stats.ts'
import { isEn } from '../lib/i18n.ts'
import { heroPageEn, heroPageZh, PAGES_EN, PAGES_ZH, SITE } from '../lib/seo.ts'

const PAGES = isEn ? PAGES_EN : PAGES_ZH
const heroPage = isEn ? heroPageEn : heroPageZh

function setMeta(attr: 'name' | 'property', key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  el.content = content
}

function apply(page: { title: string; description: string }, path: string) {
  document.title = page.title
  setMeta('name', 'description', page.description)
  setMeta('property', 'og:locale', isEn ? 'en_US' : 'zh_TW')
  setMeta('property', 'og:title', page.title)
  setMeta('property', 'og:description', page.description)
  setMeta('property', 'og:url', SITE + path)
  setMeta('name', 'twitter:title', page.title)
  setMeta('name', 'twitter:description', page.description)
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
  if (!link) {
    link = document.createElement('link')
    link.rel = 'canonical'
    document.head.appendChild(link)
  }
  link.href = SITE + path
}

/** 換頁時更新 <title>、description、canonical 與 Open Graph */
export default function PageMeta() {
  const { pathname } = useLocation()
  useEffect(() => {
    const hero = /^\/heroes\/([a-z0-9-]+)\/?$/.exec(pathname)?.[1]
    if (hero) {
      let alive = true
      const path = `/heroes/${hero}`
      apply(PAGES['/heroes'], path)
      loadMeta().then(
        (m) => {
          const h = m.heroes.find((x) => x.id === hero)
          if (alive && h) apply(heroPage(h.name), path)
        },
        () => {},
      )
      return () => {
        alive = false
      }
    }
    const base = pathname.startsWith('/player') ? '/player' : pathname.replace(/\/+$/, '') || '/'
    apply(PAGES[base] ?? PAGES['/'], base === '/' ? '/' : base)
  }, [pathname])
  return null
}
