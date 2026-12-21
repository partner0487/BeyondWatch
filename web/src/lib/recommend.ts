/**
 * 陣容推薦：每隻候選英雄的分數 =
 *   官方勝率（與 50% 的差）＋ 克制敵方 − 被敵方克制 ＋ 與隊友配合 ＋ 地圖推薦
 * 每一項都留下原因，畫面上逐條列出。
 */
import type { Hero, HeroStat, Relations, Role } from '../data/stats.ts'

export const WEIGHTS = {
  /** 勝率每高 1%，加幾分 */
  winrate: 0.8,
  /** 克制一隻敵方英雄：強度（1~3）× 此值 */
  counter: 2,
  /** 被一隻敵方英雄克制：強度 × 此值（扣分） */
  countered: 2,
  /** 與一位隊友配合：強度 × 此值 */
  synergy: 1.2,
  /** 地圖推薦（推薦名單前半 / 後半） */
  mapTop: 3,
  mapRest: 2,
}

export type ReasonKind = 'winrate' | 'counter' | 'countered' | 'synergy' | 'map'
export type Reason = { kind: ReasonKind; points: number; hero?: string; strength?: number; text: string | null }
export type Recommendation = { hero: Hero; score: number; reasons: Reason[] }

export type RelationIndex = {
  /** key `${克制者}>${被克制者}` */
  counter: Map<string, { s: number; type: string; reason: string | null }>
  /** key 為兩隻英雄 ID 排序後以 + 連接；兩個方向取強度高的 */
  synergy: Map<string, { s: number; reason: string | null }>
  maps: Relations['maps']
}

const pair = (a: string, b: string) => (a < b ? `${a}+${b}` : `${b}+${a}`)

export function indexRelations(rel: Relations): RelationIndex {
  const counter: RelationIndex['counter'] = new Map()
  for (const [a, b, s, type, reason] of rel.counters) {
    const k = `${a}>${b}`
    const prev = counter.get(k)
    if (!prev || s > prev.s) counter.set(k, { s, type, reason: reason ?? prev?.reason ?? null })
  }
  const synergy: RelationIndex['synergy'] = new Map()
  for (const [a, b, s, reason] of rel.synergies) {
    const k = pair(a, b)
    const prev = synergy.get(k)
    if (!prev || s > prev.s || (s === prev.s && !prev.reason && reason)) synergy.set(k, { s, reason: reason ?? prev?.reason ?? null })
  }
  return { counter, synergy, maps: rel.maps }
}

export type DraftInput = {
  heroes: Hero[]
  idx: RelationIndex
  stats: Record<string, HeroStat> | null
  allies: string[]
  enemies: string[]
  map: string | null
  /** 只推薦這個角色；null = 全部 */
  role: Role | null
}

export function recommend({ heroes, idx, stats, allies, enemies, map, role }: DraftInput): Recommendation[] {
  const mapHeroes = map ? idx.maps[map]?.heroes ?? [] : []
  const out: Recommendation[] = []
  for (const hero of heroes) {
    if (role && hero.role !== role) continue
    if (allies.includes(hero.id)) continue // 同一隊不能重複
    const reasons: Reason[] = []

    const win = stats?.[hero.id]?.[0]
    if (win != null) reasons.push({ kind: 'winrate', points: (win - 50) * WEIGHTS.winrate, text: `${win.toFixed(1)}%` })

    for (const e of enemies) {
      const c = idx.counter.get(`${hero.id}>${e}`)
      if (c) reasons.push({ kind: 'counter', points: c.s * WEIGHTS.counter, hero: e, strength: c.s, text: c.reason })
      const d = idx.counter.get(`${e}>${hero.id}`)
      if (d) reasons.push({ kind: 'countered', points: -d.s * WEIGHTS.countered, hero: e, strength: d.s, text: d.reason })
    }

    for (const a of allies) {
      const s = idx.synergy.get(pair(hero.id, a))
      if (s) reasons.push({ kind: 'synergy', points: s.s * WEIGHTS.synergy, hero: a, strength: s.s, text: s.reason })
    }

    const mi = mapHeroes.findIndex(([h]) => h === hero.id)
    if (mi >= 0) {
      reasons.push({
        kind: 'map',
        points: mi < mapHeroes.length / 2 ? WEIGHTS.mapTop : WEIGHTS.mapRest,
        text: mapHeroes[mi][1],
      })
    }

    const score = reasons.reduce((s, r) => s + r.points, 0)
    // 原因排序：影響大的在前，勝率固定最後
    reasons.sort((a, b) => (a.kind === 'winrate' ? 1 : 0) - (b.kind === 'winrate' ? 1 : 0) || Math.abs(b.points) - Math.abs(a.points))
    out.push({ hero, score, reasons })
  }
  return out.sort((a, b) => b.score - a.score)
}

/** 角色佇列：每隊 1 肉盾、2 攻擊、2 輔助 */
export const ROLE_SLOTS: Record<Role, number> = { tank: 1, damage: 2, support: 2 }
