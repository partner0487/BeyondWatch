/** 淺色／深色主題：預設跟著系統，可手動切換；存在 localStorage，index.html 開頭的小腳本先套用避免閃一下 */
export type ThemePref = 'system' | 'light' | 'dark'

const KEY = 'bw-theme'
const media = window.matchMedia('(prefers-color-scheme: light)')
const listeners = new Set<(p: ThemePref) => void>()

function load(): ThemePref {
  const v = localStorage.getItem(KEY)
  return v === 'light' || v === 'dark' ? v : 'system'
}

let pref = load()

function apply() {
  const light = pref === 'light' || (pref === 'system' && media.matches)
  document.documentElement.dataset.theme = light ? 'light' : 'dark'
}

media.addEventListener('change', () => pref === 'system' && apply())
// 另一個分頁改了也跟著換
window.addEventListener('storage', (e) => {
  if (e.key !== KEY) return
  pref = load()
  apply()
  listeners.forEach((f) => f(pref))
})
apply()

export const theme = {
  get pref() {
    return pref
  },
  set(p: ThemePref) {
    pref = p
    if (p === 'system') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, p)
    apply()
    listeners.forEach((f) => f(p))
  },
  subscribe(f: (p: ThemePref) => void) {
    listeners.add(f)
    return () => {
      listeners.delete(f)
    }
  },
}
