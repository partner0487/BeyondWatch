/**
 * Tab 浮動小視窗（桌面版 desktop/src-tauri/src/vision/overlay.rs）的資料：
 * 主視窗的「陣容推薦」頁算好推薦後送過去（事件 overlay-data），也存在 localStorage 給小視窗剛開時讀。
 */
import { isDesktop } from './desktop.ts'

export type OverlayHero = {
  id: string
  name: string
  portrait: string
  color: string
  role: string
  score: number
  summary: string
}
export type OverlayPerk = { id: string; name: string; pct: number }
/** 禁用投票畫面：推薦禁用前三名、隊伍正在投的、要在格子上畫框的位置（1080p） */
export type OverlayBan = {
  recs: (OverlayHero & { team: boolean })[]
  team: string[]
  marks: { rank: number; x: number; y: number; w: number; h: number }[]
}
export type OverlayData = {
  /** 禁用投票畫面要顯示的（還沒開打才有） */
  ban?: OverlayBan | null
  /** 地圖・點位（還不知道是空字串） */
  title: string
  /** 「推薦你玩的輸出」或「推薦英雄」 */
  heading: string
  recs: OverlayHero[]
  /** 自己正在玩的英雄與它的威能（次要、主要各兩個，照 OWPerks 的上下順序＝左右） */
  current: { name: string; portrait: string; color: string; minor: OverlayPerk[]; major: OverlayPerk[] } | null
}

const KEY = 'bw-overlay'
let lastSent = ''

export function sendOverlay(d: OverlayData) {
  if (!isDesktop) return
  const s = JSON.stringify(d)
  if (s === lastSent) return
  lastSent = s
  try {
    localStorage.setItem(KEY, s)
  } catch {
    // 存不了也沒關係，事件照送
  }
  import('@tauri-apps/api/event').then(({ emitTo }) => emitTo('overlay', 'overlay-data', d), () => {})
}

export function loadOverlay(): OverlayData | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') as OverlayData | null
  } catch {
    return null
  }
}
