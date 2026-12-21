import { perkIcon, type HeroPerks, type Perk } from '../data/stats.ts'
import './PerkPicks.css'

const TYPE_LABEL = { minor: '次要', major: '主要' } as const

/** 推薦威能：次要、主要各一行，票數最高的在前（OWPerks 社群投票） */
export default function PerkPicks({ perks, compact }: { perks: HeroPerks; compact?: boolean }) {
  return (
    <div className={`perk-picks${compact ? ' compact' : ''}`}>
      {(['minor', 'major'] as const).map((t) => {
        const [top, ...rest] = perks[t]
        if (!top) return null
        return (
          <div key={t} className="perk-row">
            <span className="perk-type">{TYPE_LABEL[t]}</span>
            {/* 精簡版只列票數最高的，另一個放在滑鼠提示 */}
            <PerkChip p={top} best alt={compact ? rest : undefined} />
            {!compact && rest.map((p) => <PerkChip key={p.id} p={p} />)}
          </div>
        )
      })}
    </div>
  )
}

function PerkChip({ p, best, alt }: { p: Perk; best?: boolean; alt?: Perk[] }) {
  const title = [`${p.name}：${p.desc}`, ...(alt ?? []).map((a) => `另一個：${a.name} ${a.pct}%（${a.desc}）`)].join('\n')
  return (
    <span className={`perk${best ? ' best' : ''}`} title={title}>
      <img src={perkIcon(p.id)} alt="" loading="lazy" />
      <span className="perk-name">{p.name}</span>
      <span className="perk-pct">{p.pct}%</span>
    </span>
  )
}
