/**
 * 匯入外部整理的克制、配合、地圖推薦資料
 * （作者已同意使用與參考，2026-12-21；網站註明出處）。
 *
 * - 原始檔是 TypeScript，只用 TypeScript 編譯器「解析」成語法樹後讀字面值，不執行下載來的程式碼
 * - 克制原因寫在每筆關係的行尾註解（「A克制B：原因」），取冒號後面
 * - 英雄 ID、地圖 ID 對應到官方數據頁的 ID；英雄名稱與技能名稱換成台灣官方譯名（skill-glossary.json、skill-aliases.json），
 *   其餘文字用 OpenCC 簡轉繁（台灣用語）
 *
 * 另外輸出英文版 relations.en.json（同樣結構）：配合、地圖原因用原資料的英文；克制原因原資料只有中文，英文版留空
 *
 * 輸出 web/public/data/relations.json：
 *   counters:  [克制者, 被克制者, 強度 1~3, 類型 skill|numeric|range|role, 原因]
 *   synergies: [搭檔, 被搭配的英雄, 強度 1~3, 原因 | null]
 *   maps:      { 官方地圖 ID: { tags, desc, heroes: [[英雄, 原因]] } }   heroes 順序同原資料
 *
 * 用法：cd scraper && npm install && node import-relations.ts
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as OpenCC from 'opencc-js'
import ts from 'typescript'
import { COMMIT, fetchSource, heroId, literal, parse, REPO } from './relations-source.ts'

const FILES = ['heroData.ts', 'synergyRelations.ts', 'synergyReasons.ts', 'mapData.ts']

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')
const OUT = join(ROOT, 'web', 'public', 'data', 'relations.json')
const OUT_EN = join(ROOT, 'web', 'public', 'data', 'relations.en.json')

/** 來源資料的英雄 ID → 官方 ID（其餘只是底線換連字號或完全相同） */
const MAP_ID: Record<string, string> = {
  lijiang: 'lijiang-tower',
  grim_volcano: 'grimsvotn',
  gibraltar: 'watchpoint-gibraltar',
}
const mapId = (id: string) => MAP_ID[id] ?? id.replace(/_/g, '-')

/** 原文常見的別稱（簡體）→ 英雄 ID。名稱本身會自動加入；單字或容易誤判的別稱不放 */
const ALIASES: Record<string, string> = {
  '士兵76': 'soldier76',
  '士兵：76': 'soldier76',
  '76': 'soldier76',
  '小美': 'mei',
  '法鸡': 'pharah',
  '麦爹': 'cassidy',
  '安娜奶奶': 'ana',
  '铁拳': 'doomfist',
  '毛妹': 'zarya',
  '布丽': 'brigitte',
  '巴蒂': 'baptiste',
  '卢西': 'lucio',
  '禅雅': 'zenyatta',
}

// ---------- 主程式 ----------
type CHero = { id: string; name: string; nickname?: string }
type CRel = { source: string; target: string; strength?: number; type?: string }
type CMap = {
  id: string
  name: string
  type: string
  dimensions: Record<string, string | boolean>
  recommendedHeroes: string[]
  heroReasons: Record<string, { zh?: string; en?: string }>
  description?: { zh?: string; en?: string }
}

async function main() {
  const src = Object.fromEntries(await Promise.all(FILES.map(async (f) => [f, await fetchSource(f)] as const)))
  const meta = JSON.parse(await readFile(join(ROOT, 'web', 'public', 'data', 'meta.json'), 'utf8')) as {
    heroes: { id: string; name: string }[]
    maps: { id: string }[]
  }
  const twName = new Map(meta.heroes.map((h) => [h.id, h.name]))
  const mapIds = new Set(meta.maps.map((m) => m.id))

  const heroData = parse('heroData.ts', src['heroData.ts'])
  const cHeroes = heroData.value('heroes') as CHero[]

  // 英雄 ID 對應檢查
  const missing = cHeroes.map((h) => h.id).filter((id) => !twName.has(heroId(id)))
  if (missing.length) throw new Error(`這些英雄對不到官方 ID：${missing.join(', ')}`)

  // ---- 簡體文字 → 台灣繁體，英雄名換成官方譯名 ----
  const s2tw = OpenCC.Converter({ from: 'cn', to: 'twp' })
  const names: [string, string][] = [] // [簡體名, 來源 id]
  for (const h of cHeroes) {
    // 單字名（小美在原資料叫「美」）不直接替換，否則「完美」會變「完小美」；改由下面的 meiRe 判斷
    if ([...h.name].length >= 2) names.push([h.name, h.id])
    if (h.nickname && h.nickname.length >= 2 && !/^[A-Za-z]+$/.test(h.nickname)) names.push([h.nickname, h.id])
  }
  for (const [alias, id] of Object.entries(ALIASES)) names.push([alias, id])

  // 技能名稱：自動配對（build-skill-glossary.ts）＋ 人工修正（skill-aliases.json）
  const glossary = JSON.parse(await readFile(join(HERE, 'skill-glossary.json'), 'utf8')) as { auto: Record<string, string> }
  const manual = JSON.parse(await readFile(join(HERE, 'skill-aliases.json'), 'utf8')) as {
    overrides: Record<string, string>
    drop: string[]
    aliases: Record<string, string>
    singleChar: Record<string, string>
  }
  const skills: Record<string, string> = { ...glossary.auto, ...manual.overrides, ...manual.aliases }
  for (const d of manual.drop) delete skills[d]

  // 英雄名與技能名一起替換，長的先換：「守护天使」不會被「天使」（慈悲）切開，「末日铁拳」不會被「铁拳」切開
  const replace = new Map<string, string>()
  for (const [n, id] of names) replace.set(n, twName.get(heroId(id))!)
  for (const [cn, tw] of Object.entries(skills)) if ([...cn].length >= 2) replace.set(cn, tw) // 單字技能名（源氏「闪」等）太容易誤換
  const keys = [...replace.keys()].sort((a, b) => b.length - a.length)
  const nameRe = new RegExp(keys.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g')
  const singleRe = new RegExp(`[${Object.keys(manual.singleChar).join('')}]`, 'g')
  // 「美」單字：只在後面接常見動作或標點時才當成小美
  const meiRe = /(?<![完优甜精赞欧审健柔])美(?=[的冰大技可能被：:，,、用在和与配])/g
  const localize = (zh: string | undefined) => {
    if (!zh) return null
    const ph: string[] = []
    const marked = zh
      .replace(nameRe, (m) => {
        ph.push(replace.get(m)!)
        return `\u0001${ph.length - 1}\u0002`
      })
      .replace(singleRe, (m) => {
        ph.push(manual.singleChar[m])
        return `\u0001${ph.length - 1}\u0002`
      })
      .replace(meiRe, () => {
        ph.push(twName.get('mei')!)
        return `\u0001${ph.length - 1}\u0002`
      })
    return s2tw(marked).replace(/\u0001(\d+)\u0002/g, (_, i) => ph[Number(i)])
  }

  // ---- 克制：原因在行尾註解「A克制B：原因」 ----
  const relNode = heroData.decl('counterRelations')
  if (!ts.isArrayLiteralExpression(relNode)) throw new Error('counterRelations 不是陣列')
  const counters = relNode.elements.map((el) => {
    const r = literal(el) as CRel
    const comment = heroData.trailingComment(el)
    const reason = comment.split(/[：:]/).slice(1).join('：').trim() || null
    return [heroId(r.source), heroId(r.target), r.strength ?? 2, r.type ?? 'skill', localize(reason ?? undefined)] as const
  })

  // ---- 配合 ----
  const synRels = parse('synergyRelations.ts', src['synergyRelations.ts']).value('synergyRelations') as CRel[]
  const synReasons = parse('synergyReasons.ts', src['synergyReasons.ts']).value('synergyReasons') as Record<
    string,
    { reasonZh?: string; reasonEn?: string }
  >
  const synPairs = synRels.filter((r) => r.source !== r.target)
  const synergies = synPairs.map(
    (r) => [heroId(r.source), heroId(r.target), r.strength ?? 2, localize(synReasons[`${r.source}-${r.target}`]?.reasonZh)] as const,
  )
  const synergiesEn = synPairs.map(
    (r) => [heroId(r.source), heroId(r.target), r.strength ?? 2, synReasons[`${r.source}-${r.target}`]?.reasonEn?.trim() || null] as const,
  )

  // ---- 地圖 ----
  const cMaps = parse('mapData.ts', src['mapData.ts']).value('maps') as CMap[]
  const maps: Record<string, unknown> = {}
  const mapsEn: Record<string, unknown> = {}
  for (const m of cMaps) {
    const id = mapId(m.id)
    if (!mapIds.has(id)) throw new Error(`地圖對不到官方 ID：${m.id} → ${id}`)
    maps[id] = {
      // 國服簡體地圖名（不轉台灣用語）：桌面版辨識國服畫面上的地圖名稱用
      nameCn: m.name,
      tags: m.dimensions,
      desc: localize(m.description?.zh),
      heroes: m.recommendedHeroes.map((h) => [heroId(h), localize(m.heroReasons[h]?.zh)]),
    }
    mapsEn[id] = {
      nameCn: m.name,
      tags: m.dimensions,
      desc: m.description?.en?.trim() || null,
      heroes: m.recommendedHeroes.map((h) => [heroId(h), m.heroReasons[h]?.en?.trim() || null]),
    }
  }

  const out = {
    source: {
      repo: `https://github.com/${REPO}`,
      commit: COMMIT,
      author: 'cyrus123456',
      note: '克制、配合與地圖推薦資料由 cyrus123456 整理，經作者同意使用；簡體中文已轉為台灣用語',
    },
    counters,
    synergies,
    maps,
  }
  await mkdir(dirname(OUT), { recursive: true })
  await writeFile(OUT, JSON.stringify(out))
  const outEn = {
    source: { ...out.source, note: 'Counter, synergy and map data compiled by cyrus123456, used with permission' },
    counters: counters.map(([a, b, s, type]) => [a, b, s, type, null]),
    synergies: synergiesEn,
    maps: mapsEn,
  }
  await writeFile(OUT_EN, JSON.stringify(outEn))
  const noReason = counters.filter((c) => !c[4]).length
  console.log(
    `完成：克制 ${counters.length} 筆（沒有原因 ${noReason}）、配合 ${synergies.length} 筆、地圖 ${Object.keys(maps).length} 張 → ${OUT}`,
  )
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
