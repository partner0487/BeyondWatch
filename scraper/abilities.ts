/**
 * 英雄技能（名稱、說明、圖示）：透過 OverFast API（讀官網英雄頁）抓中文、英文各一份。
 *
 * 輸出 web/public/data/abilities.json（英文版 abilities.en.json，同樣結構）：
 *   heroes  { 英雄 ID: Ability[] }，順序照官網
 *   Ability { name, desc, icon, ult? }，icon 是官網 CDN 的圖（白色剪影，透明背景）；ult 依 ultimates.ts 標出大招
 *
 * 某位英雄抓失敗就沿用上次的資料；超過一成失敗就不寫入；內容沒變也不改檔。由每日 GitHub Action 執行。
 * 用法：node scraper/abilities.ts
 */
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ULTIMATES } from './ultimates.ts'

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', 'web', 'public', 'data')
const API = 'https://overfast-api.tekrop.fr'
const UA = 'BeyondWatch/1.0 (+https://beyond-watch.vercel.app)'
/** 每個請求之間等多久，別給 OverFast 太大負擔 */
const GAP_MS = 400

type Raw = { name: string; description: string; icon: string }
type Ability = { name: string; desc: string; icon: string; ult?: true }
type Out = { updatedAt: string; source: string; heroes: Record<string, Ability[]> }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

async function hero(id: string, locale: string): Promise<Raw[]> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${API}/heroes/${id}?locale=${locale}`, { headers: { 'User-Agent': UA } })
    if (res.ok) {
      const body = (await res.json()) as { abilities?: Raw[] }
      if (!body.abilities?.length) throw new Error('沒有技能資料')
      return body.abilities
    }
    // 太快被擋或暫時忙碌：等一下再試
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      await sleep(5000 * (attempt + 1))
      continue
    }
    throw new Error(`HTTP ${res.status}`)
  }
}

async function readOld(file: string): Promise<Out | null> {
  try {
    return JSON.parse(await readFile(join(DATA, file), 'utf8')) as Out
  } catch {
    return null
  }
}

const meta = JSON.parse(await readFile(join(DATA, 'meta.json'), 'utf8')) as { heroes: { id: string }[] }
const zh: Out['heroes'] = {}
const en: Out['heroes'] = {}
const oldZh = await readOld('abilities.json')
const oldEn = await readOld('abilities.en.json')
let failed = 0

for (const { id } of meta.heroes) {
  try {
    const e = await hero(id, 'en-us')
    await sleep(GAP_MS)
    const z = await hero(id, 'zh-tw')
    await sleep(GAP_MS)
    // 兩種語言的順序一樣，用英文名稱找大招，再標到同一個位置
    const ultName = ULTIMATES[id]
    const ultAt = ultName ? e.findIndex((a) => norm(a.name) === norm(ultName)) : -1
    if (ultName && ultAt < 0) console.warn(`${id}：找不到大招「${ultName}」`)
    const conv = (list: Raw[]) =>
      list.map((a, i): Ability => ({ name: a.name, desc: a.description, icon: a.icon, ...(i === ultAt ? { ult: true as const } : {}) }))
    en[id] = conv(e)
    zh[id] = z.length === e.length ? conv(z) : z.map((a) => ({ name: a.name, desc: a.description, icon: a.icon }))
  } catch (err) {
    failed++
    console.warn(`${id}：${(err as Error).message}，沿用上次的資料`)
    if (oldZh?.heroes[id]) zh[id] = oldZh.heroes[id]
    if (oldEn?.heroes[id]) en[id] = oldEn.heroes[id]
  }
}

if (failed > meta.heroes.length / 10) {
  console.error(`失敗 ${failed} 位英雄，不寫入`)
  process.exit(1)
}
const updatedAt = new Date().toISOString()
const source = 'https://overwatch.blizzard.com/heroes/ (via OverFast API)'
for (const [file, heroes, old] of [['abilities.json', zh, oldZh], ['abilities.en.json', en, oldEn]] as const) {
  if (old && JSON.stringify(old.heroes) === JSON.stringify(heroes)) continue
  await writeFile(join(DATA, file), JSON.stringify({ updatedAt, source, heroes }) + '\n')
}
console.log(`英雄技能 ${Object.keys(zh).length}/${meta.heroes.length}（失敗 ${failed}）`)
