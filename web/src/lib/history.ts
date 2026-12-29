/**
 * 桌面版的對戰紀錄：每場辨識到的地圖、陣容、自己玩的英雄、禁用、勝負，只存在這台電腦（localStorage）。
 * 辨識結果（vision-match）每次更新就寫進同一筆；勝負由比賽結束畫面自動判斷，手動改過的不會被蓋掉。
 */
import { useSyncExternalStore } from 'react'
import type { Role } from '../data/stats.ts'
import type { VisionMatch } from './vision.ts'

export type Outcome = 'win' | 'loss' | 'draw'

export type MatchRecord = {
  id: string
  /** 第一次、最後一次收到這場辨識結果的時間（ms） */
  start: number
  end: number
  map: string | null
  /** 自己這場玩過的英雄（依出現順序，換角會有好幾隻） */
  played: string[]
  role: Role | null
  /** 我方陣容（最後一次看到的計分面板） */
  ally: string[]
  /** 對面這場出現過的所有英雄（對面換角也算） */
  enemy: string[]
  bans: string[]
  result: Outcome | null
  /** 勝負是手動設定的（之後的自動辨識不會蓋掉） */
  manual?: boolean
  /** 對戰時間（秒，賽後總結畫面） */
  duration: number | null
  rankLow: string | null
  rankHigh: string | null
}

const KEY = 'bw-history'
const MAX = 2000
/** 每次開程式辨識的場次從 1 重新算：加上這次啟動的時間才不會跟上次的紀錄撞在一起 */
const LAUNCH = Date.now().toString(36)

let cache: MatchRecord[] | null = null
const subs = new Set<() => void>()

function read(): MatchRecord[] {
  if (cache) return cache
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    cache = Array.isArray(v) ? v : []
  } catch {
    cache = []
  }
  return cache
}

function write(list: MatchRecord[]) {
  cache = list.slice(0, MAX)
  try {
    localStorage.setItem(KEY, JSON.stringify(cache))
  } catch {
    /* 空間滿了：留在記憶體裡，至少這次開著時看得到 */
  }
  subs.forEach((f) => f())
}

function subscribe(f: () => void) {
  subs.add(f)
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      cache = null
      f()
    }
  }
  window.addEventListener('storage', onStorage)
  return () => {
    subs.delete(f)
    window.removeEventListener('storage', onStorage)
  }
}

/** 全部紀錄（新的在前） */
export function useHistory(): MatchRecord[] {
  return useSyncExternalStore(subscribe, read)
}

const heroIds = (slots: VisionMatch['ally']) => slots.map((s) => s.hero).filter((h): h is string => Boolean(h))

/** 收到辨識結果：看過計分面板或讀到勝負，才算一場比賽，寫進紀錄 */
export function recordMatch(m: VisionMatch) {
  if (!m.board && !m.result) return
  const id = `${LAUNCH}-${m.game}`
  const list = [...read()]
  const i = list.findIndex((r) => r.id === id)
  const now = Date.now()
  const old: MatchRecord =
    i >= 0
      ? list[i]
      : { id, start: now, end: now, map: null, played: [], role: null, ally: [], enemy: [], bans: [], result: null, duration: null, rankLow: null, rankHigh: null }
  const r: MatchRecord = { ...old, end: now, played: [...old.played], enemy: [...old.enemy] }
  if (m.map) r.map = m.map
  if (m.myRole) r.role = m.myRole
  const me = m.me != null ? m.ally[m.me]?.hero : null
  if (me && !r.played.includes(me)) r.played.push(me)
  if (m.board) {
    const ally = heroIds(m.ally)
    if (ally.length) r.ally = ally
    for (const h of heroIds(m.enemy)) if (!r.enemy.includes(h)) r.enemy.push(h)
  }
  if (m.bans.length) r.bans = [...m.bans]
  if (m.rankLow) r.rankLow = m.rankLow
  if (m.rankHigh) r.rankHigh = m.rankHigh
  if (m.result && !r.manual) r.result = m.result
  if (m.duration) r.duration = m.duration
  if (i >= 0) list[i] = r
  else list.unshift(r)
  write(list)
}

/** 手動設定勝負（null＝不知道） */
export function setResult(id: string, result: Outcome | null) {
  write(read().map((r) => (r.id === id ? { ...r, result, manual: true } : r)))
}

export function removeMatch(id: string) {
  write(read().filter((r) => r.id !== id))
}

export function clearHistory() {
  write([])
}

/** 匯出成 JSON 字串（備份用） */
export function exportHistory(): string {
  return JSON.stringify({ app: 'BeyondWatch', kind: 'history', version: 1, matches: read() }, null, 1)
}

/** 匯入備份：同一筆（id 一樣）以備份為準，其餘合併；回傳新增幾筆 */
export function importHistory(text: string): number {
  const v = JSON.parse(text)
  const incoming: MatchRecord[] = Array.isArray(v) ? v : v?.matches
  if (!Array.isArray(incoming)) throw new Error('not a history file')
  const ok = incoming.filter((r) => r && typeof r.id === 'string' && typeof r.start === 'number' && Array.isArray(r.played))
  const byId = new Map(read().map((r) => [r.id, r]))
  let added = 0
  for (const r of ok) {
    if (!byId.has(r.id)) added++
    byId.set(r.id, r)
  }
  write([...byId.values()].sort((a, b) => b.start - a.start))
  return added
}

export type Tally = { games: number; win: number; loss: number; draw: number }
export const emptyTally = (): Tally => ({ games: 0, win: 0, loss: 0, draw: 0 })

export function addTo(t: Tally, r: MatchRecord) {
  t.games++
  if (r.result) t[r.result]++
}

/** 勝率：只算有勝負的場次（平手算進分母） */
export function winRate(t: Tally): number | null {
  const decided = t.win + t.loss + t.draw
  return decided ? (t.win / decided) * 100 : null
}
