/**
 * 每天保存一份官方數據的快照，之後拿來畫勝率、選用率走勢（官方頁面只有當下的數字，歷史回不去，所以要自己存）。
 * 在 scrape.ts 之後執行，讀 web/public/data/stats/ 寫到 history/{YYYY-MM-DD}.json（不放進網站，部署時不會帶上）。
 *
 *   { date, fetchedAt, stats: { "{input}-{mode}-{region}": { "<tier>": { "<heroId>": [勝率, 選用率, 禁用率] } } } }
 *
 * 只存「全部地圖」的單一牌位（白金+ 這類區間可以從單一牌位重算，不另外存）。
 * 日期用台灣時間；跟上一份內容一樣就不存（官方沒更新的日子不會多一個檔）。
 * 用法：node scraper/history.ts
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const STATS = join(ROOT, 'web', 'public', 'data', 'stats')
const OUT = join(ROOT, 'history')
const SINGLE = ['All', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Emerald', 'Diamond', 'Master', 'Grandmaster']

type Rates = Record<string, [number | null, number | null, number | null]>
type Snapshot = { date: string; fetchedAt: string; stats: Record<string, Record<string, Rates>> }

const stats: Snapshot['stats'] = {}
for (const f of (await readdir(STATS)).filter((f) => f.endsWith('.json')).sort()) {
  const data = JSON.parse(await readFile(join(STATS, f), 'utf8')) as Record<string, Rates>
  const tiers: Record<string, Rates> = {}
  for (const tier of SINGLE) if (data[`${tier}|all-maps`]) tiers[tier] = data[`${tier}|all-maps`]
  if (Object.keys(tiers).length) stats[f.replace(/\.json$/, '')] = tiers
}
if (!Object.keys(stats).length) {
  console.error('沒有數據可以存')
  process.exit(1)
}

await mkdir(OUT, { recursive: true })
const prev = (await readdir(OUT)).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().at(-1)
const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei' }).format(new Date()) // YYYY-MM-DD
if (prev && prev !== `${date}.json`) {
  const last = JSON.parse(await readFile(join(OUT, prev), 'utf8')) as Snapshot
  if (JSON.stringify(last.stats) === JSON.stringify(stats)) {
    console.log(`數據跟 ${prev} 一樣，不另外存`)
    process.exit(0)
  }
}
const meta = JSON.parse(await readFile(join(ROOT, 'web', 'public', 'data', 'meta.json'), 'utf8')) as { updatedAt: string }
await writeFile(join(OUT, `${date}.json`), JSON.stringify({ date, fetchedAt: meta.updatedAt, stats } satisfies Snapshot) + '\n')
console.log(`已存 history/${date}.json（${Object.keys(stats).length} 組）`)
