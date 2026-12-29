/**
 * 英雄技能（名稱、說明、圖示）：透過 OverFast API（讀官網英雄頁）抓中文、英文各一份。
 * 官網沒有預設按鍵和冷卻時間，另外從社群 Wiki 的英雄頁（英文）補上，依英文技能名稱對應；對不上就不填。
 *
 * 輸出 web/public/data/abilities.json（英文版 abilities.en.json，同樣結構）：
 *   heroes  { 英雄 ID: Ability[] }，順序照官網
 *   Ability { name, desc, icon, ult?, key?, cd? }，icon 是官網 CDN 的圖（白色剪影，透明背景）；ult 依 ultimates.ts 標出大招
 *   key  預設按鍵：primary 左鍵、secondary 右鍵、ability1 Shift、ability2 E、ultimate Q、jump 空白鍵、crouch Ctrl、melee 近戰、passive 被動
 *   cd   冷卻秒數（有好幾種情況時取第一個）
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
type Key = 'primary' | 'secondary' | 'ability1' | 'ability2' | 'ultimate' | 'jump' | 'crouch' | 'melee' | 'passive'
type Ability = { name: string; desc: string; icon: string; ult?: true; key?: Key; cd?: number }
type Extra = { key?: Key; cd?: number }
type Out = { updatedAt: string; source: string; heroes: Record<string, Ability[]> }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
/** 名稱對應時去掉括號，例如官網的「Void Barrier (Omnic Form)」、Wiki 的「Eject! (D.Mon)」 */
const base = (s: string) => norm(s.replace(/\(.*?\)/g, ''))

const WIKI_KEY: Record<string, Key> = {
  'primary fire': 'primary', 'secondary fire': 'secondary', 'ability 1': 'ability1', 'ability 2': 'ability2',
  ultimate: 'ultimate', jump: 'jump', crouch: 'crouch', 'quick melee': 'melee',
}

/** 社群 Wiki 英雄頁的 {{Ability details}}：技能名稱 → 按鍵、冷卻 */
async function wikiExtras(heroName: string): Promise<Map<string, Extra>> {
  const url = `https://overwatch.fandom.com/api.php?action=parse&prop=wikitext&format=json&redirects=1&page=${encodeURIComponent(heroName)}`
  const res = await fetch(url, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`wiki ${res.status}`)
  const text = ((await res.json()) as { parse?: { wikitext?: { '*': string } } }).parse?.wikitext?.['*']
  if (!text) throw new Error('wiki 沒有內容')
  const out = new Map<string, Extra>()
  for (const block of text.split(/\{\{Ability[ _]details/).slice(1)) {
    const b = block.slice(0, 6000)
    // 值寫在同一行；空的欄位後面直接接下一個「| 欄位 =」，不能當成值
    const field = (k: string) => {
      const v = new RegExp(`\\|\\s*${k}\\s*=[ \\t]*([^\\n]*)`).exec(b)?.[1].trim() ?? ''
      return v.startsWith('|') ? '' : v
    }
    const name = field('(?:ability_name|name)').split('|')[0].trim()
    if (!name || out.has(base(name))) continue
    const type = field('ability_type').toLowerCase()
    let key: Key | undefined = WIKI_KEY[field('key').toLowerCase()]
    if (!key && type.startsWith('passive')) key = 'passive'
    if (!key && type.startsWith('weapon')) key = 'primary'
    // 「{{#vardefineecho: nade cooldown|12}} seconds」這種先拿掉模板外殼
    const cdText = field('cooldown').replace(/\{\{#vardefineecho:[^|]*\|([^}]*)\}\}/g, '$1')
    const m = /(\d+(?:\.\d+)?)\s*(?:seconds?|secs?|s)\b/i.exec(cdText)
    out.set(base(name), { key, ...(m ? { cd: Number(m[1]) } : {}) })
  }
  return out
}

async function hero(id: string, locale: string): Promise<{ name: string; abilities: Raw[] }> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${API}/heroes/${id}?locale=${locale}`, { headers: { 'User-Agent': UA } })
    if (res.ok) {
      const body = (await res.json()) as { name?: string; abilities?: Raw[] }
      if (!body.abilities?.length) throw new Error('沒有技能資料')
      return { name: body.name ?? id, abilities: body.abilities }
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
    const enHero = await hero(id, 'en-us')
    const e = enHero.abilities
    await sleep(GAP_MS)
    const z = (await hero(id, 'zh-tw')).abilities
    await sleep(GAP_MS)
    // 按鍵、冷卻：Wiki 抓失敗就沿用上次的
    let wiki: Map<string, Extra> | null = null
    try {
      wiki = await wikiExtras(enHero.name)
    } catch (err) {
      console.warn(`${id}：Wiki ${(err as Error).message}，按鍵和冷卻沿用上次的`)
    }
    // 兩種語言的順序一樣，用英文名稱找大招和 Wiki 資料，再標到同一個位置
    const ultName = ULTIMATES[id]
    const ultAt = ultName ? e.findIndex((a) => norm(a.name) === norm(ultName)) : -1
    if (ultName && ultAt < 0) console.warn(`${id}：找不到大招「${ultName}」`)
    const extras = e.map((a, i): Extra => {
      const old = oldEn?.heroes[id]?.find((o) => o.name === a.name)
      const x = wiki ? (wiki.get(base(a.name)) ?? {}) : { key: old?.key, cd: old?.cd }
      if (wiki && !wiki.has(base(a.name))) console.warn(`${id}：Wiki 對不上「${a.name}」`)
      return i === ultAt ? { key: 'ultimate' } : { ...(x.key ? { key: x.key } : {}), ...(x.cd ? { cd: x.cd } : {}) }
    })
    const conv = (list: Raw[]) =>
      list.map((a, i): Ability => ({ name: a.name, desc: a.description, icon: a.icon, ...(i === ultAt ? { ult: true as const } : {}), ...extras[i] }))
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
