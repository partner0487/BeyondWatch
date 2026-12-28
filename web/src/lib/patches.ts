/** 英雄數據「改動」：把這個版本的更新說明整理成每隻英雄的改動 */
import type { Hero, Patch, PatchHero, Patches } from '../data/stats.ts'

export type PatchMode = '5v5' | '6v6'

/** 這次更新是什麼：賽季更新、附錄、熱修正 */
export function patchKind(p: Patch): string {
  if (p.season) return '賽季更新'
  if (/附錄|addendum/i.test(p.title)) return '附錄'
  return '熱修正'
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

type Entry = { patch: Patch; change: PatchHero; later: Record<string, string> }
export type HeroChanges = { key: string; hero: Hero | null; name: string; icon: string; entries: Entry[]; last: string }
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
        h = { key, hero, name: hero?.name ?? change.name, icon: hero?.portrait ?? change.icon, entries: [], last: patch.id }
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
      h.entries.push({ patch, change, later: {} })
      h.last = patch.id
    }
  }
  return [...byHero.values()]
}
