/**
 * 打包桌面版：npm run build
 *
 * 找得到更新簽章私鑰（預設 ~/.tauri/beyondwatch.key，或環境變數 TAURI_SIGNING_PRIVATE_KEY）
 * 就簽章，另外產生自動更新用的 latest.json，並把安裝檔複製到網站的 web/public/download。
 * 找不到私鑰只打包安裝檔（不能發版，桌面版的自動更新會驗不過）。
 *
 * 發版時 Release 要上傳兩個檔案：
 *   web/public/download/BeyondWatch-setup.exe
 *   src-tauri/target/release/bundle/nsis/latest.json
 * 這版改了什麼寫在 release-notes.md（同時當作 latest.json 的 notes，桌面版更新提醒會顯示）。
 *
 * 額外參數會傳給 tauri build（例如測試用的 --config），這時不動網站也不產生 latest.json。
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

const REPO = 'partner0487/BeyondWatch'
const here = import.meta.dirname
const conf = JSON.parse(readFileSync(join(here, 'src-tauri/tauri.conf.json'), 'utf8'))
const version = conf.version
const keyPath = join(homedir(), '.tauri', 'beyondwatch.key')
const env = { ...process.env }
const signed = Boolean(env.TAURI_SIGNING_PRIVATE_KEY) || existsSync(keyPath)
if (!env.TAURI_SIGNING_PRIVATE_KEY && signed) {
  env.TAURI_SIGNING_PRIVATE_KEY = readFileSync(keyPath, 'utf8')
  env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ??= ''
}

const extra = process.argv.slice(2)
const args = ['tauri', 'build', ...extra]
if (!signed) {
  console.warn('找不到更新簽章私鑰：這次只打包安裝檔，不產生自動更新檔案。')
  const nosign = join(tmpdir(), 'beyondwatch-nosign.json')
  writeFileSync(nosign, JSON.stringify({ bundle: { createUpdaterArtifacts: false } }))
  args.push('--config', `"${nosign}"`)
}
const r = spawnSync('npx', args, { cwd: here, env, stdio: 'inherit', shell: true })
if (r.status !== 0) process.exit(r.status ?? 1)
if (!signed || extra.length) process.exit(0)

const nsis = join(here, 'src-tauri/target/release/bundle/nsis')
const setup = join(nsis, `${conf.productName}_${version}_x64-setup.exe`)
const signature = readFileSync(`${setup}.sig`, 'utf8').trim()
const notesFile = join(here, 'release-notes.md')
const notes = existsSync(notesFile) ? readFileSync(notesFile, 'utf8').trim() : ''
const latest = {
  version,
  notes,
  pub_date: new Date().toISOString(),
  platforms: {
    'windows-x86_64': {
      signature,
      url: `https://github.com/${REPO}/releases/download/v${version}/BeyondWatch-setup.exe`,
    },
  },
}
writeFileSync(join(nsis, 'latest.json'), JSON.stringify(latest, null, 2) + '\n')
copyFileSync(setup, join(here, '../web/public/download/BeyondWatch-setup.exe'))
console.log(`\n${version} 打包完成：安裝檔已複製到 web/public/download，latest.json 在 ${nsis}`)
console.log(
  `發版：gh release create v${version} ../web/public/download/BeyondWatch-setup.exe src-tauri/target/release/bundle/nsis/latest.json --target main --title "BeyondWatch ${version}" --notes-file release-notes.md`,
)
