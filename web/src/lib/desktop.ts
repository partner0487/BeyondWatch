import { t } from './i18n.ts'
/**
 * 桌面版（Tauri）專用功能。網站版不會載入 Tauri 的程式（都用動態 import）。
 */
export const isDesktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

const SKIP_INTRO_KEY = 'bw-skip-intro'
/** 桌面版「略過開場畫面」：開啟程式時直接進陣容推薦 */
export function skipIntro(): boolean {
  return localStorage.getItem(SKIP_INTRO_KEY) === 'on'
}
export function setSkipIntro(on: boolean) {
  localStorage.setItem(SKIP_INTRO_KEY, on ? 'on' : 'off')
}

/** 開機自動啟動（Windows 登錄檔的「啟動」項目） */
export async function isAutostart(): Promise<boolean> {
  const { isEnabled } = await import('@tauri-apps/plugin-autostart')
  return isEnabled()
}

export async function setAutostart(on: boolean) {
  const { enable, disable } = await import('@tauri-apps/plugin-autostart')
  await (on ? enable() : disable())
}

/** 用系統瀏覽器開外部連結（桌面版裡 target="_blank" 不會自己開） */
export function interceptExternalLinks() {
  document.addEventListener('click', async (e) => {
    const a = (e.target as HTMLElement | null)?.closest?.('a')
    if (!a || !a.href) return
    const url = new URL(a.href, location.href)
    if (url.origin === location.origin) return
    e.preventDefault()
    // 只用瀏覽器開 https 連結（桌面權限也只允許 https）；其他協定一律不開
    if (url.protocol !== 'https:') return
    const { openUrl } = await import('@tauri-apps/plugin-opener')
    await openUrl(url.href).catch(() => {})
  })
}

/** 桌面版：鬥陣特攻正在執行嗎（網站版或失敗都回 false） */
export async function gameRunning(): Promise<boolean> {
  if (!isDesktop) return false
  try {
    const { invoke } = await import('@tauri-apps/api/core')
    return await invoke<boolean>('game_running')
  } catch {
    return false
  }
}

const REPO = 'partner0487/BeyondWatch'
/** GitHub Release 最新版的安裝檔（每次發版都用同一個檔名） */
export const LATEST_SETUP_URL = `https://github.com/${REPO}/releases/latest/download/BeyondWatch-setup.exe`

export interface UpdateInfo {
  current: string
  latest: string
  /** 這一版的 Release 頁面（看更新內容） */
  url: string
  /** 這版改了什麼（Release 說明第一段） */
  notes: string
  /** 能不能在 App 裡直接下載安裝（有簽章的 latest.json）；不能就只能用瀏覽器下載安裝檔 */
  auto: boolean
}

/** 「0.1.10」比「0.1.9」新：逐段比數字 */
function newer(a: string, b: string) {
  const pa = a.split('.').map((x) => parseInt(x, 10) || 0)
  const pb = b.split('.').map((x) => parseInt(x, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d) return d > 0
  }
  return false
}

const firstPara = (s: string) => s.split(/\r?\n\s*\r?\n/)[0].trim()
const releasePage = (v: string) => `https://github.com/${REPO}/releases/tag/v${v}`

type Pending = Awaited<ReturnType<typeof import('@tauri-apps/plugin-updater').check>>
let pending: Pending = null

/** 桌面版目前的版本（網站版回 null） */
export async function appVersion(): Promise<string | null> {
  if (!isDesktop) return null
  try {
    const { getVersion } = await import('@tauri-apps/api/app')
    return await getVersion()
  } catch {
    return null
  }
}

/**
 * 桌面版：查有沒有新版，回傳新版資訊、'latest'（已是最新）或 'error'（連不上、網站版）。
 * 先用自動更新（Release 的 latest.json，有簽章）；查不到 latest.json（舊的 Release 沒有）
 * 再直接問 GitHub 最新 Release，這時只能用瀏覽器下載安裝檔。
 */
export async function checkUpdateResult(): Promise<UpdateInfo | 'latest' | 'error'> {
  const current = await appVersion()
  if (!current) return 'error'
  try {
    const { check } = await import('@tauri-apps/plugin-updater')
    pending = await check({ timeout: 15000 })
    if (!pending) return 'latest'
    return { current, latest: pending.version, url: releasePage(pending.version), notes: firstPara(pending.body ?? ''), auto: true }
  } catch {
    // latest.json 不存在、驗證失敗或連不上：退回 GitHub API
  }
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
    })
    if (!res.ok) return 'error'
    const r = (await res.json()) as { tag_name?: string; html_url?: string; body?: string; draft?: boolean; prerelease?: boolean }
    const latest = (r.tag_name ?? '').replace(/^v/i, '')
    if (!latest || r.draft || r.prerelease || !newer(latest, current)) return 'latest'
    return { current, latest, url: r.html_url ?? releasePage(latest), notes: firstPara(r.body ?? ''), auto: false }
  } catch {
    return 'error'
  }
}

/** 同 checkUpdateResult，但沒有新版或查不到都回 null（開啟時自動查用） */
export async function checkUpdate(): Promise<UpdateInfo | null> {
  const r = await checkUpdateResult()
  return typeof r === 'object' ? r : null
}

/** 設定裡手動「檢查更新」找到新版時送出，右下角的更新提醒（UpdateNotice）收到就顯示 */
export const UPDATE_FOUND = 'bw-update-found'

/**
 * 下載並安裝 checkUpdate 找到的新版（onProgress 收到 0～1，不知道大小時收到 null）。
 * Windows 上下載完會關掉 App、跑安裝程式（只顯示進度條），裝好自動重新開啟，所以成功的話不會回來。
 */
export async function installUpdate(onProgress: (ratio: number | null) => void) {
  if (!pending) throw new Error(t('沒有可安裝的更新', 'No update to install'))
  let total = 0
  let got = 0
  await pending.downloadAndInstall((e) => {
    if (e.event === 'Started') {
      total = e.data.contentLength ?? 0
      onProgress(total ? 0 : null)
    } else if (e.event === 'Progress') {
      got += e.data.chunkLength
      onProgress(total ? Math.min(got / total, 1) : null)
    } else {
      onProgress(1)
    }
  })
}
