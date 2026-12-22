import type { Hero } from '../data/stats.ts'
import type { Reason } from './recommend.ts'

/** 原因的重點（不含說明文字），例如「強烈克制 路西歐」 */
export function reasonHead(r: Reason, heroById: Map<string, Hero>, mapName?: string) {
  const who = r.hero ? heroById.get(r.hero)?.name ?? r.hero : ''
  // strength 2 = 強烈（Overpicker ±20）
  const hard = (r.strength ?? 0) >= 2
  const neg = r.points < 0
  const head: Record<Reason['kind'], string> = {
    counter: `${hard ? '強烈克制' : '克制'} ${who}`,
    countered: `被 ${who} ${hard ? '強烈克制' : '克制'}`,
    synergy: neg ? `和 ${who} 不搭` : `和 ${who} ${hard ? '很搭' : '配合'}`,
    map: neg ? `${mapName ?? '地圖'}不適合` : `${mapName ?? '地圖'}${hard ? '很適合' : '適合'}`,
    tier: `${r.text} 級`,
    winrate: `官方勝率 ${r.text}`,
    threat: `${hard ? '強烈克制' : '克制'}你的 ${who}`,
    answered: `你的 ${who} ${hard ? '強烈克制' : '克制'}牠`,
    allyThreat: `${hard ? '強烈克制' : '克制'}隊友的 ${who}`,
    pickrate: `選用率 ${r.text}`,
    banrate: `禁用率 ${r.text}`,
  }
  return head[r.kind]
}
