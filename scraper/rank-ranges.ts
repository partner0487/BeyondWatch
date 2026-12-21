/**
 * 「X+」牌位區間（黃金+、白金+、碧綠+、鑽石+、大師+）。暴雪官方數據一次只能選一個牌位、也沒有場數，所以自己算：
 *
 * 1. 「所有階級」是各牌位的加權平均：所有階級的選用率 ≈ Σ 牌位場數比例 w_t × 該牌位選用率。
 *    拿 55 隻英雄的選用率解非負最小平方，得到每個牌位占的場數比例 w_t（不強制，算出來總和本來就≈1）。
 *    驗證：用 w_t 把各牌位勝率加回去，和官方「所有階級」平均只差 0.03～0.04 個百分點（資料本身四捨五入到 0.1）。
 * 2. 區間 R：
 *    選用率、禁用率 = Σ_{t∈R} w_t × 該牌位的值 / Σ_{t∈R} w_t
 *    勝率 = 以「該英雄在各牌位的場數」w_t × 選用率_t 加權平均
 *
 * scrape.ts 抓完會呼叫；也可以直接跑 `node scraper/rank-ranges.ts`，用現有的 stats 檔補上區間。
 */
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

type Triple = [number | null, number | null, number | null]
type StatsFile = Record<string, Record<string, Triple>>

/** 單一牌位（由低到高） */
export const SINGLE_TIERS = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Emerald', 'Diamond', 'Master', 'Grandmaster'] as const
/** 區間：名稱 → 從哪個牌位開始往上 */
export const RANGES: Record<string, (typeof SINGLE_TIERS)[number]> = {
  'Gold+': 'Gold',
  'Platinum+': 'Platinum',
  'Emerald+': 'Emerald',
  'Diamond+': 'Diamond',
  'Master+': 'Master',
}

const round1 = (v: number) => Math.round(v * 10) / 10

/** 解 (AᵀA) x = Aᵀy（高斯消去，只用 cols 這幾欄） */
function lstsq(A: number[][], y: number[], cols: number[]): number[] {
  const n = cols.length
  const M = cols.map((i) => [...cols.map((j) => A.reduce((s, r) => s + r[i] * r[j], 0)), A.reduce((s, r, k) => s + r[i] * y[k], 0)])
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
    ;[M[c], M[p]] = [M[p], M[c]]
    if (Math.abs(M[c][c]) < 1e-12) continue
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const f = M[r][c] / M[c][c]
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]
    }
  }
  return M.map((row, i) => (Math.abs(row[i]) < 1e-12 ? 0 : row[n] / row[i]))
}

/** 非負最小平方：有負的就把最負的那欄拿掉重解 */
function nnls(A: number[][], y: number[]): number[] {
  let cols = A[0].map((_, i) => i)
  for (;;) {
    const x = lstsq(A, y, cols)
    const worst = x.reduce((w, v, i) => (v < x[w] ? i : w), 0)
    if (x[worst] >= 0 || cols.length === 1) {
      const out = A[0].map(() => 0)
      cols.forEach((c, i) => (out[c] = Math.max(0, x[i])))
      return out
    }
    cols = cols.filter((_, i) => i !== worst)
  }
}

/** 各牌位的場數比例（總和 1）；資料不夠就回傳 null */
export function tierWeights(data: StatsFile): number[] | null {
  const all = data['All|all-maps']
  const per = SINGLE_TIERS.map((t) => data[`${t}|all-maps`])
  if (!all || per.some((p) => !p)) return null
  const heroes = Object.keys(all).filter((h) => all[h]?.[1] != null && per.every((p) => p[h]?.[1] != null))
  if (heroes.length < 20) return null
  const w = nnls(
    heroes.map((h) => per.map((p) => p[h][1]!)),
    heroes.map((h) => all[h][1]!),
  )
  const sum = w.reduce((a, b) => a + b, 0)
  return sum > 0 ? w.map((v) => v / sum) : null
}

/** 在競技的 stats 檔加上「X+|all-maps」；回傳各牌位比例（給紀錄用） */
export function addRankRanges(data: StatsFile): number[] | null {
  const w = tierWeights(data)
  if (!w) return null
  for (const [name, from] of Object.entries(RANGES)) {
    const idx = SINGLE_TIERS.map((_, i) => i).filter((i) => i >= SINGLE_TIERS.indexOf(from))
    const heroes = new Set(idx.flatMap((i) => Object.keys(data[`${SINGLE_TIERS[i]}|all-maps`] ?? {})))
    const out: Record<string, Triple> = {}
    for (const h of heroes) {
      let wSum = 0, pick = 0, pickW = 0, ban = 0, banW = 0, games = 0, win = 0
      for (const i of idx) {
        const [wr, pr, br] = data[`${SINGLE_TIERS[i]}|all-maps`]?.[h] ?? [null, null, null]
        wSum += w[i]
        if (pr != null) {
          pick += w[i] * pr
          pickW += w[i]
          if (wr != null) {
            games += w[i] * pr
            win += w[i] * pr * wr
          }
        }
        if (br != null) {
          ban += w[i] * br
          banW += w[i]
        }
      }
      if (wSum === 0) continue
      out[h] = [games > 0 ? round1(win / games) : null, pickW > 0 ? round1(pick / pickW) : null, banW > 0 ? round1(ban / banW) : null]
    }
    data[`${name}|all-maps`] = Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)))
  }
  return w
}

// 直接執行：補上現有 stats 檔的區間
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'web', 'public', 'data', 'stats')
  for (const f of (await readdir(dir)).filter((f) => f.includes('-comp-'))) {
    const p = join(dir, f)
    const data = JSON.parse(await readFile(p, 'utf8')) as StatsFile
    const w = addRankRanges(data)
    const sorted = Object.fromEntries(Object.entries(data).sort(([a], [b]) => a.localeCompare(b)))
    await writeFile(p, JSON.stringify(sorted))
    console.log(f, w ? SINGLE_TIERS.map((t, i) => `${t} ${(w[i] * 100).toFixed(1)}%`).join('、') : '資料不足，略過')
  }
}
