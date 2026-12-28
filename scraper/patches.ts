/**
 * 抓暴雪官方更新說明（overwatch.blizzard.com/zh-tw/news/patch-notes），只留英雄改動。
 * 熱修正、附錄也是同一頁的一則，照樣抓得到。繁中還沒翻譯的那則頁面上是英文，標成 lang: 'en'，翻好後下次執行自動換成中文。
 *
 * 英文版（en-us 頁面）另存 patches.en.json，同樣結構。
 * 輸出 web/public/data/patches.json：這個版本（最近一次賽季更新）和之後的熱修正、附錄裡有英雄改動的（新的在前）。
 * 抓失敗就不動舊檔。
 *
 * 用法：node scraper/patches.ts   （Node 22.18+，直接跑 TypeScript；不需要安裝套件）
 */
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'web', 'public', 'data')
/** 中文、英文各抓一次：[網址語言, Accept-Language, 輸出檔名] */
const LOCALES = [
  ['zh-tw', 'zh-TW', 'patches.json'],
  ['en-us', 'en-US', 'patches.en.json'],
] as const
const UA = 'Mozilla/5.0 (compatible; ow-stats-scraper/1.0)'
/** 往回找賽季更新最多找幾個月 */
const MAX_MONTHS = 5
/** 賽季更新：第一段標題是「第 6 賽季：…」「Season 6: …」 */
const SEASON = /第\s*\d+\s*賽季|^Season\s+\d+/i

type Item = { t: string; sub?: string[] }
type HeroChange = {
  /** 對應 meta.json 的英雄 id；對不上（例如新英雄還沒進數據）是 null */
  hero: string | null
  name: string
  icon: string
  /** 5v5／6v6 的改動；不分模式（例如英雄錯誤修正）是 null */
  mode: '5v5' | '6v6' | null
  /** 官方的分類標題：肉盾、攻擊、輔助、重大英雄錯誤修正… */
  group: string
  general: Item[]
  abilities: { name: string; icon: string; items: Item[] }[]
  dev: string | null
}
type Patch = {
  id: string
  date: string
  title: string
  /** 賽季更新的賽季標題（例如「第 6 賽季：暗影迷蹤」）；熱修正、附錄是 null */
  season: string | null
  lang: 'zh' | 'en'
  url: string
  heroes: HeroChange[]
}

// ---- 很小的 HTML 解析：只要標籤、class、屬性、文字 ----
type Node = { tag: string; attrs: Record<string, string>; children: (Node | string)[] }
const VOID = new Set(['img', 'br', 'hr', 'input', 'meta', 'link', 'source', 'wbr', 'area', 'col', 'embed', 'track'])

const decode = (s: string) =>
  s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')

function parse(html: string): Node {
  const root: Node = { tag: '#root', attrs: {}, children: [] }
  const stack = [root]
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)/g
  for (const m of html.matchAll(re)) {
    const top = stack[stack.length - 1]
    if (m[4] != null) {
      top.children.push(decode(m[4]))
      continue
    }
    if (!m[2]) continue
    const tag = m[2].toLowerCase()
    if (m[1]) {
      // 收尾標籤：往上找到對應的那層
      const i = stack.map((n) => n.tag).lastIndexOf(tag)
      if (i > 0) stack.length = i
      continue
    }
    if (tag === 'script' || tag === 'style') continue
    const attrs: Record<string, string> = {}
    for (const a of m[3].matchAll(/([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
      attrs[a[1].toLowerCase()] = decode(a[2] ?? a[3] ?? a[4] ?? '')
    }
    const node: Node = { tag, attrs, children: [] }
    top.children.push(node)
    if (!VOID.has(tag) && !m[3].trim().endsWith('/')) stack.push(node)
  }
  return root
}

const hasClass = (n: Node, c: string) => (n.attrs.class ?? '').split(/\s+/).includes(c)
const kids = (n: Node) => n.children.filter((c): c is Node => typeof c !== 'string')
function all(n: Node, c: string, out: Node[] = []): Node[] {
  for (const k of kids(n)) {
    if (hasClass(k, c)) out.push(k)
    all(k, c, out)
  }
  return out
}
const one = (n: Node, c: string) => all(n, c)[0]
function text(n: Node | string | undefined, skip?: (k: Node) => boolean): string {
  if (n == null) return ''
  if (typeof n === 'string') return n
  if (skip?.(n)) return ''
  const sep = ['p', 'li', 'br', 'div'].includes(n.tag) ? '\n' : ''
  return n.children.map((c) => text(c, skip)).join('') + sep
}
const clean = (s: string) =>
  s
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')

/** 清單：每個 li 自己的文字，加上它底下巢狀清單的項目 */
function items(list: Node | undefined): Item[] {
  if (!list) return []
  // 只拿最外層的 li（巢狀的放進 sub）
  const top = (n: Node): Node[] => kids(n).flatMap((k) => (k.tag === 'li' ? [k] : top(k)))
  return top(list).map((li) => {
    const own = clean(text(li, (k) => k.tag === 'ul' || k.tag === 'ol'))
    const sub = kids(li)
      .filter((k) => k.tag === 'ul' || k.tag === 'ol')
      .flatMap((u) => top(u).map((x) => clean(text(x))))
      .filter(Boolean)
    return sub.length ? { t: own, sub } : { t: own }
  })
}

const ROLE_TITLES = new Set(['肉盾', '攻擊', '輔助', '肉盾型', '攻擊型', '輔助型', '坦克', '輸出', '支援', 'Tank', 'Damage', 'Support', 'Tanks', 'Supports'])
const norm = (s: string) => s.toLowerCase().replace(/[\s.:'’\-]/g, '')

function parsePatches(html: string, heroId: (name: string) => string | null, pageUrl: string): Patch[] {
  const root = parse(html)
  return all(root, 'PatchNotes-patch').map((p) => {
    const anchor = all(p, 'anchor')[0]?.attrs.id ?? ''
    const id = anchor.replace(/^patch-/, '')
    const title = clean(text(one(p, 'PatchNotes-patchTitle')))
    const first = clean(text(one(p, 'PatchNotes-sectionTitle')))
    let mode: HeroChange['mode'] | 'stadium' = null
    const heroes: HeroChange[] = []
    for (const sec of all(p, 'PatchNotes-section')) {
      const st = clean(text(one(sec, 'PatchNotes-sectionTitle')))
      if (/5v5/i.test(st)) mode = '5v5'
      else if (/6v6/i.test(st)) mode = '6v6'
      // 鬥技場（Stadium）的改動不收：本站沒有鬥技場的數據，它底下的肉盾、攻擊、輔助也跟著略過
      else if (/鬥技場|Stadium/i.test(st)) mode = 'stadium'
      else if (!ROLE_TITLES.has(st) && mode === 'stadium') mode = null
      if (mode === 'stadium') continue
      const isRole = ROLE_TITLES.has(st)
      for (const h of all(sec, 'PatchNotesHeroUpdate')) {
        const name = clean(text(one(h, 'PatchNotesHeroUpdate-name')))
        const devs = all(h, 'PatchNotes-dev').map((d) => clean(text(d))).filter(Boolean)
        heroes.push({
          hero: heroId(name),
          name,
          icon: one(h, 'PatchNotesHeroUpdate-icon')?.attrs.src ?? '',
          mode: isRole ? (mode ?? '5v5') : null,
          group: st,
          general: items(one(h, 'PatchNotesHeroUpdate-generalUpdates')),
          abilities: all(h, 'PatchNotesAbilityUpdate').map((a) => ({
            name: clean(text(one(a, 'PatchNotesAbilityUpdate-name'))),
            icon: one(a, 'PatchNotesAbilityUpdate-icon')?.attrs.src ?? '',
            items: items(one(a, 'PatchNotesAbilityUpdate-detailList')),
          })),
          dev: devs.length ? devs.join('\n') : null,
        })
      }
    }
    return {
      id,
      date: id.slice(0, 10),
      title,
      season: SEASON.test(first) ? first : null,
      lang: /[\u4e00-\u9fff]/.test(title) ? 'zh' : 'en',
      url: `${pageUrl}#${anchor}`,
      heroes,
    }
  })
}

async function get(url: string, accept: string, tries = 3): Promise<string> {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': accept } })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const html = await res.text()
      if (!html.includes('PatchNotes-patch')) throw new Error('頁面沒有更新說明')
      return html
    } catch (e) {
      if (i >= tries) throw new Error(`${url}: ${(e as Error).message}`)
      await new Promise((r) => setTimeout(r, 1500 * i))
    }
  }
}

async function run(locale: string, accept: string, fileName: string) {
  const BASE = `https://overwatch.blizzard.com/${locale}/news/patch-notes`
  const meta = JSON.parse(await readFile(join(OUT, 'meta.json'), 'utf8')) as { heroes: { id: string; name: string; nameEn: string }[] }
  const byName = new Map<string, string>()
  for (const h of meta.heroes) {
    byName.set(norm(h.name), h.id)
    byName.set(norm(h.nameEn), h.id)
  }
  const heroId = (name: string) => byName.get(norm(name)) ?? null

  // 從這個月往回抓，找到最近一次賽季更新就停：這個版本＝那次賽季更新和之後的熱修正、附錄
  const now = new Date()
  const seen = new Map<string, Patch>()
  let season: Patch | undefined
  for (let k = 0; k < MAX_MONTHS && !season; k++) {
    const m = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - k, 1))
    const url = k === 0 ? `${BASE}/` : `${BASE}/live/${m.getUTCFullYear()}/${m.getUTCMonth() + 1}`
    // 抓不到就整個放棄（不要寫出缺資料的檔案）
    const html = await get(url, accept)
    for (const p of parsePatches(html, heroId, url)) if (p.id && !seen.has(p.id)) seen.set(p.id, p)
    season = [...seen.values()].filter((p) => p.season).sort((a, b) => b.id.localeCompare(a.id))[0]
  }
  if (!season) throw new Error(`最近 ${MAX_MONTHS} 個月找不到賽季更新，可能是頁面改版`)
  const patches = [...seen.values()].filter((p) => p.heroes.length && p.id >= season.id).sort((a, b) => b.id.localeCompare(a.id))

  const file = join(OUT, fileName)
  const body = { source: `${BASE}/`, patches }
  const old = await readFile(file, 'utf8').catch(() => '')
  const oldBody = old ? JSON.stringify({ ...JSON.parse(old), updatedAt: undefined }) : ''
  if (oldBody === JSON.stringify({ ...body, updatedAt: undefined })) {
    console.log(`${fileName} 更新說明沒有變動`)
    return
  }
  await writeFile(file, JSON.stringify({ updatedAt: now.toISOString(), ...body }) + '\n')
  const unmatched = [...new Set(patches.flatMap((p) => p.heroes.filter((h) => !h.hero).map((h) => h.name)))]
  console.log(
    `${fileName} 更新說明：${patches.length} 則、${patches.reduce((n, p) => n + p.heroes.length, 0)} 項英雄改動` +
      (unmatched.length ? `；對不上英雄：${unmatched.join('、')}` : ''),
  )
}

async function main() {
  let failed = false
  for (const [locale, accept, fileName] of LOCALES) {
    // 一種語言失敗不影響另一種（舊檔保留），但最後回報失敗
    await run(locale, accept, fileName).catch((e) => {
      console.error(e)
      failed = true
    })
  }
  if (failed) process.exit(1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
