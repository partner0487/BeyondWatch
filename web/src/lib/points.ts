/**
 * 地圖點位（Overpicker 的點位分數）：選單選項、中文名稱、控制點字母 ↔ 子地圖。
 *
 * 點位值（網址 pt 參數）：
 *   控制、閃點、推進：Overpicker 的點位英文名，例如 Village、Ally
 *   護送、混合：`A-attack`、`B-defense` 這種（同一段攻守分數不同）
 */
import type { Overpicker } from '../data/stats.ts'

/** 中文名稱（非官方翻譯，畫面上會附英文原名） */
const ZH: Record<string, string> = {
  // 控制
  Village: '村莊',
  Sanctum: '聖所',
  Shrine: '神殿',
  'Night Market': '夜市',
  Garden: '花園',
  'Control Center': '控制中心',
  Lighthouse: '燈塔',
  Well: '水井',
  Ruins: '遺跡',
  'City Center': '市中心',
  Gardens: '花園',
  University: '大學',
  Downtown: '市區',
  Sanctuary: '聖殿',
  'MEKA Base': 'MEKA 基地',
  Beach: '海灘',
  Volcano: '火山',
  'Drilling Rig': '鑽井平台',
  Icebreaker: '破冰船',
  Anomaly: '異常點',
  // 閃點
  Station: '車站',
  Bazaar: '市集',
  Resort: '度假村',
  'Town Center': '城鎮中心',
  Arena: '競技場',
  Ducts: '管道',
  Refinery: '煉油廠',
  Junkyard: '廢料場',
  'Bomb Flats': '炸彈平原',
  Market: '市場',
  Palace: '宮殿',
  Temple: '神廟',
  // 推進：機器人在哪一側
  Ally: '我方側',
  Mid: '中間',
  Enemy: '敵方側',
}

export type PointOption = { value: string; label: string }

/** 某張地圖的點位選項；沒有點位資料回傳 [] */
export function pointOptions(op: Overpicker, map: string): PointOption[] {
  const p = op.points?.[map]
  if (!p) return []
  if (p.defense) {
    return p.names.flatMap((n) => [
      { value: `${n}-attack`, label: `${n} 段進攻` },
      { value: `${n}-defense`, label: `${n} 段防守` },
    ])
  }
  return p.names.map((n) => ({ value: n, label: ZH[n] ? `${ZH[n]}（${n}）` : n }))
}

/** 點位的簡短名稱（推薦原因用） */
export function pointShort(value: string) {
  const m = /^(.+)-(attack|defense)$/.exec(value)
  if (m) return `${m[1]} 段${m[2] === 'attack' ? '進攻' : '防守'}`
  return ZH[value] ?? value
}

/** 點位分數列（每隻英雄，順序同 op.heroes）；不是這張地圖的點位回傳 null */
export function pointRow(op: Overpicker, map: string, value: string): number[] | null {
  const p = op.points?.[map]
  if (!p) return null
  const m = /^(.+)-(attack|defense)$/.exec(value)
  const name = m ? m[1] : value
  const i = p.names.indexOf(name)
  if (i < 0) return null
  if (m) return (m[2] === 'defense' ? p.defense : p.score)?.[i] ?? null
  return p.defense ? null : p.score[i] ?? null
}

// ---- 控制點字母 ↔ 子地圖 ----
// 遊戲畫面上方中間的圓圈只顯示字母。已知的對應（攻略文章，尼泊爾也和參考影片的場景吻合）：
const KNOWN_LETTERS: Record<string, Record<string, string>> = {
  nepal: { A: 'Shrine', B: 'Village', C: 'Sanctum' },
  'lijiang-tower': { A: 'Garden', B: 'Control Center', C: 'Night Market' },
}
const LEARNED_KEY = 'bw-point-letters'

function learned(): Record<string, Record<string, string>> {
  try {
    return JSON.parse(localStorage.getItem(LEARNED_KEY) ?? '{}')
  } catch {
    return {}
  }
}

/** 字母對應到哪個子地圖；不知道回傳 null */
export function letterToPoint(map: string, letter: string): string | null {
  return learned()[map]?.[letter] ?? KNOWN_LETTERS[map]?.[letter] ?? null
}

/** 使用者選了點位：記住這張地圖的字母對應（之後自動選） */
export function learnLetter(map: string, letter: string, point: string) {
  const all = learned()
  all[map] = { ...all[map], [letter]: point }
  localStorage.setItem(LEARNED_KEY, JSON.stringify(all))
}
