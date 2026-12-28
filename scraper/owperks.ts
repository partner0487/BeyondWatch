/**
 * 抓 OWPerks（owperks.com）的威能（特殊能力）社群投票比例。
 * 已向作者詢問過，非商業用途可以使用。
 * 首頁就有全部英雄 × 4 個威能的百分比，每天只抓一頁；百分比是社群投票（「社群首選」），不是遊戲內的實際選用率。
 *
 * 輸出 web/public/data/perks.json（英文版 perks.en.json，同樣結構）：
 *   heroes  { 英雄 ID: { minor: Perk[], major: Perk[] } }，順序照 OWPerks（上面那個在前，網站上放左邊）
 *   Perk    { id, name, desc, pct }，名稱與說明是 OWPerks 的台灣中文；圖示在 https://owperks.com/perks-icons/{id}.webp
 *
 * 抓失敗或解析出來的英雄太少，就保留上次的檔案（不寫入），由每日 GitHub Action 執行。
 * 用法：node scraper/owperks.ts（OWPERKS_FILE=已存好的首頁 html 可離線測試）
 */
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', 'web', 'public', 'data')
/** 中文、英文各抓一次：[網址語言, Accept-Language, 輸出檔名] */
const LOCALES = [
  ['zh-TW', 'zh-TW', 'perks.json'],
  ['en', 'en-US', 'perks.en.json'],
] as const
const UA = 'Mozilla/5.0 (compatible; BeyondWatch/1.0; +https://beyond-watch.vercel.app)'

type Perk = { id: string; name: string; desc: string; pct: number }
type Dict = Record<string, { name: string; description: string }>

/** OWPerks 的英雄代號 → 官方 ID */
const heroId = (slug: string) => slug.replace(/_/g, '-')

/** Next.js 頁面資料：self.__next_f.push([1,"..."]) 串起來 */
function payload(html: string) {
  let out = ''
  for (const m of html.matchAll(/self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g)) out += JSON.parse(`"${m[1]}"`)
  return out
}

/** 從 start（一個 '{'）找到對應的 '}'，跳過字串內容 */
function objectAt(s: string, start: number) {
  let depth = 0
  let inStr = false
  for (let i = start; i < s.length; i++) {
    const c = s[i]
    if (inStr) {
      if (c === '\\') i++
      else if (c === '"') inStr = false
    } else if (c === '"') inStr = true
    else if (c === '{') depth++
    else if (c === '}' && --depth === 0) return s.slice(start, i + 1)
  }
  return null
}

/** 某隻英雄的威能名稱與說明：頁面資料裡的 "genji":{"name":"源氏","swift_cuts":{"name":…,"description":…},…} */
function heroDict(data: string, slug: string): Dict | null {
  const i = data.indexOf(`"${slug}":{"name":`)
  if (i < 0) return null
  const obj = objectAt(data, data.indexOf('{', i))
  if (!obj) return null
  const parsed = JSON.parse(obj) as Record<string, unknown>
  return Object.fromEntries(Object.entries(parsed).filter(([, v]) => typeof v === 'object' && v !== null)) as Dict
}

async function scrape(locale: string, accept: string, fileName: string) {
  const URL_HOME = `https://owperks.com/${locale}`
  const html = process.env.OWPERKS_FILE
    ? await readFile(process.env.OWPERKS_FILE, 'utf8')
    : await fetch(URL_HOME, { headers: { 'User-Agent': UA, 'Accept-Language': accept } }).then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.text()
      })
  const data = payload(html)
  // 每個威能：<span …>74%</span><button … data-hero-slug="genji" data-perk-slug="dragons_thirst" … data-perk-type="minor"
  const re = />(\d+)%<\/span><button[^>]*?data-hero-slug="([^"]+)"[^>]*?data-perk-slug="([^"]+)"[^>]*?data-perk-type="(minor|major)"/g
  const heroes: Record<string, { minor: Perk[]; major: Perk[] }> = {}
  const dicts = new Map<string, Dict | null>()
  for (const [, pct, slug, perk, type] of html.matchAll(re)) {
    if (!dicts.has(slug)) dicts.set(slug, heroDict(data, slug))
    const d = dicts.get(slug)?.[perk]
    const h = (heroes[heroId(slug)] ??= { minor: [], major: [] })
    if (h[type as 'minor' | 'major'].some((p) => p.id === perk)) continue
    h[type as 'minor' | 'major'].push({ id: perk, name: d?.name ?? perk, desc: d?.description ?? '', pct: Number(pct) })
  }
  const n = Object.keys(heroes).length
  const missingNames = Object.values(heroes).flatMap((h) => [...h.minor, ...h.major]).filter((p) => !p.desc).length
  if (n < 40) throw new Error(`只解析到 ${n} 隻英雄，可能是頁面改版，保留舊檔`)

  const out = { updatedAt: new Date().toISOString(), source: URL_HOME, heroes: Object.fromEntries(Object.entries(heroes).sort(([a], [b]) => a.localeCompare(b))) }
  const file = join(DATA, fileName)
  const old = await readFile(file, 'utf8').catch(() => '')
  // 只有內容變了才寫（updatedAt 不算），避免每天都多一個 commit
  if (old && JSON.stringify({ ...JSON.parse(old), updatedAt: '' }) === JSON.stringify({ ...out, updatedAt: '' })) {
    console.log(`${fileName} 威能沒有變動（${n} 隻英雄）`)
    return
  }
  await writeFile(file, JSON.stringify(out))
  console.log(`${fileName} 威能：${n} 隻英雄${missingNames ? `，${missingNames} 個沒有名稱說明` : ''}`)
}

async function main() {
  for (const [locale, accept, fileName] of LOCALES) {
    // 一種語言失敗不影響另一種
    await scrape(locale, accept, fileName).catch((e) => console.error(`OWPerks ${locale} 抓取失敗，保留舊檔：${(e as Error).message}`))
  }
}

main().catch((e) => {
  console.error(`OWPerks 抓取失敗，保留舊檔：${(e as Error).message}`)
  process.exit(0)
})
