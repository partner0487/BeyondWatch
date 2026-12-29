/**
 * 開場大招環用的大招圖示：從官網英雄頁（overwatch.blizzard.com/en-us/heroes/{id}/）抓每位英雄大招的技能圖示。
 *
 * 輸出 web/public/ult/{英雄 ID}.png，以及 web/public/ult/index.json（有圖示的英雄 ID 清單，開場頁從裡面隨機挑）。
 * 官網頁面沒有標哪個是大招，所以大招名稱寫在下面的 ULTIMATES；出新英雄時加一行再跑一次。
 * 某位英雄抓失敗就沿用上次的圖。
 * 用法：node scraper/ult-icons.ts
 */
import { access, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'web', 'public')
const OUT = join(ROOT, 'ult')
const UA = 'Mozilla/5.0 (compatible; BeyondWatch/1.0; +https://beyond-watch.vercel.app)'

/** 英雄 ID → 大招英文名稱（官網技能分頁上的名字） */
const ULTIMATES: Record<string, string> = {
  ana: 'Nano Boost', anran: 'Vermillion Ascent', ashe: 'B.O.B.', baptiste: 'Amplification Matrix',
  bastion: 'Configuration: Artillery', brigitte: 'Rally', cassidy: 'Deadeye', dmon: 'Limit Break',
  dva: 'Self-Destruct', doctrine: 'Deliverance', domina: 'Panopticon', doomfist: 'Meteor Strike',
  echo: 'Duplicate', emre: 'Override Protocol', freja: 'Bola Shot', genji: 'Dragonblade',
  hanzo: 'Dragonstrike', hazard: 'Downpour', hudson: 'Lights Out', illari: 'Captive Sun',
  'jetpack-cat': 'Catnapper', 'junker-queen': 'Rampage', junkrat: 'RIP-Tire', juno: 'Orbital Ray',
  kiriko: 'Kitsune Rush', lifeweaver: 'Tree of Life', lucio: 'Sound Barrier', mauga: 'Cage Fight',
  mei: 'Blizzard', mercy: 'Valkyrie', mizuki: 'Kekkai Sanctuary', moira: 'Coalescence',
  orisa: 'Terra Surge', pharah: 'Barrage', ramattra: 'Annihilation', reaper: 'Death Blossom',
  reinhardt: 'Earthshatter', roadhog: 'Whole Hog', shion: 'Satsuriku Spree', sierra: 'Trailblazer',
  sigma: 'Gravitic Flux', sojourn: 'Overclock', 'soldier-76': 'Tactical Visor', sombra: 'EMP',
  symmetra: 'Photon Barrier', torbjorn: 'Molten Core', tracer: 'Pulse Bomb', vendetta: 'Sundering Blade',
  venture: 'Tectonic Shock', widowmaker: 'Infra-Sight', winston: 'Primal Rage', 'wrecking-ball': 'Minefield',
  wuyang: 'Tidal Blast', zarya: 'Graviton Surge', zenyatta: 'Transcendence',
}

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
  if (!ult) console.warn(`${id}：還沒有大招名稱，請加到 ULTIMATES`)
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
