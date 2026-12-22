/**
 * 桌面版（Tauri）專用功能。網站版不會載入 Tauri 的程式（都用動態 import）。
 */
export const isDesktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

/** 全域快捷鍵（在 desktop/src-tauri/src/lib.rs 註冊） */
export const TOGGLE_HOTKEY = 'Alt+Shift+B'

const win = async () => (await import('@tauri-apps/api/window')).getCurrentWindow()

export async function isPinned() {
  return (await win()).isAlwaysOnTop()
}

export async function setPinned(on: boolean) {
  await (await win()).setAlwaysOnTop(on)
}

const COMPACT_WIDTH = 460
let restoreWidth: number | null = null

/** 精簡模式：視窗縮成窄長條；再按一次回到原本寬度 */
export async function setCompact(on: boolean) {
  const { LogicalSize } = await import('@tauri-apps/api/dpi')
  const w = await win()
  const factor = await w.scaleFactor()
  const size = (await w.innerSize()).toLogical(factor)
  if (on) {
    restoreWidth = size.width
    await w.setSize(new LogicalSize(COMPACT_WIDTH, size.height))
  } else {
    await w.setSize(new LogicalSize(Math.max(restoreWidth ?? 1280, 900), size.height))
  }
}

/** 用系統瀏覽器開外部連結（桌面版裡 target="_blank" 不會自己開） */
export function interceptExternalLinks() {
  document.addEventListener('click', async (e) => {
    const a = (e.target as HTMLElement | null)?.closest?.('a')
    if (!a || !a.href) return
    const url = new URL(a.href, location.href)
    if (url.origin === location.origin) return
    e.preventDefault()
    const { openUrl } = await import('@tauri-apps/plugin-opener')
    await openUrl(url.href)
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
  /** 更新內容第一段（Release 說明） */
  notes: string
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

/** 桌面版：到 GitHub 查最新版本；有比現在新的就回傳，沒有、網站版或連不上都回 null */
export async function checkUpdate(): Promise<UpdateInfo | null> {
  if (!isDesktop) return null
  try {
    const { getVersion } = await import('@tauri-apps/api/app')
    const current = await getVersion()
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
    })
    if (!res.ok) return null
    const r = (await res.json()) as { tag_name?: string; html_url?: string; body?: string; draft?: boolean; prerelease?: boolean }
    const latest = (r.tag_name ?? '').replace(/^v/i, '')
    if (!latest || r.draft || r.prerelease || !newer(latest, current)) return null
    // 只取說明的第一段，SmartScreen 提醒那種固定文字不用顯示
    const notes = (r.body ?? '').split(/\r?\n\s*\r?\n/)[0].trim()
    return { current, latest, url: r.html_url ?? `https://github.com/${REPO}/releases/latest`, notes }
  } catch {
    return null
  }
}
