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
/** 進精簡模式前的樣子：最大化的話恢復時再最大化，否則恢復原本寬度 */
let restore: { width: number; maximized: boolean } | null = null

/** 現在是不是精簡模式：看視窗實際的樣子（沒最大化、寬度是精簡寬度），手動最大化或拉寬就不算 */
export async function isCompact() {
  const w = await win()
  if (await w.isMaximized()) return false
  const size = (await w.innerSize()).toLogical(await w.scaleFactor())
  return size.width <= COMPACT_WIDTH + 20
}

/** 視窗大小變了（最大化、拉寬…）時通知，精簡按鈕跟著更新；回傳取消函式 */
export async function onWindowResized(cb: () => void) {
  return (await win()).onResized(cb)
}

/**
 * 精簡模式：視窗縮成窄長條；再按一次回到原本的樣子。
 * 最大化時按：取消最大化，變成貼著螢幕右邊、跟工作區（扣掉工作列）一樣高的長條，恢復時再最大化
 */
export async function setCompact(on: boolean) {
  const { LogicalSize, PhysicalPosition, PhysicalSize } = await import('@tauri-apps/api/dpi')
  const { currentMonitor } = await import('@tauri-apps/api/window')
  const w = await win()
  const factor = await w.scaleFactor()
  if (on) {
    if (await w.isMaximized()) {
      const mon = await currentMonitor()
      restore = { width: 1280, maximized: true }
      await w.unmaximize()
      if (!mon) {
        await w.setSize(new LogicalSize(COMPACT_WIDTH, (await w.innerSize()).toLogical(factor).height))
        return
      }
      const wa = mon.workArea
      // 視窗外框（標題列、邊框）的大小：outer − inner
      const [outer, inner] = [await w.outerSize(), await w.innerSize()]
      const frameW = outer.width - inner.width
      const frameH = outer.height - inner.height
      const width = Math.round(COMPACT_WIDTH * factor)
      await w.setSize(new PhysicalSize(width, wa.size.height - frameH))
      await w.setPosition(new PhysicalPosition(wa.position.x + wa.size.width - width - frameW, wa.position.y))
    } else {
      const size = (await w.innerSize()).toLogical(factor)
      restore = { width: size.width, maximized: false }
      await w.setSize(new LogicalSize(COMPACT_WIDTH, size.height))
    }
  } else if (restore?.maximized) {
    restore = null
    await w.maximize()
  } else {
    const size = (await w.innerSize()).toLogical(factor)
    const width = Math.max(restore?.width ?? 1280, 900)
    restore = null
    // 長條貼在螢幕右邊時往左長，不要長到隔壁螢幕（另一個螢幕的縮放不同，視窗會被放大）
    const mon = await currentMonitor()
    if (mon) {
      const wa = mon.workArea
      const [outer, inner, pos] = [await w.outerSize(), await w.innerSize(), await w.outerPosition()]
      const newOuter = Math.round(width * factor) + (outer.width - inner.width)
      const right = wa.position.x + wa.size.width
      if (pos.x + newOuter > right) await w.setPosition(new PhysicalPosition(Math.max(wa.position.x, right - newOuter), pos.y))
    }
    await w.setSize(new LogicalSize(width, size.height))
  }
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
  if (!pending) throw new Error('沒有可安裝的更新')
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
