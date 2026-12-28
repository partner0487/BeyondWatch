import { t } from './i18n.ts'
/** OverFast API（github.com/TeKrop/overfast-api）：讀暴雪官網公開的生涯資料。同一個網址 5 分鐘內共用結果 */
export const OVERFAST = 'https://overfast-api.tekrop.fr'

const cache = new Map<string, { at: number; p: Promise<{ status: number; body: unknown }> }>()
const TTL = 5 * 60 * 1000

export function overfast(path: string, fresh = false): Promise<{ status: number; body: unknown }> {
  const hit = cache.get(path)
  if (hit && !fresh && Date.now() - hit.at < TTL) return hit.p
  const p = fetch(OVERFAST + path).then(async (r) => {
    let body: unknown = null
    try {
      body = await r.json()
    } catch {
      body = null
    }
    return { status: r.status, body }
  })
  cache.set(path, { at: Date.now(), p })
  p.catch(() => cache.delete(path))
  return p
}

/** 讀取失敗（非 404）時給使用者看的訊息 */
export function overfastError(status: number) {
  if (status === 504) return t('暴雪官網回應太慢，再試一次', 'Blizzard’s site is responding slowly, try again')
  if (status === 503 || status === 429) return t('OverFast 正忙，稍後再試', 'OverFast is busy, try again later')
  return t(`讀取失敗（${status}）`, `Failed to load (${status})`)
}

/** BattleTag「名字#1234」→ 網址用的「名字-1234」 */
export const tagToId = (tag: string) => tag.trim().replace('#', '-')
export const idToTag = (id: string) => id.replace(/-(\d+)$/, '#$1')

export type StatBlock = {
  games_played?: number | null
  games_won?: number | null
  games_lost?: number | null
  time_played?: number | null
  winrate?: number | null
  kda?: number | null
  total?: { eliminations?: number; assists?: number; deaths?: number; damage?: number; healing?: number } | null
  /** 每 10 分鐘 */
  average?: { eliminations?: number; assists?: number; deaths?: number; damage?: number; healing?: number } | null
}
export type StatsSummary = {
  general?: StatBlock | null
  roles?: Record<string, StatBlock | null> | null
  heroes?: Record<string, StatBlock | null> | null
}
export type RankInfo = { division: string; tier: number } | null
export type PlayerSummary = {
  username?: string
  avatar?: string | null
  namecard?: string | null
  title?: string | null
  endorsement?: { level?: number | null } | null
  competitive?: Record<string, ({ season?: number | null } & Record<string, RankInfo | number | null | undefined>) | null> | null
}
