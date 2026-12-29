/**
 * 英雄技能（名稱、說明、圖示）：透過 OverFast API（讀官網英雄頁）抓中文、英文各一份。
 * 官網沒有預設按鍵和冷卻時間，另外從社群 Wiki 的英雄頁（英文）補上，依英文技能名稱對應；對不上就不填。
 *
 * 輸出 web/public/data/abilities.json（英文版 abilities.en.json，同樣結構）：
 *   heroes  { 英雄 ID: Ability[] }，順序照官網
 *   Ability { name, desc, icon, ult?, key?, cd?, form? }，icon 是官網 CDN 的圖（白色剪影，透明背景），從 Wiki 補的技能是 abilities/ 下的相對路徑；ult 依 ultimates.ts 和 Wiki 標出大招（安燃、D.Va、D.Mon 有兩個）
 *   key  預設按鍵：primary 主要攻擊、secondary 次要攻擊、ability1 Shift、ability2 E、ultimate Q、crouch Ctrl、melee 近戰、passive 被動（含跳躍類）
 *   form 兩種型態的英雄才有：mech 機甲、pilot 人形態、omnic 智械、nemesis 復仇；沒標是共用
 *   cd   冷卻秒數（有好幾種情況時取第一個）
 *
 * 某位英雄抓失敗就沿用上次的資料；超過一成失敗就不寫入；內容沒變也不改檔。由每日 GitHub Action 執行。
 * 用法：node scraper/abilities.ts
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ULTIMATES } from './ultimates.ts'

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), '..', 'web', 'public')
const DATA = join(PUBLIC, 'data')
const API = 'https://overfast-api.tekrop.fr'
const UA = 'BeyondWatch/1.0 (+https://beyond-watch.vercel.app)'
/** 每個請求之間等多久，別給 OverFast 太大負擔 */
const GAP_MS = 400

type Raw = { name: string; description: string; icon: string }
type Key = 'primary' | 'secondary' | 'ability1' | 'ability2' | 'ultimate' | 'crouch' | 'melee' | 'passive'
/** 有兩種型態的英雄：D.Va、D.Mon 的機甲／人形態，拉瑪塔的智械／復仇形態；沒標的是共用 */
type Form = 'mech' | 'pilot' | 'omnic' | 'nemesis'
type Ability = { name: string; desc: string; icon: string; ult?: true; key?: Key; cd?: number; form?: Form }
type Extra = { key?: Key; cd?: number; form?: Form; ult?: true }
type WikiAbility = Extra & { name: string; desc: string; image: string }
type Out = { updatedAt: string; source: string; heroes: Record<string, Ability[]> }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
/** 名稱對應時去掉括號，例如官網的「Void Barrier (Omnic Form)」、Wiki 的「Eject! (D.Mon)」 */
const base = (s: string) => norm(s.replace(/\(.*?\)/g, ''))

/** 跳躍類（二段跳、爬牆）算被動 */
const WIKI_KEY: Record<string, Key> = {
  'primary fire': 'primary', 'secondary fire': 'secondary', 'ability 1': 'ability1', 'ability 2': 'ability2',
  ultimate: 'ultimate', jump: 'passive', crouch: 'crouch', 'quick melee': 'melee',
}

/**
 * 官網技能清單漏掉、要從 Wiki 補的技能（中文名稱、說明自己翻）。
 * 拉瑪塔：官網沒有「復仇形態」（Shift 變身）和復仇形態的「格擋」（次要攻擊）。
 */
const ADD: Record<string, { wiki: string; zh: { name: string; desc: string } }[]> = {
  ramattra: [
    { wiki: 'Nemesis Form', zh: { name: '復仇形態', desc: '變身為復仇形態，改變攻擊方式並獲得額外護甲。' } },
    { wiki: 'Block', zh: { name: '格擋', desc: '大幅減少來自正面的傷害，但移動速度降低。' } },
  ],
}

/** Wiki 沒寫或寫錯的按鍵，手動指定（依英文技能名稱） */
const KEY_FIX: Record<string, Record<string, Key>> = {
  doctrine: { 'Shrouded Momentum': 'ability1', 'Invigorating Drones': 'ability2' },
}

const WIKI_API = 'https://overwatch.fandom.com/api.php'

async function wikiJson<T>(params: Record<string, string>): Promise<T> {
  const res = await fetch(`${WIKI_API}?${new URLSearchParams({ format: 'json', ...params })}`, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`wiki ${res.status}`)
  return (await res.json()) as T
}

/** 社群 Wiki 英雄頁的 {{Ability details}}：技能名稱 → 按鍵、冷卻、型態、說明、圖檔 */
async function wikiAbilities(heroName: string): Promise<Map<string, WikiAbility>> {
  const body = await wikiJson<{ parse?: { wikitext?: { '*': string } } }>({ action: 'parse', prop: 'wikitext', redirects: '1', page: heroName })
  const text = body.parse?.wikitext?.['*']
  if (!text) throw new Error('wiki 沒有內容')
  const out = new Map<string, WikiAbility>()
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
    const ult = type.startsWith('ultimate')
    let key: Key | undefined = WIKI_KEY[field('key').toLowerCase()]
    if (ult) key = 'ultimate'
    // 被動技能一律算被動（例如巴蒂斯特機動長靴寫了蹲下、禪亞塔猛踢寫了近戰）
    if (type.startsWith('passive')) key = 'passive'
    // 沒寫按鍵的武器：類型寫「Secondary Fire」是次要攻擊（例如血律的注能），其他算主要攻擊
    if (!key && type.startsWith('weapon')) key = /secondary fire/.test(type) ? 'secondary' : 'primary'
    const form: Form | undefined = /\bmech\b/.test(type) ? 'mech' : /\bpilot\b/.test(type) ? 'pilot'
      : /omnic form/.test(type) ? 'omnic' : /nemesis form/.test(type) ? 'nemesis' : undefined
    // 「{{#vardefineecho: nade cooldown|12}} seconds」這種先拿掉模板外殼
    const cdText = field('cooldown').replace(/\{\{#vardefineecho:[^|]*\|([^}]*)\}\}/g, '$1')
    const m = /(\d+(?:\.\d+)?)\s*(?:seconds?|secs?|s)\b/i.exec(cdText)
    out.set(base(name), {
      name, desc: field('official_description'), image: field('ability_image'),
      ...(key ? { key } : {}), ...(m ? { cd: Number(m[1]) } : {}), ...(form ? { form } : {}), ...(ult ? { ult: true as const } : {}),
    })
  }
  return out
}

/**
 * Wiki 圖檔下載到 web/public/abilities/（Wiki 的圖不讓外站直接引用），回傳網站上的相對路徑。
 * 下載失敗就沿用之前存好的檔案。
 */
async function wikiImage(file: string, saveAs: string): Promise<string | null> {
  const body = await wikiJson<{ query?: { pages?: Record<string, { imageinfo?: { url: string }[] }> } }>({
    action: 'query', prop: 'imageinfo', iiprop: 'url', titles: `File:${file}`,
  })
  const url = Object.values(body.query?.pages ?? {})[0]?.imageinfo?.[0]?.url
  if (!url) return null
  const res = await fetch(url, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`圖檔 ${res.status}`)
  const ext = (res.headers.get('content-type') ?? '').includes('webp') ? 'webp' : 'png'
  const rel = `abilities/${saveAs}.${ext}`
  await mkdir(join(PUBLIC, 'abilities'), { recursive: true })
  await writeFile(join(PUBLIC, rel), Buffer.from(await res.arrayBuffer()))
  return rel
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
    // 按鍵、冷卻、型態：Wiki 抓失敗就整位英雄沿用上次的這些欄位
    let wiki: Map<string, WikiAbility> | null = null
    try {
      wiki = await wikiAbilities(enHero.name)
    } catch (err) {
      console.warn(`${id}：Wiki ${(err as Error).message}，按鍵和冷卻沿用上次的`)
    }
    // 兩種語言的順序一樣，用英文名稱找大招和 Wiki 資料，再標到同一個位置
    const ultName = ULTIMATES[id]
    const ultAt = ultName ? e.findIndex((a) => norm(a.name) === norm(ultName)) : -1
    if (ultName && ultAt < 0) console.warn(`${id}：找不到大招「${ultName}」`)
    const pick = (x: Extra): Extra => ({
      ...(x.key ? { key: x.key } : {}), ...(x.cd ? { cd: x.cd } : {}), ...(x.form ? { form: x.form } : {}), ...(x.ult ? { ult: true as const } : {}),
    })
    const extras = e.map((a, i): Extra => {
      const old = oldEn?.heroes[id]?.find((o) => o.name === a.name)
      const w = wiki?.get(base(a.name))
      if (wiki && !w) console.warn(`${id}：Wiki 對不上「${a.name}」`)
      const x = pick(wiki ? (w ?? {}) : (old ?? {}))
      const fix = KEY_FIX[id]?.[a.name]
      if (fix) x.key = fix
      return i === ultAt ? { ...x, key: 'ultimate', ult: true } : x
    })
    const conv = (list: Raw[]) => list.map((a, i): Ability => ({ name: a.name, desc: a.description, icon: a.icon, ...extras[i] }))
    const enList = conv(e)
    const zhList: Ability[] = z.length === e.length ? conv(z) : z.map((a) => ({ name: a.name, desc: a.description, icon: a.icon }))
    // 官網漏掉的技能：英文用 Wiki 的官方說明，中文用 ADD 裡翻好的
    for (const add of ADD[id] ?? []) {
      const w = wiki?.get(base(add.wiki))
      const old = oldEn?.heroes[id]?.find((o) => o.name === add.wiki)
      const oldZhAdd = oldZh?.heroes[id]?.find((o) => o.name === add.zh.name)
      const icon = w?.image ? await wikiImage(w.image, `${id}-${base(add.wiki)}`).catch(() => null) : null
      if (!w && !old) {
        console.warn(`${id}：Wiki 找不到要補的「${add.wiki}」`)
        continue
      }
      const x = w ? pick(w) : pick(old!)
      const img = icon ?? old?.icon ?? oldZhAdd?.icon ?? ''
      enList.push({ name: w?.name ?? add.wiki, desc: w?.desc || old?.desc || '', icon: img, ...x })
      zhList.push({ name: add.zh.name, desc: add.zh.desc, icon: img, ...x })
    }
    // 機甲英雄沒標型態的被動（緊急逃生！）屬於機甲型態
    if ([...enList].some((a) => a.form === 'mech' || a.form === 'pilot'))
      for (const list of [enList, zhList]) for (const a of list) if (!a.form && a.key === 'passive') a.form = 'mech'
    en[id] = enList
    zh[id] = zhList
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
