import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { isEn, t } from '../lib/i18n.ts'

const SITE = 'https://beyond-watch.vercel.app'
/** 中文介面用中文名稱「超越手錶」（台灣玩家把 Overwatch 叫超越手錶，BeyondWatch 就是它的翻譯） */
const BRAND = t('超越手錶 BeyondWatch', 'BeyondWatch Overwatch')

/** 每頁的標題與說明（Google 搜尋結果、分享預覽用） */
const PAGES_ZH: Record<string, { title: string; description: string }> = {
  '/': {
    title: '超越手錶 BeyondWatch｜鬥陣特攻陣容推薦、英雄數據、克制與禁用推薦',
    description:
      '超越手錶 BeyondWatch 是鬥陣特攻（Overwatch）輔助網站與桌面工具：依敵我陣容、地圖與牌位推薦英雄與威能，官方勝率、選用率、禁用率與 S～D 分級，競技禁用推薦，桌面版自動辨識計分面板。',
  },
  '/draft': {
    title: `陣容推薦（克制、配合、地圖）｜${BRAND}`,
    description: '輸入敵我陣容、地圖與點位，依克制、配合、地圖分數與官方勝率推薦鬥陣特攻英雄，附推薦威能。',
  },
  '/heroes': {
    title: `英雄數據（勝率、選用率、禁用率、分級）｜${BRAND}`,
    description: '鬥陣特攻全英雄的官方勝率、選用率、禁用率與 S～D 分級，可依牌位（含白金+ 等區間）與地圖篩選，查看推薦威能。',
  },
  '/bans': {
    title: `競技禁用推薦｜${BRAND}`,
    description: '依你的常用英雄推薦鬥陣特攻競技對戰要禁哪些英雄：優先禁克制你的、避開隊友想玩的。',
  },
  '/player': {
    title: `玩家數據查詢（牌位、勝率、KDA）｜${BRAND}`,
    description: '輸入 BattleTag 查詢鬥陣特攻玩家的公開生涯資料：競技與快速對戰的牌位、勝率、KDA、各英雄遊玩時間與每 10 分鐘數據。',
  },
}

const PAGES_EN: Record<string, { title: string; description: string }> = {
  '/': {
    title: 'BeyondWatch | Overwatch Team Comps, Hero Stats, Counters & Ban Picks',
    description:
      'Overwatch helper site and desktop app: hero and perk recommendations from both teams, map and rank; official win, pick and ban rates with S–D tiers; competitive ban picks; the desktop app reads your scoreboard automatically.',
  },
  '/draft': {
    title: `Draft Helper (Counters, Synergy, Maps) | ${BRAND}`,
    description: 'Enter both teams, the map and point to get Overwatch hero picks ranked by counters, synergy, map scores and official win rates, with perk suggestions.',
  },
  '/heroes': {
    title: `Hero Stats (Win, Pick & Ban Rates, Tiers) | ${BRAND}`,
    description: 'Official win, pick and ban rates and S–D tiers for every Overwatch hero, filterable by rank (including Platinum+ and other ranges) and map, with recommended perks.',
  },
  '/bans': {
    title: `Competitive Ban Picks | ${BRAND}`,
    description: 'Which heroes to ban in Overwatch Competitive based on your main heroes: ban what counters you, skip what your teammates want to play.',
  },
  '/player': {
    title: `Player Lookup (Rank, Win Rate, KDA) | ${BRAND}`,
    description: 'Look up an Overwatch player’s public career profile by BattleTag: Competitive and Quick Play ranks, win rate, KDA, time played and per-10-minute stats.',
  },
}
const PAGES = isEn ? PAGES_EN : PAGES_ZH

function setMeta(attr: 'name' | 'property', key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  el.content = content
}

/** 換頁時更新 <title>、description、canonical 與 Open Graph */
export default function PageMeta() {
  const { pathname } = useLocation()
  useEffect(() => {
    const base = pathname.startsWith('/player') ? '/player' : pathname.replace(/\/+$/, '') || '/'
    const page = PAGES[base] ?? PAGES['/']
    document.title = page.title
    setMeta('name', 'description', page.description)
    setMeta('property', 'og:locale', isEn ? 'en_US' : 'zh_TW')
    setMeta('property', 'og:title', page.title)
    setMeta('property', 'og:description', page.description)
    setMeta('property', 'og:url', SITE + (base === '/' ? '/' : base))
    setMeta('name', 'twitter:title', page.title)
    setMeta('name', 'twitter:description', page.description)
    let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
    if (!link) {
      link = document.createElement('link')
      link.rel = 'canonical'
      document.head.appendChild(link)
    }
    link.href = SITE + (base === '/' ? '/' : base)
  }, [pathname])
  return null
}
