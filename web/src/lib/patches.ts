/** 英雄數據「改動」：把這個版本的更新說明整理成每隻英雄的改動 */
import { PATCH_OVERRIDES } from '../data/patchOverrides.ts'
import type { Hero, Patch, PatchHero, PatchItem, Patches } from '../data/stats.ts'
import { isEn, t } from './i18n.ts'

export type PatchMode = '5v5' | '6v6'

/** 這次更新是什麼：賽季更新、附錄、熱修正 */
export function patchKind(p: Patch): string {
  if (p.season) return t('賽季更新', 'Season Update')
  if (/附錄|addendum/i.test(p.title)) return t('附錄', 'Addendum')
  return t('熱修正', 'Hotfix')
}
export const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`
export const norm = (s: string) => s.toLowerCase().replace(/[\s.:'’-]/g, '')

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
/** 顯示的日期：跟官方標題一致（頁面的日期是美國時間，常比標題早一天）；附錄的標題日期是原本那次更新，用頁面日期 */
export function patchDate(p: Patch): string {
  if (!/附錄|addendum/i.test(p.title)) {
    const zh = p.title.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/)
    if (zh) return `${zh[2]}/${zh[3]}`
    const en = p.title.match(/([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/)
    const mi = en ? MONTHS.indexOf(en[1].toLowerCase()) : -1
    if (en && mi >= 0) return `${mi + 1}/${Number(en[2])}`
  }
  return md(p.date)
}

/** 一條改動改的是哪個數值：「主要攻擊傷害從 75 點降低至 65 點」→ 主要攻擊傷害；英文看 increased／reduced 前面 */
export function statKey(t: string): string | null {
  const m = t.match(/^(.+?)(?:從|由)/) ?? t.match(/^(.+?)\s+(?:increased|reduced|decreased|lowered|raised|changed|adjusted)\b/i)
  return m ? norm(m[1]) : null
}

/** 增強、削弱、調整（有好有壞或說不準） */
export type Verdict = 'buff' | 'nerf' | 'adjust'
export const VERDICT_LABEL: Record<Verdict, string> = isEn ? { buff: 'Buff', nerf: 'Nerf', adjust: 'Adjusted' } : { buff: '增強', nerf: '削弱', adjust: '調整' }

const UP = /(提高|增加|提升|延長|加快|加大|擴大|上升|增為|增至|升至|increase[sd]?|raise[sd]?|extend(?:s|ed)?)/i
const DOWN = /(降低|減少|縮短|下降|減慢|縮小|減為|減至|降至|降為|reduce[sd]?|decrease[sd]?|lower(?:s|ed)?|shorten(?:s|ed)?)/i
/** 數值越小越好的：冷卻、施放時間、擴散、所需時間或次數、自己受到的傷害… */
const LOW_GOOD = /(冷卻|cooldown|施放時間|cast time|擴散(?!治療)|spread|恢復時間|recovery|充能時間|charge time|裝填時間|reload time|延遲|delay|準備時間|wind-?up|鎖定時間|lock[- ]?on|所需|需要|required|time to|shots to|hits to|自身|self|受到的傷害|damage taken|消耗|cost|易傷|vulnerab)/i
/** 多了使用限制 */
const ONLY = /(現在只有|只有.{1,12}才(能|會)|需要.{1,8}(才能|來造成)|現在僅|僅能|now only|only (when|while|if)\b)/i
/** 「不再」後面接的是壞處：拿掉就有利 */
const NO_LONGER_BAD = /(受到|被|中斷|打斷|自身|自己|消耗|interrupt|take[sn]?\b|taking|self|cost)/i
/** 「不再」後面接的是好處：拿掉就不利 */
const NO_LONGER_GOOD = /(重置|縮短|減少|降低|提供|給予|造成|回復|治療|穿透|爆擊|免疫|reset|reduce|grant|provide|deal|heal|pierc|crit|immun)/i
/** 上面那些字出現了但其實越大越好：「冷卻時間的縮短幅度」「冷卻縮減的比率」「擴散恢復速率」 */
const HIGH_GOOD = /((縮短|縮減|減少|降低)的?(幅度|量|比率|比例))|reduction|速率|\brate\b/i

/**
 * 一條改動對這隻英雄有利（1）、不利（-1）還是說不準（0）：
 * 看數值往哪變（「從 A 提高至 B」、increased），再看這個數值是不是越小越好（冷卻等）。
 * 「移除擊退」「次要 → 主要特殊能力」這種看不出來的是 0。
 */
export function itemDir(t: string): -1 | 0 | 1 {
  if (t in PATCH_OVERRIDES.items) return PATCH_OVERRIDES.items[t]
  // 「現在只有…才能」「now only」：多了限制，不利
  if (ONLY.test(t)) return -1
  // 「不再…」「no longer」：拿掉的是壞處（受到傷害、被打斷…）就有利，拿掉的是好處（重置、縮短冷卻、提供、造成…）就不利，其他不猜
  const no = t.match(/不再(.*)|no longer(.*)/i)
  if (no) {
    const rest = no[1] ?? no[2] ?? ''
    if (NO_LONGER_BAD.test(rest)) return 1
    if (NO_LONGER_GOOD.test(rest)) return -1
    return 0
  }
  const from = t.search(/從|由|\bfrom\b/i)
  const head = from >= 0 ? t.slice(0, from) : t
  // 中文的方向字在「從」後面（「延長的時間從 0.5 秒縮短至 0.4 秒」看「縮短」）；英文在 from 前面
  const pick = (s: string) => {
    const up = s.match(UP)
    const dn = s.match(DOWN)
    if (!up && !dn) return 0
    return up && (!dn || (up.index ?? 0) < (dn.index ?? 0)) ? 1 : -1
  }
  // 英文：看最靠近 from 的那個動詞（「Extended duration time reduced from…」是 reduced，不是 Extended）
  const last = (s: string) => {
    const all = [...s.matchAll(new RegExp(`${UP.source}|${DOWN.source}`, 'gi'))]
    const w = all.at(-1)?.[0]
    return !w ? 0 : UP.test(w) ? 1 : -1
  }
  let dir = from >= 0 ? pick(t.slice(from)) : 0
  if (!dir && from >= 0) dir = last(head)
  if (!dir) dir = pick(t)
  if (!dir) {
    // 沒有方向字：直接比「從 A … 至 B」的數字
    const m = t.match(/從\s*([\d.]+)[^\d]*?(?:至|為|到)\s*([\d.]+)/) ?? t.match(/from\s*([\d.]+)[^\d]*?to\s*([\d.]+)/i)
    if (m) dir = Math.sign(Number(m[2]) - Number(m[1]))
  }
  if (!dir) return 0
  return (LOW_GOOD.test(head) && !HIGH_GOOD.test(head) ? -dir : dir) as -1 | 1
}

/** 一堆改動合起來：全部有利＝增強、全部不利＝削弱，其他＝調整 */
export function verdictOf(dirs: number[]): Verdict {
  const pos = dirs.some((d) => d > 0)
  const neg = dirs.some((d) => d < 0)
  const unk = dirs.some((d) => d === 0)
  if (pos && !neg && !unk) return 'buff'
  if (neg && !pos && !unk) return 'nerf'
  // 大部分看得出方向、只有一兩條說不準：照看得出來的算
  if (unk && dirs.filter((d) => d === 0).length * 3 <= dirs.length) {
    if (pos && !neg) return 'buff'
    if (neg && !pos) return 'nerf'
  }
  return 'adjust'
}
const allItems = (c: PatchHero): { ability: string; item: PatchItem }[] => [
  ...c.general.map((item) => ({ ability: '', item })),
  ...c.abilities.flatMap((a) => a.items.map((item) => ({ ability: a.name, item }))),
]

type Entry = { patch: Patch; change: PatchHero; later: Record<string, string>; verdict: Verdict }
export type HeroChanges = { key: string; hero: Hero | null; name: string; icon: string; entries: Entry[]; last: string; verdict: Verdict }
/** later 的 key：技能（整體改動是空字串）＋數值 */
export const laterKey = (ability: string, stat: string) => `${norm(ability)}|${stat}`

/** 每隻英雄在這個版本的改動（舊到新）；之後的更新又改到同一個技能的同一個數值時，記下是哪一天又調整 */
export function heroChanges(data: Patches, mode: PatchMode, heroes: Map<string, Hero>): HeroChanges[] {
  const byHero = new Map<string, HeroChanges>()
  const patches = [...data.patches].sort((a, b) => a.id.localeCompare(b.id))
  for (const patch of patches) {
    for (const change of patch.heroes) {
      if (change.mode && change.mode !== mode) continue
      const key = change.hero ?? `?${change.name}`
      let h = byHero.get(key)
      if (!h) {
        const hero = change.hero ? (heroes.get(change.hero) ?? null) : null
        h = { key, hero, name: hero?.name ?? change.name, icon: hero?.portrait ?? change.icon, entries: [], last: patch.id, verdict: 'adjust' }
        byHero.set(key, h)
      }
      // 這次改到的數值（技能｜數值）
      const now = new Set<string>()
      for (const it of change.general) {
        const k = statKey(it.t)
        if (k) now.add(laterKey('', k))
      }
      for (const a of change.abilities) {
        for (const it of a.items) {
          const k = statKey(it.t)
          if (k) now.add(laterKey(a.name, k))
        }
      }
      // 之前的更新改過同一個數值：標記被這次蓋過
      for (const prev of h.entries) for (const k of now) prev.later[k] ??= patchDate(patch)
      const ov = PATCH_OVERRIDES.entries[`${patch.id}|${key}|${change.mode ?? 'all'}`]
      h.entries.push({ patch, change, later: {}, verdict: ov ?? verdictOf(allItems(change).map((x) => itemDir(x.item.t))) })
      h.last = patch.id
    }
  }
  // 整個版本合起來：後來又調整過的舊數值不算
  for (const h of byHero.values()) {
    const dirs = h.entries.flatMap((e) =>
      allItems(e.change)
        .filter((x) => {
          const k = statKey(x.item.t)
          return !(k && e.later[laterKey(x.ability, k)])
        })
        .map((x) => itemDir(x.item.t)),
    )
    h.verdict = PATCH_OVERRIDES.overall[`${h.key}|${mode}`] ?? verdictOf(dirs)
  }
  return [...byHero.values()]
}
