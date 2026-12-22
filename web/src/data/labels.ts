/** 官方中文用語（取自 overwatch.blizzard.com/zh-tw/rates 的篩選選項） */
import type { Role } from './stats.ts'

export const ROLE_LABEL: Record<Role, string> = { tank: '肉盾', damage: '攻擊', support: '輔助' }
export const ROLE_ORDER: Role[] = ['tank', 'damage', 'support']

export const SUBROLE_LABEL: Record<string, string> = {
  stalwart: '堅守者',
  initiator: '前鋒',
  bruiser: '戰士',
  flanker: '側襲者',
  sharpshooter: '神射手',
  specialist: '專家',
  recon: '偵查者',
  medic: '醫護兵',
  tactician: '戰略家',
  survivor: '生存專家',
}

export const TIER_LABEL: Record<string, string> = {
  All: '所有階級',
  Bronze: '青銅',
  Silver: '白銀',
  Gold: '黃金',
  // 「X+」區間：由各牌位依場數比例加總（scraper/rank-ranges.ts）
  'Gold+': '黃金+',
  Platinum: '白金',
  'Platinum+': '白金+',
  Emerald: '碧綠',
  'Emerald+': '碧綠+',
  Diamond: '鑽石',
  'Diamond+': '鑽石+',
  Master: '大師',
  'Master+': '大師+',
  Grandmaster: '宗師及王者',
}

/** 牌位中文名（含網站統計沒有單獨分開的王者） */
export const RANK_NAME: Record<string, string> = { ...TIER_LABEL, Grandmaster: '宗師', Champion: '王者', Top500: '前 500 名' }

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

export const REGION_LABEL: Record<string, string> = { Americas: '美洲', Asia: '亞洲', Europe: '歐洲' }
export const INPUT_LABEL: Record<string, string> = { PC: '鍵盤及滑鼠', Console: '控制器' }
export const MODE_LABEL: Record<string, string> = { comp: '競技對戰', qp: '快速對戰' }
