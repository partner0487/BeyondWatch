/**
 * 地圖點位（Overpicker 的點位分數）：選單選項、中文名稱、控制點字母 ↔ 子地圖。
 *
 * 點位值（網址 pt 參數）：
 *   控制、閃點、推進：Overpicker 的點位英文名，例如 Village、Ally
 *   護送、混合：`A-attack`、`B-defense` 這種（同一段攻守分數不同）
 */
import type { Overpicker } from '../data/stats.ts'
import { isEn, t } from './i18n.ts'

/** 中文名稱（非官方翻譯，畫面上會附英文原名） */
const ZH: Record<string, string> = {
  // 控制
  Village: '村莊',
  Sanctum: '聖所',
  Shrine: '聖壇',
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

/** 推進的英文名稱補上說明 */
const EN_PUSH: Record<string, string> = { Ally: 'Ally side', Mid: 'Middle', Enemy: 'Enemy side' }

export type PointOption = { value: string; label: string }

/** 某張地圖的點位選項；沒有點位資料回傳 [] */
export function pointOptions(op: Overpicker, map: string): PointOption[] {
  const p = op.points?.[map]
  if (!p) return []
  if (p.defense) {
    return p.names.flatMap((n) => [
      { value: `${n}-attack`, label: t(`${n} 段進攻`, `Point ${n} attack`) },
      { value: `${n}-defense`, label: t(`${n} 段防守`, `Point ${n} defense`) },
    ])
  }
  return p.names.map((n) => ({ value: n, label: isEn ? (EN_PUSH[n] ?? n) : ZH[n] ? `${ZH[n]}（${n}）` : n }))
}

/** 點位的簡短名稱（推薦原因用） */
export function pointShort(value: string) {
  const m = /^(.+)-(attack|defense)$/.exec(value)
  if (m) return isEn ? `point ${m[1]} ${m[2]}` : `${m[1]} 段${m[2] === 'attack' ? '進攻' : '防守'}`
  return isEn ? (EN_PUSH[value] ?? value) : (ZH[value] ?? value)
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

// ---- 回合橫幅的子地圖名 → 點位 ----
// 回合開始時左上角會寫「地圖·子地圖」（控制、閃點），遊戲語言可能是繁中、簡中或英文

/** 簡體 → 繁體（只收點位中文名會用到的字） */
const S2T: Record<string, string> = Object.fromEntries(
  [...'庄聖坛园灯废场区学滩钻异点车镇竞炼厂宫庙遗迹弹边'].map((c, i) => [c, '莊聖壇園燈廢場區學灘鑽異點車鎮競煉廠宮廟遺跡彈邊'[i]]),
)
S2T['圣'] = '聖'

function normName(s: string) {
  return [...s.toLowerCase()]
    .map((c) => S2T[c] ?? c)
    .filter((c) => /[\p{L}\p{N}]/u.test(c))
    .join('')
}

/** 最長共同子序列長度 */
function lcs(a: string, b: string) {
  const A = [...a]
  const B = [...b]
  let prev = new Array(B.length + 1).fill(0)
  for (const x of A) {
    const cur = new Array(B.length + 1).fill(0)
    B.forEach((y, j) => (cur[j + 1] = x === y ? prev[j] + 1 : Math.max(prev[j + 1], cur[j])))
    prev = cur
  }
  return prev[B.length]
}

/** 中文的其他叫法（國服譯名等，簡體會先轉繁體再比） */
const ALIAS: Record<string, string[]> = {
  Ruins: ['廢墟'],
  'City Center': ['城市中心'],
  Downtown: ['市中心'],
  Sanctuary: ['寺院'],
  Village: ['村莊'],
}

const NAMES_KEY = 'bw-point-names'

function learnedNames(): Record<string, Record<string, string>> {
  try {
    return JSON.parse(localStorage.getItem(NAMES_KEY) ?? '{}')
  } catch {
    return {}
  }
}

/** 橫幅讀到的子地圖原文 → 點位；認不出來回傳 null */
export function subToPoint(op: Overpicker, map: string, sub: string): string | null {
  const p = op.points?.[map]
  if (!p || p.defense) return null
  const text = normName(sub)
  if (!text) return null
  const known = learnedNames()[map]?.[text]
  if (known && p.names.includes(known)) return known
  let best: [string, number] | null = null
  let tie = false
  for (const n of p.names) {
    for (const cand of [n, ZH[n], ...(ALIAS[n] ?? [])]) {
      if (!cand) continue
      const c = normName(cand)
      const hit = lcs(c, text)
      // 讀到的字大多是這個名稱，而且名稱至少對上一半
      if (hit / text.length < 0.8 || hit / c.length < 0.5) continue
      const score = hit / Math.max(c.length, text.length)
      if (!best || score > best[1]) {
        best = [n, score]
        tie = false
      } else if (score === best[1] && best[0] !== n) tie = true
    }
  }
  // 只讀到「聖」這種兩個點位都有的字：不猜
  return best && !tie ? best[0] : null
}

/** 使用者替認不出來的子地圖名選了點位：記住（之後自動選） */
export function learnSub(map: string, sub: string, point: string) {
  const all = learnedNames()
  all[map] = { ...all[map], [normName(sub)]: point }
  localStorage.setItem(NAMES_KEY, JSON.stringify(all))
}

/** 回合橫幅 → 點位：護送、混合是「第一段 + 攻守」，控制、閃點看子地圖名 */
export function bannerToPoint(op: Overpicker, map: string, sub: string | null, side: string | null): string | null {
  const p = op.points?.[map]
  if (!p) return null
  if (p.defense) return side ? `${p.names[0]}-${side}` : null
  return sub ? subToPoint(op, map, sub) : null
}

// ---- 控制點字母 ↔ 子地圖 ----
// 遊戲畫面上方中間的圓圈只顯示字母。參考影片裡尼泊爾 C 是聖所、B 是聖壇（回合橫幅寫的），A 剩下村莊。
// 其他地圖：同一回合讀到橫幅的子地圖名和字母時自動記住，或使用者選一次
const KNOWN_LETTERS: Record<string, Record<string, string>> = {
  nepal: { A: 'Village', B: 'Shrine', C: 'Sanctum' },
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

/** 記住這張地圖的字母對應（之後自動選） */
export function learnLetter(map: string, letter: string, point: string) {
  const all = learned()
  if (all[map]?.[letter] === point) return
  all[map] = { ...all[map], [letter]: point }
  localStorage.setItem(LEARNED_KEY, JSON.stringify(all))
}
