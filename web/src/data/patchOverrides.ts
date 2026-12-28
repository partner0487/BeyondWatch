/**
 * 英雄改動「增強／削弱／調整」的人工修正：自動判斷（lib/patches.ts 的 itemDir）錯的時候加在這裡蓋過。
 *
 * items：某一條改動的原文（要跟官方文字一模一樣）→ 1 有利、-1 不利、0 說不準
 * entries：「更新 id｜英雄 id｜5v5/6v6/all」→ 那次更新對這隻英雄是 buff／nerf／adjust
 * overall：「英雄 id｜5v5/6v6」→ 整個版本合起來是 buff／nerf／adjust
 */
import type { Verdict } from '../lib/patches.ts'

export const PATCH_OVERRIDES: {
  items: Record<string, -1 | 0 | 1>
  entries: Record<string, Verdict>
  overall: Record<string, Verdict>
} = {
  items: {},
  entries: {},
  overall: {},
}
