/**
 * 每頁的標題與說明（Google 搜尋結果、分享預覽用）。
 * 純資料、不碰瀏覽器：網站換頁（components/PageMeta.tsx）和建置時產生靜態頁（scripts/prerender.ts）共用。
 */
export const SITE = 'https://beyond-watch.vercel.app'
/** 中文介面用中文名稱「超越手錶」（台灣玩家把 Overwatch 叫超越手錶，BeyondWatch 就是它的翻譯） */
export const BRAND_ZH = '超越手錶 BeyondWatch'
export const BRAND_EN = 'BeyondWatch Overwatch'

export type PageText = { title: string; description: string }

export const PAGES_ZH: Record<string, PageText> = {
  '/': {
    title: '超越手錶 BeyondWatch｜鬥陣特攻陣容推薦、英雄數據、克制與禁用推薦',
    description:
      '超越手錶 BeyondWatch 是鬥陣特攻（Overwatch）輔助網站與桌面工具：依敵我陣容、地圖與牌位推薦英雄與威能，官方勝率、選用率、禁用率與 S～D 分級，競技禁用推薦，桌面版自動辨識計分面板。',
  },
  '/draft': {
    title: `陣容推薦（克制、配合、地圖）｜${BRAND_ZH}`,
    description: '輸入敵我陣容、地圖與點位，依克制、配合、地圖分數與官方勝率推薦鬥陣特攻英雄，附推薦威能。',
  },
  '/heroes': {
    title: `英雄數據（勝率、選用率、禁用率、分級）｜${BRAND_ZH}`,
    description: '鬥陣特攻全英雄的官方勝率、選用率、禁用率與 S～D 分級，可依牌位（含白金+ 等區間）與地圖篩選，查看推薦威能。',
  },
  '/bans': {
    title: `競技禁用推薦｜${BRAND_ZH}`,
    description: '依你的常用英雄推薦鬥陣特攻競技對戰要禁哪些英雄：優先禁克制你的、避開隊友想玩的。',
  },
  '/player': {
    title: `玩家數據查詢（牌位、勝率、KDA）｜${BRAND_ZH}`,
    description: '輸入 BattleTag 查詢鬥陣特攻玩家的公開生涯資料：競技與快速對戰的牌位、勝率、KDA、各英雄遊玩時間與每 10 分鐘數據。',
  },
}

export const PAGES_EN: Record<string, PageText> = {
  '/': {
    title: 'BeyondWatch | Overwatch Team Comps, Hero Stats, Counters & Ban Picks',
    description:
      'Overwatch helper site and desktop app: hero and perk recommendations from both teams, map and rank; official win, pick and ban rates with S–D tiers; competitive ban picks; the desktop app reads your scoreboard automatically.',
  },
  '/draft': {
    title: `Draft Helper (Counters, Synergy, Maps) | ${BRAND_EN}`,
    description: 'Enter both teams, the map and point to get Overwatch hero picks ranked by counters, synergy, map scores and official win rates, with perk suggestions.',
  },
  '/heroes': {
    title: `Hero Stats (Win, Pick & Ban Rates, Tiers) | ${BRAND_EN}`,
    description: 'Official win, pick and ban rates and S–D tiers for every Overwatch hero, filterable by rank (including Platinum+ and other ranges) and map, with recommended perks.',
  },
  '/bans': {
    title: `Competitive Ban Picks | ${BRAND_EN}`,
    description: 'Which heroes to ban in Overwatch Competitive based on your main heroes: ban what counters you, skip what your teammates want to play.',
  },
  '/player': {
    title: `Player Lookup (Rank, Win Rate, KDA) | ${BRAND_EN}`,
    description: 'Look up an Overwatch player’s public career profile by BattleTag: Competitive and Quick Play ranks, win rate, KDA, time played and per-10-minute stats.',
  },
}

/** 英雄個別頁 /heroes/:id */
export function heroPageZh(name: string): PageText {
  return {
    title: `${name} 勝率、克制、技能與威能｜${BRAND_ZH}`,
    description: `鬥陣特攻 ${name} 的各牌位勝率、選用率、禁用率，擅長地圖，克制與被克制的英雄、好搭檔，技能說明、推薦威能與這個版本的改動。`,
  }
}
export function heroPageEn(name: string): PageText {
  return {
    title: `${name} Win Rate, Counters, Abilities & Perks | ${BRAND_EN}`,
    description: `Overwatch ${name}: win, pick and ban rates by rank, best maps, who ${name} counters and is countered by, good teammates, abilities, recommended perks and this season's changes.`,
  }
}
