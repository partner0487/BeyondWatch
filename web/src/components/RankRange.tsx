import { RANK_NAME } from '../data/labels.ts'
import './RankRange.css'

/** 牌位徽章小圖示＋名稱（圖示在 public/ranks，由 vision/rank_badges.py 產生） */
export function RankBadge({ tier }: { tier: string }) {
  return (
    <span className="rank-badge">
      <img src={`/ranks/${tier}.png`} alt="" />
      {RANK_NAME[tier] ?? tier}
    </span>
  )
}

/** 這場的牌位範圍：「[最低] – [最高]」 */
export function RankRange({ low, high }: { low: string; high?: string | null }) {
  return (
    <span className="rank-range">
      <RankBadge tier={low} /> – {high ? <RankBadge tier={high} /> : '?'}
    </span>
  )
}
