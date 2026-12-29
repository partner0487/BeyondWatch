/**
 * 桌面版畫面辨識（desktop/src-tauri/src/vision）：按住 Tab 時辨識計分面板，平常每秒看一次畫面（預選畫面、回合開始的橫幅）。
 * 網站版不會載入 Tauri 的程式（都用動態 import）。
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { loadMeta, loadRelations, type Meta, type Relations, type Role } from '../data/stats.ts'
import { isDesktop } from './desktop.ts'
import { recordMatch } from './history.ts'

export type VisionSlot = { hero: string | null; sure: boolean }
export type VisionMatch = {
  bans: string[]
  ally: VisionSlot[]
  enemy: VisionSlot[]
  /** 自己在我方第幾列 */
  me: number | null
  /** 地圖 id（讀計分面板右上角的地圖名） */
  map: string | null
  /** 控制點字母 A／B／C（放開 Tab 後讀畫面上方中間的圓圈） */
  point: string | null
  /** 回合開始橫幅「地圖·子地圖」的子地圖原文（控制、閃點才有） */
  sub: string | null
  /** 回合開始橫幅的攻守 */
  side: 'attack' | 'defense' | null
  /** 這場有看過計分面板（沒看過時英雄、禁用都是空的） */
  board: boolean
  /** 第幾場 */
  game: number
  /** 比賽結果（比賽結束畫面） */
  result?: 'win' | 'loss' | 'draw' | null
  /** 對戰時間（秒，賽後總結畫面） */
  duration?: number | null
  /** 預選畫面：自己的職責（英雄格只有那區亮著） */
  myRole: Role | null
  /** 預選畫面：隊友的偏好英雄（第一個是自己） */
  prefs: (string | null)[]
  /** 禁用階段：ban＝投票中、banned＝看到禁用結果；比賽開始後是 null */
  phase: 'ban' | 'banned' | null
  /** 競技：計分面板右上角「對戰排名範圍」的最低、最高牌位（官方英文名，例如 Gold） */
  rankLow: string | null
  rankHigh: string | null
  /** 禁用投票畫面上方「隊伍禁用分數」目前的英雄（分數高的在前） */
  teamBans?: string[]
  /** 禁用投票畫面每隻英雄的卡片範圍（1080p：x, y, 寬, 高），浮動視窗畫框用 */
  banGrid?: Record<string, [number, number, number, number]>
  captureMs: number
  analyzeMs: number
  at: number
}
export type VisionStatus = {
  enabled: boolean
  testMode: boolean
  ready: boolean
  gameFocused: boolean
  lastError: string | null
  learned: number
  pending: number
  scans: number
}
export type PendingFace = { file: string; guess: string; src: string }
export type VisionSettings = {
  /** 按 Tab 時辨識 */
  enabled: boolean
  /** 不限前景視窗（用影片測試） */
  testMode: boolean
  /** 保存每次辨識的整張畫面 */
  saveSamples: boolean
  /** 按住 Tab 時在計分面板旁邊顯示浮動小視窗（單螢幕不用切出遊戲） */
  overlay: boolean
}

/** 計分面板每隊依序：1 坦、2 輸出、2 輔助（6v6 不固定職責，不能用列的位置推） */
export const SLOT_ROLES: Role[] = ['tank', 'damage', 'damage', 'support', 'support']

const KEY = 'bw-vision'
const DEFAULT_SETTINGS: VisionSettings = { enabled: true, testMode: false, saveSamples: false, overlay: true }

export function loadSettings(): VisionSettings {
  try {
    // 測試模式、保存截圖的開關已經從設定拿掉：以前開過的也一律關掉
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}'), testMode: false, saveSamples: false }
  } catch {
    return DEFAULT_SETTINGS
  }
}

// 設定是全站共用的一份：右上角齒輪和陣容推薦頁改的是同一份，改了馬上交給辨識程式
let current = loadSettings()
const settingSubs = new Set<() => void>()
export function getVisionSettings(): VisionSettings {
  return current
}
export function updateVisionSettings(patch: Partial<VisionSettings>) {
  current = { ...current, ...patch }
  localStorage.setItem(KEY, JSON.stringify(current))
  settingSubs.forEach((f) => f())
  bootVision()
}
function subscribeSettings(cb: () => void) {
  settingSubs.add(cb)
  return () => void settingSubs.delete(cb)
}
export function useVisionSettings(): VisionSettings {
  return useSyncExternalStore(subscribeSettings, getVisionSettings)
}

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<T>(cmd, args)
}

async function listen<T>(event: string, cb: (payload: T) => void): Promise<() => void> {
  const { listen } = await import('@tauri-apps/api/event')
  return listen<T>(event, (e) => cb(e.payload))
}

function configure(meta: Meta, rel: Relations | null, settings: VisionSettings) {
  const roles = Object.fromEntries(meta.heroes.map((h) => [h.id, h.role]))
  // 台服、英文、國服的地圖名都給辨識程式比對（遊戲語言不一定是繁中）
  const maps = meta.maps.map((m) => ({
    id: m.id,
    names: [m.name, m.nameEn, rel?.maps[m.id]?.nameCn].filter((n): n is string => !!n),
  }))
  // 英雄名稱：讀「禁用結果」畫面頭像下面的名字
  const heroes = meta.heroes.map((h) => ({ id: h.id, names: [h.name, h.nameEn].filter(Boolean) }))
  return invoke('vision_configure', {
    config: {
      enabled: settings.enabled,
      testMode: settings.testMode,
      saveSamples: settings.saveSamples,
      overlay: settings.overlay,
      roles,
      maps,
      heroes,
    },
  })
}

/** 收到新的辨識結果就呼叫（不管停在哪一頁）；回傳取消訂閱 */
export function onVisionMatch(cb: (m: VisionMatch) => void): () => void {
  if (!isDesktop) return () => {}
  const off = listen<VisionMatch>('vision-match', (m) => m.at && cb(m))
  return () => void off.then((f) => f())
}

/** 最新的辨識結果（只讀，不改設定）；網站版一直是 null */
export function useVisionMatch(): VisionMatch | null {
  const [match, setMatch] = useState<VisionMatch | null>(null)
  useEffect(() => {
    if (!isDesktop) return
    invoke<VisionMatch | null>('vision_last').then((m) => m && setMatch(m), () => {})
    return onVisionMatch(setMatch)
  }, [])
  return match
}

/** 每一頁上次自動切過哪一場的哪個牌位（換頁回來不重複切，手動改過的不會被拉回） */
const autoTierDone: Record<string, string> = {}

/**
 * 桌面版：認出這場的牌位範圍後，自動把數據切到「最低牌位+」（tierForLowest 的結果）。
 * 每一頁、每一場、每個牌位只切一次；之後手動換階級不會被拉回來。關掉「自動偵測」就不切。
 */
export function useAutoTier(page: string, toTier: (low: string) => string, apply: (tier: string) => void) {
  const match = useVisionMatch()
  const applyRef = useRef(apply)
  useEffect(() => {
    applyRef.current = apply
  })
  useEffect(() => {
    const low = match?.rankLow
    if (!low || !loadSettings().enabled) return
    const key = `${match.game}|${low}`
    if (autoTierDone[page] === key) return
    autoTierDone[page] = key
    applyRef.current(toTier(low))
  }, [match, page, toTier])
  return match
}

let recording = false

/** 桌面版一開就啟動辨識（不管停在哪一頁，按 Tab 都會辨識；結果到陣容推薦頁再填入） */
export function bootVision() {
  if (!isDesktop) return
  // 對戰紀錄：每次辨識結果更新就寫進這場的紀錄（不管停在哪一頁）。改設定也會再呼叫這裡，只訂閱一次
  if (!recording) {
    recording = true
    onVisionMatch(recordMatch)
  }
  Promise.all([loadMeta(), loadRelations().catch(() => null)]).then(([meta, rel]) => configure(meta, rel, getVisionSettings()), () => {})
}

/** 辨識狀態、最新結果、設定；meta 載入後才會把英雄角色、地圖名稱交給辨識程式 */
export function useVision(meta: Meta | null, rel: Relations | null) {
  const settings = useVisionSettings()
  const [status, setStatus] = useState<VisionStatus | null>(null)
  const [match, setMatch] = useState<VisionMatch | null>(null)
  const [pending, setPending] = useState<PendingFace[]>([])

  useEffect(() => {
    if (!isDesktop) return
    const offs: Promise<() => void>[] = [
      listen<VisionStatus>('vision-status', setStatus),
      listen<VisionMatch>('vision-match', (m) => setMatch(m.at ? m : null)),
    ]
    invoke<VisionStatus>('vision_status').then(setStatus, () => {})
    invoke<VisionMatch | null>('vision_last').then((m) => m && setMatch(m), () => {})
    return () => offs.forEach((p) => p.then((off) => off()))
  }, [])

  useEffect(() => {
    if (!isDesktop || !meta) return
    void configure(meta, rel, getVisionSettings())
  }, [meta, rel])

  const refreshPending = useCallback(() => {
    if (isDesktop) invoke<PendingFace[]>('vision_pending').then(setPending, () => {})
  }, [])
  const pendingCount = status?.pending ?? 0
  useEffect(() => {
    // 待確認數量變了就重抓清單（事件回呼裡做，不在 render 時 setState）
    if (!isDesktop) return
    let alive = true
    invoke<PendingFace[]>('vision_pending').then((p) => alive && setPending(p), () => {})
    return () => {
      alive = false
    }
  }, [pendingCount])

  return {
    settings,
    update: updateVisionSettings,
    status,
    match,
    pending,
    refreshPending,
    reset: () => invoke('vision_reset'),
    label: async (file: string, hero: string) => {
      await invoke('vision_label', { file, hero })
      setPending((p) => p.filter((x) => x.file !== file))
    },
    discard: async (file: string) => {
      await invoke('vision_discard', { file })
      setPending((p) => p.filter((x) => x.file !== file))
    },
    openFolder: () => invoke('vision_open_folder'),
  }
}

export type Vision = ReturnType<typeof useVision>
