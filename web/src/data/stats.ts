import { MAP_MODE_LABEL } from './labels.ts'
import { isEn, t } from '../lib/i18n.ts'
import { isDesktop } from '../lib/desktop.ts'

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

/** 桌面版先抓網站上每天更新的數據，抓不到（離線、逾時）再用程式內建的那份 */
const REMOTE_DATA = 'https://beyond-watch.vercel.app/data/'

async function fetchJSON(path: string) {
  if (isDesktop) {
    try {
      const r = await fetch(REMOTE_DATA + path, { signal: AbortSignal.timeout(4000), cache: 'no-cache' })
      if (r.ok) return await r.json()
    } catch {
      // 離線或逾時：改用內建數據
    }
  }
  const r = await fetch(`${import.meta.env.BASE_URL}data/${path}`)
  if (!r.ok) throw new Error(t(`讀取 ${path} 失敗：HTTP ${r.status}`, `Failed to load ${path}: HTTP ${r.status}`))
  return r.json()
}

const cache = new Map<string, Promise<unknown>>()
function getJSON<T>(path: string): Promise<T> {
  if (!cache.has(path)) cache.set(path, fetchJSON(path))
  return cache.get(path) as Promise<T>
}

/** 英文介面：英雄、地圖名換成英文（nameEn 不變，搜尋兩種都找得到） */
export const loadMeta = () =>
  getJSON<Meta>('meta.json').then((m) =>
    isEn
      ? {
          ...m,
          heroes: m.heroes.map((h) => ({ ...h, name: h.nameEn })),
          maps: m.maps.map((x) => ({ ...x, name: x.nameEn, modeName: MAP_MODE_LABEL[x.mode] ?? x.modeName })),
        }
      : m,
  )

/** 有英文版的資料檔（xxx.en.json）：英文介面讀英文版，讀不到（還沒部署等）就用中文版 */
const localized = <T,>(file: string): Promise<T> =>
  isEn ? getJSON<T>(file.replace(/\.json$/, '.en.json')).catch(() => getJSON<T>(file)) : getJSON<T>(file)

/** 取得某條件下每隻英雄的數據；條件組合沒有資料時回傳 null */
export async function loadStats(q: Query): Promise<Record<string, HeroStat> | null> {
  const file = await getJSON<StatsFile>(`stats/${q.input}-${q.mode}-${q.region}.json`)
  const tier = q.mode === 'qp' ? 'All' : q.tier
  return file[`${tier}|${q.map}`] ?? null
}

/** 克制／配合／地圖推薦（scraper/import-relations.ts 產生） */
export type Relations = {
  source: { repo: string; commit: string; author: string; note: string }
  /** [克制者, 被克制者, 強度 1~3, 類型, 原因] */
  counters: [string, string, number, string, string | null][]
  /** [搭檔, 被搭配的英雄, 強度 1~3, 原因] */
  synergies: [string, string, number, string | null][]
  maps: Record<string, { nameCn?: string; tags: Record<string, string | boolean>; desc: string | null; heroes: [string, string | null][] }>
}
export const loadRelations = () => localized<Relations>('relations.json')

/** 威能（OWPerks 社群投票）：pct 是投票比例，不是遊戲內選用率 */
export type Perk = { id: string; name: string; desc: string; pct: number }
export type HeroPerks = { minor: Perk[]; major: Perk[] }
export type Perks = { updatedAt: string; source: string; heroes: Record<string, HeroPerks> }
export const loadPerks = () => localized<Perks>('perks.json')

/** 英雄技能（官網，scraper/abilities.ts）；icon 是白色剪影、透明背景，要放在深色底上 */
/** key：預設按鍵；cd：冷卻秒數（兩者來自社群 Wiki，可能沒有） */
export type AbilityKey = 'primary' | 'secondary' | 'ability1' | 'ability2' | 'ultimate' | 'crouch' | 'melee' | 'passive'
/** 兩種型態的英雄才有（D.Va、D.Mon、拉瑪塔）；沒標的是共用 */
export type AbilityForm = 'mech' | 'pilot' | 'omnic' | 'nemesis'
export type Ability = { name: string; desc: string; icon: string; ult?: true; key?: AbilityKey; cd?: number; form?: AbilityForm }
export type Abilities = { updatedAt: string; source: string; heroes: Record<string, Ability[]> }
export const loadAbilities = () => localized<Abilities>('abilities.json')
export const perkIcon = (id: string) => `https://owperks.com/perks-icons/${id}.webp`

/** Overpicker 的克制、配合、地圖分數與英雄分級（scraper/overpicker.ts 每天產生） */
export type Tier = 'S' | 'A' | 'B' | 'C' | 'D'
export type Overpicker = {
  source: { site: string; author: string; updated: string | null; note: string }
  /** 英雄 ID 順序，矩陣的列與欄都照這個順序 */
  heroes: string[]
  /** counter[i][j]：heroes[i] 對上 heroes[j]，-2..2，正數 = i 克制 j */
  counter: number[][]
  /** synergy[i][j]：同隊配合，-2..2 */
  synergy: number[][]
  /** 地圖 ID → 每隻英雄的地圖分數 -2..2 */
  maps: Record<string, number[]>
  /** 地圖 ID → 點位：names 點位英文名；score[點位][英雄]（護送／混合是進攻），defense 只有護送／混合有 */
  points?: Record<string, { mode: string; names: string[]; score: number[][]; defense?: number[][] }>
  /** All（Overpicker 自評）、Community（社群投票）、各階級 → 英雄 ID → 分級 */
  tiers: Record<string, Record<string, Tier>>
}
export const loadOverpicker = () => getJSON<Overpicker>('overpicker.json')

/** 這個版本的英雄改動（scraper/patches.ts 從官方更新說明抓：最近一次賽季更新和之後的熱修正、附錄） */
export type PatchItem = { t: string; sub?: string[] }
export type PatchHero = {
  hero: string | null
  name: string
  icon: string
  /** 5v5／6v6；不分模式（英雄錯誤修正等）是 null */
  mode: '5v5' | '6v6' | null
  group: string
  general: PatchItem[]
  abilities: { name: string; icon: string; items: PatchItem[] }[]
  dev: string | null
}
export type Patch = {
  id: string
  date: string
  title: string
  /** 賽季更新的賽季標題；熱修正、附錄是 null */
  season: string | null
  /** 繁中還沒翻譯時是 en */
  lang: 'zh' | 'en'
  url: string
  heroes: PatchHero[]
}
export type Patches = { updatedAt: string; source: string; patches: Patch[] }
export const loadPatches = () => localized<Patches>('patches.json')
