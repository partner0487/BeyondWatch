/** 我的常用英雄：存在瀏覽器 localStorage，各頁共用 */
import { useSyncExternalStore } from 'react'

const KEY = 'bw-pool'
const listeners = new Set<() => void>()
let cache: string[] | null = null

function read(): string[] {
  if (cache) return cache
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    cache = Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []
  } catch {
    cache = []
  }
  return cache
}

/** 目前的常用英雄（非 React 的地方用） */
export function getPool(): string[] {
  return read()
}

export function setPool(ids: string[]) {
  cache = [...new Set(ids)]
  localStorage.setItem(KEY, JSON.stringify(cache))
  listeners.forEach((f) => f())
}

// 其他分頁改了也同步
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return
    cache = null
    listeners.forEach((f) => f())
  })
}

export function usePool(): [string[], (ids: string[]) => void] {
  const pool = useSyncExternalStore(
    (f) => {
      listeners.add(f)
      return () => void listeners.delete(f)
    },
    read,
  )
  return [pool, setPool]
}
