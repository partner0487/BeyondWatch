/** 官方用語（取自 overwatch.blizzard.com/zh-tw/rates、/en-us/rates 的篩選選項） */
import { isEn } from '../lib/i18n.ts'
import type { Role } from './stats.ts'

/** 依語言挑：每個值寫成 [中文, English] */
const pick = <K extends string>(o: Record<K, [string, string]>) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, (v as [string, string])[isEn ? 1 : 0]])) as Record<K, string>

export const ROLE_LABEL: Record<Role, string> = pick({ tank: ['肉盾', 'Tank'], damage: ['攻擊', 'Damage'], support: ['輔助', 'Support'] })
export const ROLE_ORDER: Role[] = ['tank', 'damage', 'support']

export const SUBROLE_LABEL: Record<string, string> = pick({
  stalwart: ['堅守者', 'Stalwart'],
  initiator: ['前鋒', 'Initiator'],
  bruiser: ['戰士', 'Bruiser'],
  flanker: ['側襲者', 'Flanker'],
  sharpshooter: ['神射手', 'Sharpshooter'],
  specialist: ['專家', 'Specialist'],
  recon: ['偵查者', 'Recon'],
  medic: ['醫護兵', 'Medic'],
  tactician: ['戰略家', 'Tactician'],
  survivor: ['生存專家', 'Survivor'],
})

export const TIER_LABEL: Record<string, string> = pick({
  All: ['所有階級', 'All Ranks'],
  Bronze: ['青銅', 'Bronze'],
  Silver: ['白銀', 'Silver'],
  Gold: ['黃金', 'Gold'],
  // 「X+」區間：由各牌位依場數比例加總（scraper/rank-ranges.ts）
  'Gold+': ['黃金+', 'Gold+'],
  Platinum: ['白金', 'Platinum'],
  'Platinum+': ['白金+', 'Platinum+'],
  Emerald: ['碧綠', 'Emerald'],
  'Emerald+': ['碧綠+', 'Emerald+'],
  Diamond: ['鑽石', 'Diamond'],
  'Diamond+': ['鑽石+', 'Diamond+'],
  Master: ['大師', 'Master'],
  'Master+': ['大師+', 'Master+'],
  Grandmaster: ['宗師及王者', 'Grandmaster & Champion'],
})

/** 牌位名稱（含網站統計沒有單獨分開的王者） */
export const RANK_NAME: Record<string, string> = {
  ...TIER_LABEL,
  ...pick({ Grandmaster: ['宗師', 'Grandmaster'], Champion: ['王者', 'Champion'], Top500: ['前 500 名', 'Top 500'] }),
}

/**
 * 這場最低牌位 → 數據用哪個階級：有「X+」區間就用（黃金～大師）；
 * 青銅、白銀最低時幾乎所有人都在範圍內，用所有階級；宗師、王者、前 500 名只有「宗師及王者」
 */
export function tierForLowest(low: string): string {
  if (low === 'Grandmaster' || low === 'Champion' || low === 'Top500') return 'Grandmaster'
  if (`${low}+` in TIER_LABEL) return `${low}+`
  return 'All'
}

/** Overpicker 分級用哪個牌位：區間（白金+）用最低的那個牌位 */
export const opTierKey = (tier: string) => tier.replace(/\+$/, '')

export const REGION_LABEL: Record<string, string> = pick({ Americas: ['美洲', 'Americas'], Asia: ['亞洲', 'Asia'], Europe: ['歐洲', 'Europe'] })
export const INPUT_LABEL: Record<string, string> = pick({ PC: ['鍵盤及滑鼠', 'Mouse & Keyboard'], Console: ['控制器', 'Controller'] })
export const MODE_LABEL: Record<string, string> = pick({ comp: ['競技對戰', 'Competitive'], qp: ['快速對戰', 'Quick Play'] })
/** 地圖模式 */
export const MAP_MODE_LABEL: Record<string, string> = pick({
  control: ['控制', 'Control'],
  escort: ['護送', 'Escort'],
  hybrid: ['混合', 'Hybrid'],
  push: ['推進', 'Push'],
  flashpoint: ['閃擊點', 'Flashpoint'],
  clash: ['衝突', 'Clash'],
})
