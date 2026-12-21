/**
 * 抓暴雪官方英雄數據頁（overwatch.blizzard.com/rates）。
 * 數據直接寫在頁面 <blz-data-table allrows="..."> 屬性裡（HTML 編碼的 JSON），不需要 API。
 *
 * 輸出到 web/public/data/：
 *   meta.json                       英雄（中英文名、角色、子角色、頭像）、地圖（中英文名、模式）、篩選選項
 *   stats/{input}-{mode}-{region}.json
 *     { "<tier>|<map>": { "<heroId>": [勝率, 選用率, 禁用率] } }   數值為百分比，資料不足為 null
 *
 * 快速對戰不分階級（官方實測 tier 參數無效），只存 tier=All。
 * 競技：每個階級 × 全部地圖，加上全部階級 × 每張地圖。
 * 單一組合抓失敗時沿用上次的資料，不會整份作廢。
 *
 * 用法：node scraper/scrape.ts [--limit N]   （Node 22.18+，直接跑 TypeScript）
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { addRankRanges, RANGES, SINGLE_TIERS } from './rank-ranges.ts'

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'web', 'public', 'data')
const BASE = 'https://overwatch.blizzard.com'
const UA = 'Mozilla/5.0 (compatible; ow-stats-scraper/1.0)'
const CONCURRENCY = 4

const INPUTS = ['PC', 'Console'] as const
const REGIONS = ['Americas', 'Asia', 'Europe'] as const
const TIERS = ['All', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Emerald', 'Diamond', 'Master', 'Grandmaster'] as const
const MODES = { qp: '0', comp: '1' } as const
type Mode = keyof typeof MODES

type Row = {
  id: string
  cells: { name: string; winrate: unknown; pickrate: unknown; banrate: unknown }
  hero: { color: string; name: string; portrait: string; subrole: string; role: string }
}
type Triple = [number | null, number | null, number | null]

const decode = (s: string) =>
  s.replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function fetchPage(lang: string, q: Record<string, string>, tries = 3): Promise<string> {
  const url = `${BASE}/${lang}/rates/?${new URLSearchParams(q)}`
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': lang } })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const html = await res.text()
      if (!html.includes('allrows=')) throw new Error('頁面沒有 allrows')
      return html
    } catch (e) {
      if (i >= tries) throw new Error(`${url}: ${(e as Error).message}`)
      await sleep(1500 * i)
    }
  }
}

function parseRows(html: string): Row[] {
  const m = html.match(/allrows="([^"]*)"/)
  if (!m) throw new Error('找不到 allrows')
  const rows = JSON.parse(decode(m[1])) as Row[]
  if (!Array.isArray(rows) || rows.length < 30) throw new Error(`英雄數量異常：${rows?.length}`)
  return rows
}

/** 地圖：<optgroup label="控制"><option value="busan">釜山</option>… */
function parseMaps(html: string) {
  const maps: { id: string; name: string; mode: string }[] = []
  for (const g of html.matchAll(/<optgroup[^>]*label="([^"]*)"[^>]*>([\s\S]*?)<\/optgroup>/g)) {
    for (const o of g[2].matchAll(/<option[^>]*value="([^"]+)"[^>]*>([^<]*)<\/option>/g)) {
      maps.push({ id: o[1], name: decode(o[2]).trim(), mode: decode(g[1]).trim() })
    }
  }
  return maps
}

const query = (input: string, mode: Mode, region: string, tier: string, map: string) => ({
  input, map, region, role: 'All', rq: MODES[mode], tier,
})

async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<void>) {
  let i = 0
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await fn(items[i++]) }))
}

async function main() {
  const limitArg = process.argv.indexOf('--limit')
  const limit = limitArg > 0 ? Number(process.argv[limitArg + 1]) : Infinity

  // 1. 中英文頁各抓一次：英雄名單、地圖名單
  const first = query('PC', 'comp', 'Asia', 'All', 'all-maps')
  const [zh, en] = await Promise.all([fetchPage('zh-tw', first), fetchPage('en-us', first)])
  const zhRows = parseRows(zh)
  const enName = new Map(parseRows(en).map((r) => [r.id, r.cells.name]))
  const zhMaps = parseMaps(zh)
  const enMaps = new Map(parseMaps(en).map((m) => [m.id, m]))
  if (zhMaps.length < 10) throw new Error(`地圖數量異常：${zhMaps.length}`)

  const heroes = zhRows
    .map((r) => ({
      id: r.id,
      name: r.hero.name,
      nameEn: enName.get(r.id) ?? r.hero.name,
      role: r.hero.role.toLowerCase(),
      subrole: r.hero.subrole,
      color: `#${r.hero.color.slice(0, 6)}`,
      portrait: r.hero.portrait,
    }))
    .sort((a, b) => a.nameEn.localeCompare(b.nameEn))
  const maps = zhMaps.map((m) => ({
    id: m.id,
    name: m.name,
    nameEn: enMaps.get(m.id)?.name ?? m.id,
    mode: (enMaps.get(m.id)?.mode ?? m.mode).toLowerCase(),
    modeName: m.mode,
  }))

  // 2. 要抓的組合
  type Job = { file: string; key: string; q: Record<string, string> }
  const jobs: Job[] = []
  for (const input of INPUTS) for (const region of REGIONS) {
    const comp = `${input}-comp-${region}`
    for (const tier of TIERS) jobs.push({ file: comp, key: `${tier}|all-maps`, q: query(input, 'comp', region, tier, 'all-maps') })
    for (const m of maps) jobs.push({ file: comp, key: `All|${m.id}`, q: query(input, 'comp', region, 'All', m.id) })
    const qp = `${input}-qp-${region}`
    for (const m of [{ id: 'all-maps' }, ...maps]) jobs.push({ file: qp, key: `All|${m.id}`, q: query(input, 'qp', region, 'All', m.id) })
  }
  const todo = jobs.slice(0, limit)

  // 3. 讀上次的資料當底，抓到的蓋上去
  await mkdir(join(OUT, 'stats'), { recursive: true })
  const files = new Map<string, Record<string, Record<string, Triple>>>()
  for (const f of new Set(jobs.map((j) => j.file))) {
    try { files.set(f, JSON.parse(await readFile(join(OUT, 'stats', `${f}.json`), 'utf8'))) } catch { files.set(f, {}) }
  }

  let done = 0
  const failed: string[] = []
  const t0 = Date.now()
  await pool(todo, CONCURRENCY, async (job) => {
    try {
      const rows = parseRows(await fetchPage('en-us', job.q))
      const entry: Record<string, Triple> = {}
      for (const r of rows) entry[r.id] = [num(r.cells.winrate), num(r.cells.pickrate), num(r.cells.banrate)]
      files.get(job.file)![job.key] = entry
    } catch (e) {
      failed.push(`${job.file} ${job.key}: ${(e as Error).message}`)
    }
    if (++done % 25 === 0 || done === todo.length) console.log(`${done}/${todo.length}（${((Date.now() - t0) / 1000).toFixed(0)} 秒）`)
  })

  // 4. 競技加上「X+」牌位區間（rank-ranges.ts）
  for (const [f, data] of files) {
    if (!f.includes('-comp-')) continue
    const w = addRankRanges(data)
    console.log(`${f} 各牌位場數比例：${w ? SINGLE_TIERS.map((t, i) => `${t} ${(w[i] * 100).toFixed(1)}%`).join('、') : '資料不足，沒算區間'}`)
  }

  // 5. 寫檔（key 排序，讓 git diff 穩定）
  const sortObj = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)))
  for (const [f, data] of files) {
    const sorted = sortObj(Object.fromEntries(Object.entries(data).map(([k, v]) => [k, sortObj(v)])))
    await writeFile(join(OUT, 'stats', `${f}.json`), JSON.stringify(sorted))
  }
  const meta = {
    updatedAt: new Date().toISOString(),
    source: `${BASE}/zh-tw/rates/`,
    heroes,
    maps,
    filters: { inputs: INPUTS, regions: REGIONS, tiers: [...TIERS, ...Object.keys(RANGES)], modes: Object.keys(MODES) },
  }
  await writeFile(join(OUT, 'meta.json'), JSON.stringify(meta, null, 1))

  console.log(`完成：${heroes.length} 隻英雄、${maps.length} 張地圖、${todo.length - failed.length}/${todo.length} 組成功`)
  if (failed.length) {
    console.warn(`失敗 ${failed.length} 組（沿用舊資料）：\n  ${failed.slice(0, 20).join('\n  ')}`)
    if (failed.length > todo.length / 2) process.exit(1) // 大半失敗多半是頁面改版，讓 Actions 報錯
  }
}

main().catch((e) => { console.error(e); process.exit(1) })
