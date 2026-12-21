/** 官方數據（scraper/scrape.ts 每天產生到 public/data/）的型別與讀取 */

export type Role = 'tank' | 'damage' | 'support'
export type Hero = {
  id: string
  name: string
  nameEn: string
  role: Role
  subrole: string
  color: string
  portrait: string
}
export type GameMap = { id: string; name: string; nameEn: string; mode: string; modeName: string }
export type Meta = {
  updatedAt: string
  source: string
  heroes: Hero[]
  maps: GameMap[]
  filters: { inputs: string[]; regions: string[]; tiers: string[]; modes: string[] }
}
/** [勝率, 選用率, 禁用率]，百分比；資料不足為 null */
export type HeroStat = [number | null, number | null, number | null]
/** key = `${tier}|${mapId}`，快速對戰只有 tier=All；競技有「各階級 × all-maps」與「All × 各地圖」 */
export type StatsFile = Record<string, Record<string, HeroStat>>

export type Query = {
  input: 'PC' | 'Console'
  mode: 'comp' | 'qp'
  region: 'Americas' | 'Asia' | 'Europe'
  tier: string
  map: string
}

const cache = new Map<string, Promise<unknown>>()
function getJSON<T>(path: string): Promise<T> {
  if (!cache.has(path)) {
    cache.set(
      path,
      fetch(`${import.meta.env.BASE_URL}data/${path}`).then((r) => {
        if (!r.ok) throw new Error(`讀取 ${path} 失敗：HTTP ${r.status}`)
        return r.json()
      }),
    )
  }
  return cache.get(path) as Promise<T>
}

export const loadMeta = () => getJSON<Meta>('meta.json')

/** 取得某條件下每隻英雄的數據；條件組合沒有資料時回傳 null */
export async function loadStats(q: Query): Promise<Record<string, HeroStat> | null> {
  const file = await getJSON<StatsFile>(`stats/${q.input}-${q.mode}-${q.region}.json`)
  const tier = q.mode === 'qp' ? 'All' : q.tier
  return file[`${tier}|${q.map}`] ?? null
}

/** 克制／配合／地圖推薦（scraper/import-cyrus.ts 產生，資料由 cyrus123456 整理） */
export type Relations = {
  source: { repo: string; commit: string; author: string; note: string }
  /** [克制者, 被克制者, 強度 1~3, 類型, 原因] */
  counters: [string, string, number, string, string | null][]
  /** [搭檔, 被搭配的英雄, 強度 1~3, 原因] */
  synergies: [string, string, number, string | null][]
  maps: Record<string, { tags: Record<string, string | boolean>; desc: string | null; heroes: [string, string | null][] }>
}
export const loadRelations = () => getJSON<Relations>('relations.json')
