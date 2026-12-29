/**
 * 建置後替每一頁產生自己的 HTML（dist/<路徑>/index.html），讓 Google 和分享預覽不用跑 JavaScript
 * 就看得到正確的標題、說明、canonical；英雄頁再放一段 <noscript> 的英雄簡介和技能。
 * 網站一載入 React 就照常接手（換頁標題仍由 components/PageMeta.tsx 更新），文字共用 src/lib/seo.ts。
 *
 * 用法：npm run build（vite build 之後自動執行）
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { heroPageZh, PAGES_ZH, SITE, type PageText } from '../src/lib/seo.ts'

type Hero = { id: string; name: string; nameEn: string; role: 'tank' | 'damage' | 'support' }
type Ability = { name: string; desc: string }

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..')
const DIST = join(WEB, 'dist')
const ROLE_ZH = { tank: '肉盾', damage: '攻擊', support: '輔助' }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const template = readFileSync(join(DIST, 'index.html'), 'utf8')
const meta = JSON.parse(readFileSync(join(WEB, 'public/data/meta.json'), 'utf8')) as { heroes: Hero[] }
const abilities = JSON.parse(readFileSync(join(WEB, 'public/data/abilities.json'), 'utf8')) as { heroes: Record<string, Ability[]> }

/** 把模板裡的標題、說明、網址換成這一頁的 */
function render(page: PageText, path: string, body = ''): string {
  const url = SITE + path
  const swaps: [RegExp, string][] = [
    [/<title>[^<]*<\/title>/, `<title>${esc(page.title)}</title>`],
    [/(<meta name="description" content=")[^"]*(")/, `$1${esc(page.description)}$2`],
    [/(<meta property="og:title" content=")[^"]*(")/, `$1${esc(page.title)}$2`],
    [/(<meta property="og:description" content=")[^"]*(")/, `$1${esc(page.description)}$2`],
    [/(<meta property="og:url" content=")[^"]*(")/, `$1${url}$2`],
    [/(<meta name="twitter:title" content=")[^"]*(")/, `$1${esc(page.title)}$2`],
    [/(<meta name="twitter:description" content=")[^"]*(")/, `$1${esc(page.description)}$2`],
    [/(<link rel="canonical" href=")[^"]*(")/, `$1${url}$2`],
  ]
  let html = template
  for (const [re, to] of swaps) {
    if (!re.test(html)) throw new Error(`index.html 找不到 ${re}`)
    html = html.replace(re, to)
  }
  if (body) html = html.replace('<div id="root"></div>', `<div id="root"><noscript>${body}</noscript></div>`)
  return html
}

function write(path: string, html: string) {
  const file = join(DIST, path, 'index.html')
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, html)
}

// 各分頁
let n = 0
for (const [path, page] of Object.entries(PAGES_ZH)) {
  if (path === '/') continue
  write(path, render(page, path))
  n++
}

// 英雄頁：標題、說明，加上簡介和技能（沒開 JavaScript 的爬蟲也讀得到）
for (const h of meta.heroes) {
  const page = heroPageZh(h.name)
  const list = abilities.heroes[h.id] ?? []
  const body =
    `<h1>${esc(h.name)}（${esc(h.nameEn)}）</h1>` +
    `<p>${esc(ROLE_ZH[h.role])}英雄。${esc(page.description)}</p>` +
    (list.length ? `<h2>技能</h2><ul>${list.map((a) => `<li><b>${esc(a.name)}</b>：${esc(a.desc.replace(/\s+/g, ' ').trim())}</li>`).join('')}</ul>` : '') +
    `<p><a href="/heroes">英雄數據</a> ‧ <a href="/draft">陣容推薦</a></p>`
  write(`/heroes/${h.id}`, render(page, `/heroes/${h.id}`, body))
  n++
}
console.log(`prerender：產生 ${n} 頁`)
