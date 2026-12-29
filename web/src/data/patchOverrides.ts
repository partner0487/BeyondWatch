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
  items: {
    // 2026-12 賽季：拿掉擊退、修正範圍過大＝削弱；萊因哈特拿掉擊退有好有壞，算調整
    '移除爆炸擊退。': -1, // 席格馬 超維球體
    'Explosion knockback removed.': -1,
    '移除拋射物爆炸擊退。': -1, // 無漾 玄武之杖
    'Projectile explosion knockback removed.': -1,
    '修正導致災害的猛躍命中範圍過大的錯誤。': -1,
    "Fixed a bug that caused the hit area of Hazard's Violent Leap to be too large.": -1,
    '移除擊退效果。': 0, // 萊因哈特 火箭鎚
    'Knockback removed.': 0,
  },
  entries: {
    // 血律：加快轉換、縮短隱匿勢能冷卻，但減傷、持續時間、救贖全面下修，整體是削弱
    '2026-12-08|doctrine|5v5': 'nerf',
    '2026-12-08|doctrine|6v6': 'nerf',
  },
  overall: {
    'doctrine|5v5': 'nerf',
    'doctrine|6v6': 'nerf',
  },
}
