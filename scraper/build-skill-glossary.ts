/**
 * 產生技能名稱對照表（大陸譯名 → 台灣官方譯名），給 import-relations.ts 轉換克制／配合原因用。
 *
 * - 大陸譯名：來源資料的 heroSkills.ts（從 ow.blizzard.cn 各英雄頁抓的）
 * - 台灣譯名：overwatch.blizzard.com/zh-tw/heroes/<英雄>/ 的技能清單
 * - 同一隻英雄內配對：簡轉繁後的字面相似度為主、技能順序為輔；相似度太低的不自動配對，列出來人工處理
 *
 * 輸出 scraper/skill-glossary.json：{ auto: { 大陸名: 台灣名 }, unmatched: {...} }
 * 人工補充的別稱（例如「铃」）寫在 skill-aliases.json，不會被這支程式覆蓋。
 *
 * 用法：cd scraper && node build-skill-glossary.ts
 */
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as OpenCC from 'opencc-js'
import { fetchSource, heroId, parse } from './relations-source.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const META = join(HERE, '..', 'web', 'public', 'data', 'meta.json')
const OUT = join(HERE, 'skill-glossary.json')
const UA = 'Mozilla/5.0 (compatible; ow-stats-scraper/1.0)'

async function twSkills(id: string): Promise<string[]> {
  const res = await fetch(`https://overwatch.blizzard.com/zh-tw/heroes/${id}/`, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`${id}: HTTP ${res.status}`)
  const html = await res.text()
  return [...html.matchAll(/<blz-tab-control id="[^"]+"[^>]*label="([^"]*)"/g)].map((m) => m[1].trim())
}

/** 字元重疊（Dice 係數），忽略括號說明 */
function similarity(a: string, b: string) {
  const clean = (s: string) => [...s.replace(/（.*?）|\(.*?\)|[！!\s]/g, '')]
  const x = clean(a)
  const y = clean(b)
  if (!x.length || !y.length) return 0
  const pool = [...y]
  let hit = 0
  for (const ch of x) {
    const i = pool.indexOf(ch)
    if (i >= 0) {
      hit++
      pool.splice(i, 1)
    }
  }
  return (2 * hit) / (x.length + y.length)
}

async function main() {
  const meta = JSON.parse(await readFile(META, 'utf8')) as { heroes: { id: string; name: string }[] }
  const twName = new Map(meta.heroes.map((h) => [h.id, h.name]))
  const cn = parse('heroSkills.ts', await fetchSource('heroSkills.ts')).value('heroSkills') as Record<
    string,
    { skills: { name: string }[] }
  >
  const s2t = OpenCC.Converter({ from: 'cn', to: 'tw' })

  const auto: Record<string, string> = {}
  const unmatched: Record<string, { cn: string[]; tw: string[] }> = {}
  const conflicts: string[] = []
  const report: string[] = []

  for (const [cid, data] of Object.entries(cn)) {
    const id = heroId(cid)
    if (!twName.has(id)) throw new Error(`對不到官方英雄：${cid}`)
    const cnList = data.skills.map((s) => s.name.trim())
    const twList = await twSkills(id)
    // 所有配對的分數：相似度 + 同順序加一點
    const pairs: { i: number; j: number; score: number; sim: number }[] = []
    cnList.forEach((c, i) =>
      twList.forEach((t, j) => {
        const sim = similarity(s2t(c), t)
        pairs.push({ i, j, sim, score: sim + (i === j ? 0.15 : 0) })
      }),
    )
    pairs.sort((a, b) => b.score - a.score)
    const usedI = new Set<number>()
    const usedJ = new Set<number>()
    for (const p of pairs) {
      if (usedI.has(p.i) || usedJ.has(p.j)) continue
      // 相似度太低：只有在順序相同、而且兩邊技能數一樣時才相信順序
      if (p.sim < 0.2 && !(p.i === p.j && cnList.length === twList.length)) continue
      usedI.add(p.i)
      usedJ.add(p.j)
      const c = cnList[p.i]
      const t = twList[p.j]
      if (auto[c] && auto[c] !== t) conflicts.push(`${c}：${auto[c]} / ${t}（${twName.get(id)}）`)
      auto[c] = t
      report.push(`${twName.get(id)}\t${c} → ${t}\t${p.sim.toFixed(2)}${p.i === p.j ? '' : '（順序不同）'}`)
    }
    const leftCn = cnList.filter((_, i) => !usedI.has(i))
    const leftTw = twList.filter((_, j) => !usedJ.has(j))
    if (leftCn.length) unmatched[id] = { cn: leftCn, tw: leftTw }
  }

  await writeFile(OUT, JSON.stringify({ note: '自動產生，請勿手改；人工別稱寫在 skill-aliases.json', auto, unmatched }, null, 1))
  console.log(report.join('\n'))
  console.log(`\n自動配對 ${Object.keys(auto).length} 個；沒配到的英雄 ${Object.keys(unmatched).length} 隻；衝突 ${conflicts.length}`)
  for (const [id, u] of Object.entries(unmatched)) console.log(`  ${twName.get(id)}：大陸 ${u.cn.join('、')}｜台灣剩 ${u.tw.join('、')}`)
  for (const c of conflicts) console.log(`  衝突 ${c}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
