import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router'

/** 桌面版：從網站「開啟桌面版」（beyondwatch://頁面）進來時跳到那一頁 */
export default function DeepLinkNav() {
  // navigate 每次換頁都會換一個新的函式；用 ref 拿最新的，監聽只註冊一次
  const nav = useNavigate()
  const navigate = useRef(nav)
  useEffect(() => {
    navigate.current = nav
  }, [nav])
  useEffect(() => {
    let off: (() => void) | undefined
    let alive = true
    void (async () => {
      const { invoke } = await import('@tauri-apps/api/core')
      const { listen } = await import('@tauri-apps/api/event')
      // 程式是被網址叫起來的：啟動時帶的那一頁
      const first = await invoke<string | null>('take_open_path').catch(() => null)
      if (alive && first) navigate.current(first)
      // 程式已經開著：之後再點網站的按鈕
      const un = await listen<string>('bw-open', (e) => navigate.current(e.payload))
      if (alive) off = un
      else un()
    })()
    return () => {
      alive = false
      off?.()
    }
  }, [])
  return null
}
