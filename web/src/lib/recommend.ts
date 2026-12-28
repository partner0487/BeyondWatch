/**
 * 陣容推薦：每隻候選英雄的分數 =
 *   官方勝率（與 50% 的差）＋ 對上敵方 ＋ 與隊友配合 ＋ 地圖分數
 * 克制、配合、地圖的分數來自 Overpicker（-2..2）；原因文字來自 cyrus 整理的克制關係（方向一致時才顯示）。
 * 每一項都留下原因，畫面上逐條列出。
 */
import type { Hero, HeroStat, Overpicker, Relations, Role, Tier } from '../data/stats.ts'
import { pointRow } from './points.ts'

export const WEIGHTS = {
  /** Overpicker 分級每差一級（S +2 … B 0 … D −2）× 此值：沒填任何英雄時主要看分級 */
  tier: 3,
  /** 勝率每高 1%，加幾分（同分級時再看勝率） */
  winrate: 0.3,
  /** 克制敵方：Overpicker 分數（1 或 2）× 此值 */
  counter: 3,
  /** 被敵方克制：分數 × 此值（扣分） */
  countered: 3,
  /** 與隊友配合（-2..2）× 此值 */
  synergy: 1.5,
  /** 地圖分數（-2..2）× 此值 */
  map: 1.5,
}

export type ReasonKind =
  | 'tier'
  | 'winrate'
  | 'counter'
  | 'countered'
  | 'synergy'
  | 'map'
  // 禁用推薦
  | 'threat'
  | 'answered'
  | 'allyThreat'
  | 'pickrate'
  | 'banrate'
/** strength：Overpicker 分數的絕對值（1 = 有優勢、2 = 強烈） */
export type Reason = { kind: ReasonKind; points: number; hero?: string; strength?: number; text: string | null }
export type Recommendation = { hero: Hero; score: number; reasons: Reason[] }

export type RelationIndex = {
  /** a 對上 b 的分數，-2..2（正數 = a 克制 b） */
  vs: (a: string, b: string) => number
  /** a 和 b 同隊的配合分數，-2..2 */
  syn: (a: string, b: string) => number
  /** 英雄在地圖上的分數，-2..2 */
  onMap: (map: string, hero: string) => number
  /** 英雄在某個點位的分數，-2..2；沒有這個點位回傳 null */
  onPoint: (map: string, point: string, hero: string) => number | null
  /** 原因文字（cyrus）：a 克制 b 的原因 */
  counterReason: (a: string, b: string) => string | null
  synergyReason: (a: string, b: string) => string | null
  mapReason: (map: string, hero: string) => string | null
  heroes: string[]
}

const pair = (a: string, b: string) => (a < b ? `${a}+${b}` : `${b}+${a}`)

export function indexRelations(op: Overpicker, rel: Relations | null): RelationIndex {
  const at = new Map(op.heroes.map((id, i) => [id, i]))
  const cell = (g: number[][], a: string, b: string) => {
    const i = at.get(a)
    const j = at.get(b)
    return i == null || j == null ? 0 : g[i]?.[j] ?? 0
  }
  const counterText = new Map<string, string>()
  for (const [a, b, , , reason] of rel?.counters ?? []) if (reason && !counterText.has(`${a}>${b}`)) counterText.set(`${a}>${b}`, reason)
  const synergyText = new Map<string, string>()
  for (const [a, b, , reason] of rel?.synergies ?? []) if (reason && !synergyText.has(pair(a, b))) synergyText.set(pair(a, b), reason)
  return {
    vs: (a, b) => cell(op.counter, a, b),
    // 配合表大致對稱，兩個方向取絕對值大的
    syn: (a, b) => {
      const x = cell(op.synergy, a, b)
      const y = cell(op.synergy, b, a)
      return Math.abs(y) > Math.abs(x) ? y : x
    },
    onMap: (map, hero) => {
      const i = at.get(hero)
      return i == null ? 0 : op.maps[map]?.[i] ?? 0
    },
    onPoint: (map, point, hero) => {
      const row = pointRow(op, map, point)
      const i = at.get(hero)
      return row && i != null ? (row[i] ?? 0) : null
    },
    counterReason: (a, b) => counterText.get(`${a}>${b}`) ?? null,
    synergyReason: (a, b) => synergyText.get(pair(a, b)) ?? null,
    mapReason: (map, hero) => rel?.maps[map]?.heroes.find(([h]) => h === hero)?.[1] ?? null,
    heroes: op.heroes,
  }
}

export type DraftInput = {
  heroes: Hero[]
  idx: RelationIndex
  stats: Record<string, HeroStat> | null
  allies: string[]
  enemies: string[]
  map: string | null
  /** 點位（lib/points.ts 的值）；null = 整張地圖 */
  point?: string | null
  /** 只推薦這個角色；null = 全部 */
  role: Role | null
  /** Overpicker 分級：英雄 ID → S～D */
  tiers?: Record<string, Tier> | null
}

const TIER_STEP: Record<Tier, number> = { S: 2, A: 1, B: 0, C: -1, D: -2 }

export function recommend({ heroes, idx, stats, allies, enemies, map, point, role, tiers }: DraftInput): Recommendation[] {
  const out: Recommendation[] = []
  for (const hero of heroes) {
    if (role && hero.role !== role) continue
    if (allies.includes(hero.id)) continue // 同一隊不能重複
    const reasons: Reason[] = []

    const t = tiers?.[hero.id]
    if (t) reasons.push({ kind: 'tier', points: TIER_STEP[t] * WEIGHTS.tier, text: t })
    const win = stats?.[hero.id]?.[0]
    if (win != null) reasons.push({ kind: 'winrate', points: (win - 50) * WEIGHTS.winrate, text: `${win.toFixed(1)}%` })

    for (const e of enemies) {
      const v = idx.vs(hero.id, e)
      if (v > 0) reasons.push({ kind: 'counter', points: v * WEIGHTS.counter, hero: e, strength: v, text: idx.counterReason(hero.id, e) })
      if (v < 0) reasons.push({ kind: 'countered', points: v * WEIGHTS.countered, hero: e, strength: -v, text: idx.counterReason(e, hero.id) })
    }

    for (const a of allies) {
      const v = idx.syn(hero.id, a)
      if (v !== 0)
        reasons.push({ kind: 'synergy', points: v * WEIGHTS.synergy, hero: a, strength: v, text: v > 0 ? idx.synergyReason(hero.id, a) : null })
    }

    if (map) {
      const v = (point ? idx.onPoint(map, point, hero.id) : null) ?? idx.onMap(map, hero.id)
      if (v !== 0) reasons.push({ kind: 'map', points: v * WEIGHTS.map, strength: v, text: v > 0 ? idx.mapReason(map, hero.id) : null })
    }

    const score = reasons.reduce((s, r) => s + r.points, 0)
    // 原因排序：克制、配合、地圖影響大的在前，分級、勝率固定最後
    const last = (r: Reason) => (r.kind === 'winrate' ? 2 : r.kind === 'tier' ? 1 : 0)
    reasons.sort((a, b) => last(a) - last(b) || Math.abs(b.points) - Math.abs(a.points))
    out.push({ hero, score, reasons })
  }
  return out.sort((a, b) => b.score - a.score)
}

/** 角色佇列：每隊 1 肉盾、2 攻擊、2 輔助 */
export const ROLE_SLOTS: Record<Role, number> = { tank: 1, damage: 2, support: 2 }
/** 6v6：誰都能選任何職責，只限每隊最多 2 肉盾 */
export const ROLE_SLOTS_6V6: Record<Role, number> = { tank: 2, damage: 6, support: 6 }

// ---------------- 禁用推薦 ----------------

export const BAN_WEIGHTS = {
  /** 勝率每高 1% */
  winrate: 1,
  /** 選用率每 1%（越常遇到越值得禁） */
  pickrate: 0.15,
  /** 禁用率每 1%（大家都覺得強） */
  banrate: 0.05,
  /** 克制你的一隻常用英雄：Overpicker 分數（1 或 2）× 此值 */
  threat: 2.5,
  /** 你的常用英雄克制牠：分數 × 此值（扣分，不必禁） */
  answered: 1.5,
  /** 克制隊友想玩的一隻英雄（預選畫面讀到的）：分數 × 此值；比你自己的輕，隊友不一定真的會選 */
  allyThreat: 1,
}

export type BanInput = {
  heroes: Hero[]
  idx: RelationIndex
  stats: Record<string, HeroStat> | null
  /** 你的常用英雄 */
  pool: string[]
  /** 隊友想玩的英雄（預選畫面讀到的，不含你的常用英雄） */
  allies?: string[]
}

/** 推薦禁用：版本強度＋對你常用英雄的威脅；常用英雄本身不列入 */
export function recommendBans({ heroes, idx, stats, pool, allies = [] }: BanInput): Recommendation[] {
  // 常用英雄超過 3 隻時，每隻的威脅分依比例縮小，總分才不會蓋過版本強度
  const scale = Math.min(1, 3 / Math.max(1, pool.length))
  const mates = allies.filter((a) => !pool.includes(a))
  const mateScale = Math.min(1, 2 / Math.max(1, mates.length))
  const out: Recommendation[] = []
  for (const hero of heroes) {
    if (pool.includes(hero.id) || mates.includes(hero.id)) continue
    const reasons: Reason[] = []
    const [win, pick, ban] = stats?.[hero.id] ?? [null, null, null]
    for (const p of pool) {
      const v = idx.vs(hero.id, p)
      if (v > 0)
        reasons.push({ kind: 'threat', points: v * BAN_WEIGHTS.threat * scale, hero: p, strength: v, text: idx.counterReason(hero.id, p) })
      if (v < 0)
        reasons.push({ kind: 'answered', points: v * BAN_WEIGHTS.answered * scale, hero: p, strength: -v, text: idx.counterReason(p, hero.id) })
    }
    for (const m of mates) {
      const v = idx.vs(hero.id, m)
      if (v > 0)
        reasons.push({ kind: 'allyThreat', points: v * BAN_WEIGHTS.allyThreat * mateScale, hero: m, strength: v, text: idx.counterReason(hero.id, m) })
    }
    reasons.sort((a, b) => Math.abs(b.points) - Math.abs(a.points))
    if (win != null) reasons.push({ kind: 'winrate', points: (win - 50) * BAN_WEIGHTS.winrate, text: `${win.toFixed(1)}%` })
    if (pick != null) reasons.push({ kind: 'pickrate', points: pick * BAN_WEIGHTS.pickrate, text: `${pick.toFixed(1)}%` })
    if (ban != null && ban > 0) reasons.push({ kind: 'banrate', points: ban * BAN_WEIGHTS.banrate, text: `${ban.toFixed(1)}%` })
    out.push({ hero, score: reasons.reduce((s, r) => s + r.points, 0), reasons })
  }
  return out.sort((a, b) => b.score - a.score)
}

/** 某隻英雄的剋星（依分數、再依剋星的勝率排序） */
export function countersOf(heroId: string, idx: RelationIndex, stats: Record<string, HeroStat> | null) {
  const list: { hero: string; s: number; reason: string | null }[] = []
  for (const h of idx.heroes) {
    const v = idx.vs(h, heroId)
    if (v > 0) list.push({ hero: h, s: v, reason: idx.counterReason(h, heroId) })
  }
  const win = (id: string) => stats?.[id]?.[0] ?? 50
  return list.sort((x, y) => y.s - x.s || win(y.hero) - win(x.hero))
}
