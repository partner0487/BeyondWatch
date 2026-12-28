/**
 * 介面語言：繁體中文（zh-TW）或英文（en）。
 *
 * - 順序：網址 ?lang=en|zh-TW → 上次選的（localStorage）→ 瀏覽器語言（中文 → 繁中，其他 → 英文）
 * - 語言在載入時決定，切換時重新整理頁面，所以元件直接用 t('中文', 'English') 就好，不用 hook
 * - 桌面版的浮動視窗是另一個視窗：主視窗切換語言時它也跟著重新整理
 */
export type Lang = 'zh-TW' | 'en'
const KEY = 'bw-lang'

function detect(): Lang {
  const q = new URLSearchParams(location.search).get('lang')
  if (q === 'en' || q === 'zh-TW') {
    try {
      localStorage.setItem(KEY, q)
    } catch {
      /* 無痕模式等存不了：這次照網址 */
    }
    return q
  }
  try {
    const saved = localStorage.getItem(KEY)
    if (saved === 'en' || saved === 'zh-TW') return saved
  } catch {
    /* ignore */
  }
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language]
  return langs.some((l) => l?.toLowerCase().startsWith('zh')) ? 'zh-TW' : 'en'
}

export const LANG: Lang = detect()
export const isEn = LANG === 'en'
document.documentElement.lang = LANG

/** 依目前語言選一個 */
export const t = (zh: string, en: string) => (isEn ? en : zh)

/** 數字的單複數：plural(3, 'hero') → '3 heroes'（只給英文用） */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function setLang(l: Lang) {
  if (l === LANG) return
  try {
    localStorage.setItem(KEY, l)
  } catch {
    /* ignore */
  }
  // 網址上指定的 ?lang= 拿掉，不然重新整理後又變回去
  const u = new URL(location.href)
  u.searchParams.delete('lang')
  location.replace(u.toString())
}

// 別的視窗（桌面版主視窗）換了語言：跟著重新整理
window.addEventListener('storage', (e) => {
  if (e.key === KEY && e.newValue && e.newValue !== LANG) location.reload()
})
