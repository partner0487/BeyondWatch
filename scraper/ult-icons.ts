/**
 * 開場大招環用的大招圖示：從官網英雄頁（overwatch.blizzard.com/en-us/heroes/{id}/）抓每位英雄大招的技能圖示。
 *
 * 輸出 web/public/ult/{英雄 ID}.png，以及 web/public/ult/index.json（有圖示的英雄 ID 清單，開場頁從裡面隨機挑）。
 * 官網頁面沒有標哪個是大招，所以大招名稱寫在 ultimates.ts；出新英雄時加一行再跑一次。
 * 某位英雄抓失敗就沿用上次的圖。
 * 用法：node scraper/ult-icons.ts
 */
import { access, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ULTIMATES } from './ultimates.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'web', 'public')
const OUT = join(ROOT, 'ult')
const UA = 'Mozilla/5.0 (compatible; BeyondWatch/1.0; +https://beyond-watch.vercel.app)'


const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const exists = (p: string) => access(p).then(() => true, () => false)

async function iconFor(id: string, ult: string): Promise<Buffer> {
  const res = await fetch(`https://overwatch.blizzard.com/en-us/heroes/${id}/`, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`hero page ${res.status}`)
  const html = await res.text()
  // <blz-tab-control ... label="技能名"><span ...>…</span><blz-image slot="icon" src="圖示">
  const tabs = [...html.matchAll(/<blz-tab-control[^>]*label="([^"]+)"[^>]*>\s*<span[^>]*>[^<]*<\/span>\s*<blz-image slot="icon" src="([^"]+)"/g)]
  const hit = tabs.find((m) => norm(m[1]) === norm(ult))
  if (!hit) throw new Error(`找不到「${ult}」，官網技能：${tabs.map((m) => m[1]).join('、')}`)
  const img = await fetch(hit[2], { headers: { 'User-Agent': UA } })
  if (!img.ok) throw new Error(`icon ${img.status}`)
  return Buffer.from(await img.arrayBuffer())
}

const meta = JSON.parse(await readFile(join(ROOT, 'data', 'meta.json'), 'utf8')) as { heroes: { id: string }[] }
const have: string[] = []
for (const { id } of meta.heroes) {
  const file = join(OUT, `${id}.png`)
  const ult = ULTIMATES[id]
  if (!ult) console.warn(`${id}：還沒有大招名稱，請加到 ultimates.ts`)
  else {
    try {
      await writeFile(file, await iconFor(id, ult))
    } catch (e) {
      console.warn(`${id}：${(e as Error).message}`)
    }
  }
  if (await exists(file)) have.push(id)
}
await writeFile(join(OUT, 'index.json'), JSON.stringify(have) + '\n')
console.log(`大招圖示 ${have.length}/${meta.heroes.length}`)
