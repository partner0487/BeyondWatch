import { useState, type CSSProperties } from 'react'
import type { Hero, HeroPerks } from '../data/stats.ts'
import PerkPicks from './PerkPicks.tsx'
import type { Reason, Recommendation } from '../lib/recommend.ts'
import './RecCard.css'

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
}

/** 一張推薦卡：名次、頭像、總分、逐條原因（太多時可展開） */
export default function RecCard({ rec, rank, heroById, mapName, compact, line, perks }: Props) {
  const [open, setOpen] = useState(false)
  if (line) {
    const summary = rec.reasons
      .slice(0, 2)
      .map((r) => reasonHead(r, heroById, mapName))
      .join('、')
    return (
      <li className={`rec line${open ? ' open' : ''}`} style={{ '--hero': rec.hero.color } as CSSProperties}>
        <button className="rec-line" onClick={() => setOpen(!open)} aria-expanded={open} title={open ? '收合' : '看全部原因'}>
          <span className="rec-rank">{rank}</span>
          <img className="rec-portrait" src={rec.hero.portrait} alt="" />
          <strong>{rec.hero.name}</strong>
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
            {open ? '收合' : `還有 ${rec.reasons.length - limit} 條原因`}
          </button>
        )}
      </div>
    </li>
  )
}

/** 原因的重點（不含說明文字），例如「強烈克制 路西歐」 */
function reasonHead(r: Reason, heroById: Map<string, Hero>, mapName?: string) {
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
    pickrate: `選用率 ${r.text}`,
    banrate: `禁用率 ${r.text}`,
  }
  return head[r.kind]
}

function ReasonLine({ r, heroById, mapName }: { r: Reason; heroById: Map<string, Hero>; mapName?: string }) {
  const neg = r.points < 0
  const showText = r.text && !['tier', 'winrate', 'pickrate', 'banrate'].includes(r.kind)
  return (
    <li className={`reason ${r.kind}${neg ? ' neg' : ''}`}>
      <span className="pts">{fmtPts(r.points)}</span>
      <span>
        <b>{reasonHead(r, heroById, mapName)}</b>
        {showText && <>：{r.text}</>}
      </span>
    </li>
  )
}
