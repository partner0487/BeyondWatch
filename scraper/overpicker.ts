/**
 * 抓 Overpicker（overpicker.com，by Autopoietico）的克制、配合、地圖分數與英雄分級。
 * 已在 Overpicker 的 Discord 詢問過，對方歡迎使用。
 * 數據直接寫在各頁面的 <script> 裡（const counterMatrix = {...}），只解析 JSON，不執行對方的程式碼。
 *
 * 輸出 web/public/data/overpicker.json：
 *   heroes   英雄 ID 順序（官方 ID）
 *   counter  counter[i][j] = heroes[i] 對上 heroes[j] 的分數，-2..2（原站 -20..20 除以 10；正數 = i 克制 j）
 *   synergy  synergy[i][j] = 兩隻同隊的配合分數，-2..2
 *   maps     { 地圖 ID: 每隻英雄在這張地圖的分數 -2..2（順序同 heroes） }
 *   points   { 地圖 ID: { mode, names: 點位英文名, score[點位][英雄], defense?[點位][英雄] } }
 *            控制＝三張子地圖、護送／混合＝A/B/C 段（score 是進攻、defense 是防守）、推進＝Ally/Mid/Enemy、閃點＝五個點
 *   tiers    { All | Community | Bronze..Grandmaster: { 英雄 ID: "S" | "A" | "B" | "C" | "D" } }
 *
 * 抓失敗就整份保留上次的檔案（不寫入），由每日 GitHub Action 執行。
 * 用法：node scraper/overpicker.ts
 */
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', 'web', 'public', 'data')
const BASE = 'https://overpicker.com'
const UA = 'Mozilla/5.0 (compatible; BeyondWatch/1.0; +https://beyond-watch.vercel.app)'
const RANKS: Record<string, string> = {
  all: 'All',
  community: 'Community',
  Bronze: 'Bronze',
  Silver: 'Silver',
  Gold: 'Gold',
  Platinum: 'Platinum',
  Emerald: 'Emerald',
  Diamond: 'Diamond',
  Master: 'Master',
  GrandMaster: 'Grandmaster',
}

type Meta = { heroes: { id: string; nameEn: string }[]; maps: { id: string; nameEn: string }[] }
type Matrix = Record<string, Record<string, number>>
type PointScore = { score?: number; attack?: number; defense?: number }
type MapData = Record<
  string,
  {
    type: string
    points: string[]
    columns: { pointName: string; dual: boolean }[]
    heroes: Record<string, { overall: number; points?: Record<string, PointScore> }>
  }
>

async function page(path: string) {
  const res = await fetch(BASE + path, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`${path} → HTTP ${res.status}`)
  return res.text()
}

/** 取出 `const name = {...};` 的 JSON（依括號配對切出來再 JSON.parse） */
function jsonVar<T>(html: string, name: string): T {
  const m = new RegExp(`const\\s+${name}\\s*=\\s*`).exec(html)
  if (!m) throw new Error(`找不到 ${name}`)
  const start = m.index + m[0].length
  const open = html[start]
  if (open !== '{' && open !== '[') throw new Error(`${name} 不是物件或陣列`)
  let depth = 0
  let inStr = false
  for (let i = start; i < html.length; i++) {
    const c = html[i]
    if (inStr) {
      if (c === '\\') i++
      else if (c === '"') inStr = false
      continue
    }
    if (c === '"') inStr = true
    else if (c === '{' || c === '[') depth++
    else if (c === '}' || c === ']') {
      depth--
      if (depth === 0) return JSON.parse(html.slice(start, i + 1)) as T
    }
  }
  throw new Error(`${name} 括號沒有配對`)
}

const key = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')

/** 原站分數 -20..20 → -2..2 */
const score = (v: unknown) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 0
  return Math.max(-2, Math.min(2, Math.round(v / 10)))
}

async function main() {
  const meta = JSON.parse(await readFile(join(DATA, 'meta.json'), 'utf8')) as Meta
  const heroByName = new Map(meta.heroes.map((h) => [key(h.nameEn), h.id]))
  const mapByName = new Map(meta.maps.map((m) => [key(m.nameEn), m.id]))
  const heroId = (name: string) => {
    const id = heroByName.get(key(name))
    if (!id) throw new Error(`英雄對不到官方 ID：${name}`)
    return id
  }
  // 原站「Watchpoint: Grímsvötn」、官方「Grímsvötn」：比對不到時看結尾
  const mapId = (name: string) => {
    const k = key(name)
    const id = mapByName.get(k) ?? [...mapByName].find(([n]) => k.endsWith(n) || n.endsWith(k))?.[1]
    if (!id) throw new Error(`地圖對不到官方 ID：${name}`)
    return id
  }

  const [countersHtml, synergiesHtml, mapsHtml, tiersHtml] = [
    await page('/counters'),
    await page('/synergies'),
    await page('/maps'),
    await page('/tiers'),
  ]

  const heroes = meta.heroes.map((h) => h.id)
  const index = new Map(heroes.map((id, i) => [id, i]))
  const toGrid = (m: Matrix, what: string) => {
    const grid = heroes.map(() => heroes.map(() => 0))
    const seen = new Set<string>()
    for (const [a, row] of Object.entries(m)) {
      const i = index.get(heroId(a))!
      seen.add(heroes[i])
      for (const [b, v] of Object.entries(row)) grid[i][index.get(heroId(b))!] = score(v)
    }
    const missing = heroes.filter((id) => !seen.has(id))
    if (missing.length) console.warn(`${what}：Overpicker 還沒有 ${missing.join(', ')}（分數當 0）`)
    return grid
  }
  const counter = toGrid(jsonVar<Matrix>(countersHtml, 'counterMatrix'), '克制')
  const synergy = toGrid(jsonVar<Matrix>(synergiesHtml, 'synergyMatrix'), '配合')

  const maps: Record<string, number[]> = {}
  const points: Record<string, { mode: string; names: string[]; score: number[][]; defense?: number[][] }> = {}
  for (const [name, m] of Object.entries(jsonVar<MapData>(mapsHtml, 'mapData'))) {
    const id = mapId(name)
    const row = heroes.map(() => 0)
    for (const [h, v] of Object.entries(m.heroes)) row[index.get(heroId(h))!] = score(v.overall)
    maps[id] = row
    // 各點位：雙邊（攻／守分開）的點位 score 放進攻、defense 放防守
    const dual = m.columns.some((c) => c.dual)
    const grid = (pick: (p: PointScore) => number | undefined) =>
      m.points.map((pt) => {
        const r = heroes.map(() => 0)
        for (const [h, v] of Object.entries(m.heroes)) r[index.get(heroId(h))!] = score(pick(v.points?.[pt] ?? {}))
        return r
      })
    points[id] = {
      mode: m.type.toLowerCase(),
      names: m.points,
      score: grid((p) => (dual ? p.attack : p.score)),
      ...(dual ? { defense: grid((p) => p.defense) } : {}),
    }
  }

  // 分級頁是一般 HTML：每個 data-rank 區塊裡有「Tier - S」…「Tier - D」，底下是英雄連結 /heroes/<id>
  const tiers: Record<string, Record<string, string>> = {}
  for (const block of tiersHtml.split('data-rank="').slice(1)) {
    const rank = RANKS[block.slice(0, block.indexOf('"'))]
    if (!rank || tiers[rank]) continue
    const parts = block.split(/>\s*Tier - ([SABCD])\s*</)
    const out: Record<string, string> = {}
    for (let i = 1; i < parts.length; i += 2) {
      for (const [, id] of parts[i + 1].matchAll(/href="\/heroes\/([\w-]+)"/g)) {
        if (index.has(id) && !out[id]) out[id] = parts[i]
      }
    }
    if (Object.keys(out).length) tiers[rank] = out
  }
  for (const r of Object.values(RANKS)) if (!tiers[r]) throw new Error(`分級頁少了 ${r}`)

  const updated = /Last Update:[\s\S]{0,120}?(\d{4}-\d{2}-\d{2})/.exec(countersHtml)?.[1] ?? null
  const out = {
    source: {
      site: BASE,
      author: 'Autopoietico',
      updated,
      note: '克制、配合、地圖分數與英雄分級來自 Overpicker，經作者同意使用',
    },
    heroes,
    counter,
    synergy,
    maps,
    points,
    tiers,
  }
  // 矩陣一列一行，diff 比較好讀
  const json = JSON.stringify(out, null, 1)
    .replace(/\[\s+(-?\d)([\s,\-\d]*?)\s+\]/g, (s) => s.replace(/\s+/g, ''))
    .replace(/"heroes": \[[^\]]*\]/, `"heroes": ${JSON.stringify(heroes)}`)
  await writeFile(join(DATA, 'overpicker.json'), json + '\n')
  const n = (g: number[][]) => g.flat().filter((v) => v !== 0).length
  console.log(
    `完成：${heroes.length} 隻英雄、克制 ${n(counter)} 格、配合 ${n(synergy)} 格、地圖 ${Object.keys(maps).length} 張、分級 ${Object.keys(tiers).length} 組（Overpicker 更新於 ${updated}）`,
  )
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
