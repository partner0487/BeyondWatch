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
