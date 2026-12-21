/**
 * 匯入 cyrus123456/Overwatch-2-Hero-Counters 整理的克制、配合、地圖推薦資料
 * （作者已同意使用與參考，2026-12-21；網站與 README 註明出處）。
 *
 * - 原始檔是 TypeScript，只用 TypeScript 編譯器「解析」成語法樹後讀字面值，不執行下載來的程式碼
 * - 克制原因寫在每筆關係的行尾註解（「A克制B：原因」），取冒號後面
 * - 英雄 ID、地圖 ID 對應到官方數據頁的 ID；英雄名稱換成台灣官方譯名，其餘文字用 OpenCC 簡轉繁（台灣用語）
 *
 * 輸出 web/public/data/relations.json：
 *   counters:  [克制者, 被克制者, 強度 1~3, 類型 skill|numeric|range|role, 原因]
 *   synergies: [搭檔, 被搭配的英雄, 強度 1~3, 原因 | null]
 *   maps:      { 官方地圖 ID: { tags, desc, heroes: [[英雄, 原因]] } }   heroes 順序同原資料
 *
 * 用法：cd scraper && npm install && node import-cyrus.ts
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as OpenCC from 'opencc-js'
import ts from 'typescript'

const REPO = 'cyrus123456/Overwatch-2-Hero-Counters'
const COMMIT = '51ff671994326e7983eda86d5f8f5027906bfcab' // 固定版本，更新時改這裡
const FILES = ['heroData.ts', 'synergyRelations.ts', 'synergyReasons.ts', 'mapData.ts']

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'web', 'public', 'data', 'relations.json')

/** cyrus 的英雄 ID → 官方 ID（其餘只是底線換連字號或完全相同） */
const HERO_ID: Record<string, string> = { emrey: 'emre', feitianmao: 'jetpack-cat', soldier76: 'soldier-76' }
const heroId = (id: string) => HERO_ID[id] ?? id.replace(/_/g, '-')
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

// ---------- 取檔 ----------
async function fetchSource(file: string) {
  const url = `https://raw.githubusercontent.com/${REPO}/${COMMIT}/src/data/${encodeURIComponent(file)}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  return res.text()
}

// ---------- 只讀字面值的 TS 解析 ----------
const UNRESOLVED = Symbol('unresolved')
function literal(node: ts.Node): unknown {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text
  if (ts.isNumericLiteral(node)) return Number(node.text)
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return literal(node.expression)
  if (ts.isArrayLiteralExpression(node)) return node.elements.map(literal).filter((v) => v !== UNRESOLVED)
  if (ts.isObjectLiteralExpression(node)) {
    const o: Record<string, unknown> = {}
    for (const p of node.properties) {
      if (!ts.isPropertyAssignment(p)) continue
      const key = ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) ? p.name.text : null
      if (key == null) continue
      const v = literal(p.initializer)
      if (v !== UNRESOLVED) o[key] = v
    }
    return o
  }
  return UNRESOLVED
}

function parse(file: string, text: string) {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const lines = text.split(/\r?\n/)
  /** export const NAME = …：回傳初始值的語法節點 */
  const decl = (name: string) => {
    for (const st of sf.statements) {
      if (!ts.isVariableStatement(st)) continue
      for (const d of st.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && d.name.text === name && d.initializer) return d.initializer
      }
    }
    throw new Error(`${file} 找不到 ${name}`)
  }
  /** 節點結尾那一行的行尾註解 */
  const trailingComment = (node: ts.Node) => {
    const line = lines[sf.getLineAndCharacterOfPosition(node.end).line] ?? ''
    return line.match(/\/\/\s*(.*)$/)?.[1].trim() ?? ''
  }
  return { decl, trailingComment, value: (name: string) => literal(decl(name)) }
}

// ---------- 主程式 ----------
type CHero = { id: string; name: string; nickname?: string }
type CRel = { source: string; target: string; strength?: number; type?: string }
type CMap = {
  id: string
  type: string
  dimensions: Record<string, string | boolean>
  recommendedHeroes: string[]
  heroReasons: Record<string, { zh?: string }>
  description?: { zh?: string }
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
  const names: [string, string][] = [] // [簡體名, cyrus id]
  for (const h of cHeroes) {
    // 單字名（小美在原資料叫「美」）不直接替換，否則「完美」會變「完小美」；改由下面的 meiRe 判斷
    if ([...h.name].length >= 2) names.push([h.name, h.id])
    if (h.nickname && h.nickname.length >= 2 && !/^[A-Za-z]+$/.test(h.nickname)) names.push([h.nickname, h.id])
  }
  for (const [alias, id] of Object.entries(ALIASES)) names.push([alias, id])
  names.sort((a, b) => b[0].length - a[0].length) // 長的先換，避免「末日铁拳」被「铁拳」切開
  const nameRe = new RegExp(names.map(([n]) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g')
  const nameOf = new Map(names)
  // 「美」單字：只在後面接常見動作或標點時才當成小美
  const meiRe = /(?<![完优甜精赞欧审健柔])美(?=[的冰大技可能被：:，,、用在和与配])/g
  const localize = (zh: string | undefined) => {
    if (!zh) return null
    const ph: string[] = []
    const marked = zh
      .replace(nameRe, (m) => {
        ph.push(twName.get(heroId(nameOf.get(m)!))!)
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
  const synReasons = parse('synergyReasons.ts', src['synergyReasons.ts']).value('synergyReasons') as Record<string, { reasonZh?: string }>
  const synergies = synRels
    .filter((r) => r.source !== r.target)
    .map((r) => [heroId(r.source), heroId(r.target), r.strength ?? 2, localize(synReasons[`${r.source}-${r.target}`]?.reasonZh)] as const)

  // ---- 地圖 ----
  const cMaps = parse('mapData.ts', src['mapData.ts']).value('maps') as CMap[]
  const maps: Record<string, unknown> = {}
  for (const m of cMaps) {
    const id = mapId(m.id)
    if (!mapIds.has(id)) throw new Error(`地圖對不到官方 ID：${m.id} → ${id}`)
    maps[id] = {
      tags: m.dimensions,
      desc: localize(m.description?.zh),
      heroes: m.recommendedHeroes.map((h) => [heroId(h), localize(m.heroReasons[h]?.zh)]),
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
  const noReason = counters.filter((c) => !c[4]).length
  console.log(
    `完成：克制 ${counters.length} 筆（沒有原因 ${noReason}）、配合 ${synergies.length} 筆、地圖 ${Object.keys(maps).length} 張 → ${OUT}`,
  )
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
