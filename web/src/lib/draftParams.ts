/**
 * 陣容推薦頁的狀態（雙方英雄、地圖、禁用…）：存在這裡，在 /draft 時同步到網址（可分享、重新整理還在）。
 * 桌面版的陣容推薦頁一直在背景執行（切到別頁也繼續自動填入、更新浮動視窗），不能直接讀寫目前的網址。
 */
import { useEffect, useSyncExternalStore } from 'react'
import { useLocation, useNavigate } from 'react-router'

const PATH = '/draft'
let current = typeof window !== 'undefined' && window.location.pathname === PATH ? window.location.search.replace(/^\?/, '') : ''
const subs = new Set<() => void>()

const subscribe = (cb: () => void) => {
  subs.add(cb)
  return () => subs.delete(cb)
}
const getSnapshot = () => current

function store(next: string) {
  if (next === current) return
  current = next
  subs.forEach((cb) => cb())
}

/** 目前的陣容推薦狀態（複本，可以直接改了再交給 set） */
export function draftParams(): URLSearchParams {
  return new URLSearchParams(current)
}

export function useDraftParams(): [URLSearchParams, (next: URLSearchParams) => void] {
  const search = useSyncExternalStore(subscribe, getSnapshot)
  const { pathname, search: urlSearch } = useLocation()
  const navigate = useNavigate()
  const onPage = pathname === PATH
  const url = urlSearch.replace(/^\?/, '')

  useEffect(() => {
    if (!onPage || url === current) return
    // 帶著參數進來（分享的連結、網站「開啟桌面版」）：用網址的；從選單點進來（沒參數）：把目前的狀態寫回網址
    if (url) store(url)
    else if (current) navigate({ pathname: PATH, search: current }, { replace: true })
  }, [onPage, url, navigate])

  const set = (next: URLSearchParams) => {
    const s = next.toString()
    store(s)
    if (window.location.pathname === PATH) navigate({ pathname: PATH, search: s }, { replace: true })
  }
  return [new URLSearchParams(search), set]
}
