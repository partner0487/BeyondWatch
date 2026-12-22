/**
 * 用 BattleTag「登入」：從 OverFast API（讀暴雪官網公開的生涯資料）抓競技最常玩的英雄，自動當成常用英雄。
 * 只存在這台裝置的 localStorage；生涯資料沒公開就讀不到。
 */
import { useSyncExternalStore } from 'react'
import { setPool, getPool } from './pool.ts'
import { overfast } from './overfast.ts'

const KEY = 'bw-player'
/** 多久自動重新讀一次 */
const REFRESH_MS = 6 * 3600 * 1000
/** 常用英雄最多幾隻、佔遊玩時間至少多少才算 */
const MAX_HEROES = 8
const MIN_SHARE = 0.05

export type RoleRank = { division: string; tier: number }
export type Player = {
  tag: string
  /** ok：讀到了；private：生涯資料沒公開（或完全沒有紀錄）；notfound：查無此 BattleTag */
  status: 'ok' | 'private' | 'notfound'
  name?: string
  avatar?: string | null
  ranks?: Partial<Record<'tank' | 'damage' | 'support' | 'open', RoleRank>>
  /** 依遊玩時間排序的常用英雄 */
  heroes?: string[]
  /** 常用英雄算自競技，還是（沒打競技時）所有模式 */
  source?: 'competitive' | 'all'
  fetchedAt: number
}

const listeners = new Set<() => void>()
let cache: Player | null | undefined
let busy = false

function read(): Player | null {
  if (cache !== undefined) return cache
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    cache = v && typeof v.tag === 'string' ? (v as Player) : null
  } catch {
    cache = null
  }
  return cache
}

function write(p: Player | null) {
  cache = p
  if (p) localStorage.setItem(KEY, JSON.stringify(p))
  else localStorage.removeItem(KEY)
  listeners.forEach((f) => f())
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return
    cache = undefined
    listeners.forEach((f) => f())
  })
}

export function usePlayer(): Player | null {
  return useSyncExternalStore((f) => {
    listeners.add(f)
    return () => void listeners.delete(f)
  }, read)
}

/** 「名字#1234」；名字可以是中文 */
export function isBattleTag(s: string) {
  return /^[^#\s]{2,12}#\d{3,6}$/.test(s.trim())
}

type HeroStats = Record<string, { time_played?: number | null } | null>

function getJson(path: string) {
  return overfast(path, true)
}

function topHeroes(heroes: HeroStats | null | undefined): string[] {
  const list = Object.entries(heroes ?? {})
    .map(([id, s]) => [id, s?.time_played ?? 0] as const)
    .filter(([, t]) => t > 0)
    .sort((a, b) => b[1] - a[1])
  const total = list.reduce((n, [, t]) => n + t, 0)
  if (!total) return []
  const picked = list.filter(([, t], i) => i < 3 || t / total >= MIN_SHARE).slice(0, MAX_HEROES)
  return picked.map(([id]) => id)
}

function parseRanks(summary: unknown): Player['ranks'] {
  const comp = (summary as { competitive?: Record<string, Record<string, RoleRank | null> | null> | null })?.competitive
  const plat = comp?.pc ?? comp?.console
  if (!plat) return undefined
  const out: Player['ranks'] = {}
  for (const role of ['tank', 'damage', 'support', 'open'] as const) {
    const r = plat[role]
    if (r?.division) out[role] = { division: r.division, tier: r.tier }
  }
  return Object.keys(out).length ? out : undefined
}

/** 讀取並存起來；常用英雄沒被手動改過才跟著更新 */
export async function loadPlayer(tag: string): Promise<Player> {
  const id = encodeURIComponent(tag.trim().replace('#', '-'))
  const sum = await getJson(`/players/${id}/summary`)
  const prev = read()
  let p: Player
  if (sum.status === 404) {
    p = { tag: tag.trim(), status: 'notfound', fetchedAt: Date.now() }
  } else if (sum.status !== 200) {
    throw new Error(sum.status === 503 || sum.status === 429 ? 'OverFast 正忙，稍後再試' : `讀取失敗（${sum.status}）`)
  } else {
    const s = sum.body as { username?: string; avatar?: string | null }
    const comp = await getJson(`/players/${id}/stats/summary?gamemode=competitive`)
    let heroes = topHeroes((comp.body as { heroes?: HeroStats } | null)?.heroes)
    let source: Player['source'] = 'competitive'
    if (!heroes.length) {
      const all = await getJson(`/players/${id}/stats/summary`)
      heroes = topHeroes((all.body as { heroes?: HeroStats } | null)?.heroes)
      source = 'all'
    }
    p = heroes.length
      ? { tag: tag.trim(), status: 'ok', name: s.username, avatar: s.avatar, ranks: parseRanks(sum.body), heroes, source, fetchedAt: Date.now() }
      : { tag: tag.trim(), status: 'private', name: s.username, avatar: s.avatar, fetchedAt: Date.now() }
  }
  // 常用英雄：還沒設定、或還是上次自動帶入的那組（沒手動改過），才換成新的
  if (p.status === 'ok' && p.heroes) {
    const pool = getPool()
    const untouched = pool.length === 0 || (prev?.heroes && sameSet(pool, prev.heroes))
    if (untouched) setPool(p.heroes)
  }
  write(p)
  return p
}

function sameSet(a: string[], b: string[]) {
  return a.length === b.length && a.every((x) => b.includes(x))
}

export function logoutPlayer() {
  write(null)
}

/** 開啟時：登入過而且資料舊了，背景重新讀一次 */
export function refreshPlayerIfStale() {
  const p = read()
  if (!p || busy || Date.now() - p.fetchedAt < REFRESH_MS) return
  busy = true
  loadPlayer(p.tag)
    .catch(() => {})
    .finally(() => (busy = false))
}

/** 常用英雄是不是還是 BattleTag 自動帶入的那組 */
export function poolFromPlayer(pool: string[], p: Player | null) {
  return !!(p?.status === 'ok' && p.heroes && pool.length && sameSet(pool, p.heroes))
}
