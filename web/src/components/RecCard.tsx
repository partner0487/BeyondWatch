import { useState, type CSSProperties } from 'react'
import type { Hero, HeroPerks } from '../data/stats.ts'
import PerkPicks from './PerkPicks.tsx'
import type { Reason, Recommendation } from '../lib/recommend.ts'
import { reasonHead } from '../lib/reasons.ts'
import './RecCard.css'
import { t } from '../lib/i18n.ts'

const fmtPts = (p: number) => `${p >= 0 ? '+' : '−'}${Math.abs(p).toFixed(1)}`

type Props = {
  rec: Recommendation
  rank: number
  heroById: Map<string, Hero>
  mapName?: string
  compact?: boolean
  /** 一行：名字、分數、前兩個原因的重點；點一下展開全部原因 */
  line?: boolean
  /** 展開時一起列推薦威能 */
  perks?: HeroPerks
  /** 名字旁的小標籤（例如「隊伍在投」） */
  tag?: string
}

/** 一張推薦卡：名次、頭像、總分、逐條原因（太多時可展開） */
export default function RecCard({ rec, rank, heroById, mapName, compact, line, perks, tag }: Props) {
  const [open, setOpen] = useState(false)
  if (line) {
    const summary = rec.reasons
      .slice(0, 2)
      .map((r) => reasonHead(r, heroById, mapName))
      .join(t('、', ', '))
    return (
      <li className={`rec line${open ? ' open' : ''}`} style={{ '--hero': rec.hero.color } as CSSProperties}>
        <button className="rec-line" onClick={() => setOpen(!open)} aria-expanded={open} title={open ? t('收合', 'Collapse') : t('看全部原因', 'Show all reasons')}>
          <span className="rec-rank">{rank}</span>
          <img className="rec-portrait" src={rec.hero.portrait} alt="" />
          <strong>{rec.hero.name}</strong>
          {tag && <span className="rec-tag">{tag}</span>}
          <span className={`rec-score ${rec.score >= 0 ? 'pos' : 'neg'}`}>{fmtPts(rec.score)}</span>
          <span className="rec-summary">{summary}</span>
        </button>
        {open && (
          <ul className="reasons">
            {rec.reasons.map((r, i) => (
              <ReasonLine key={i} r={r} heroById={heroById} mapName={mapName} />
            ))}
          </ul>
        )}
        {open && perks && (
          <div className="rec-perks">
            <PerkPicks perks={perks} compact />
          </div>
        )}
      </li>
    )
  }
  const limit = compact ? 2 : 4
  const shown = open ? rec.reasons : rec.reasons.slice(0, limit)
  return (
    <li className={`rec${compact ? ' compact' : ''}`} style={{ '--hero': rec.hero.color } as CSSProperties}>
      <span className="rec-rank">{rank}</span>
      <img className="rec-portrait" src={rec.hero.portrait} alt="" />
      <div className="rec-body">
        <div className="rec-title">
          <strong>{rec.hero.name}</strong>
          <span className={`rec-score ${rec.score >= 0 ? 'pos' : 'neg'}`}>{fmtPts(rec.score)}</span>
        </div>
        <ul className="reasons">
          {shown.map((r, i) => (
            <ReasonLine key={i} r={r} heroById={heroById} mapName={mapName} />
          ))}
        </ul>
        {rec.reasons.length > limit && (
          <button className="link" onClick={() => setOpen(!open)}>
            {open ? t('收合', 'Show less') : t(`還有 ${rec.reasons.length - limit} 條原因`, `${rec.reasons.length - limit} more`)}
          </button>
        )}
      </div>
    </li>
  )
}

function ReasonLine({ r, heroById, mapName }: { r: Reason; heroById: Map<string, Hero>; mapName?: string }) {
  const neg = r.points < 0
  const showText = r.text && !['tier', 'winrate', 'pickrate', 'banrate'].includes(r.kind)
  return (
    <li className={`reason ${r.kind}${neg ? ' neg' : ''}`}>
      <span className="pts">{fmtPts(r.points)}</span>
      <span>
        <b>{reasonHead(r, heroById, mapName)}</b>
        {showText && <>{t('：', ': ')}{r.text}</>}
      </span>
    </li>
  )
}
