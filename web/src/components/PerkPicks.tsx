import { perkIcon, type HeroPerks, type Perk } from '../data/stats.ts'
import './PerkPicks.css'
import { t } from '../lib/i18n.ts'

const TYPE_LABEL = { minor: t('次要', 'Minor'), major: t('主要', 'Major') } as const

/**
 * 推薦威能（OWPerks 社群投票）：次要、主要各一行，兩個威能左右並排（左邊是 OWPerks 上面那個），
 * 票數少的暗掉。精簡版（推薦卡片裡）不顯示說明，說明放在滑鼠提示。
 */
export default function PerkPicks({ perks, compact }: { perks: HeroPerks; compact?: boolean }) {
  return (
    <div className={`perk-picks${compact ? ' compact' : ''}`}>
      {(['minor', 'major'] as const).map((t) => {
        const list = perks[t]
        if (!list.length) return null
        const best = Math.max(...list.map((p) => p.pct))
        return (
          <div key={t} className="perk-row">
            <span className="perk-type">{TYPE_LABEL[t]}</span>
            <div className="perk-pair">
              {list.map((p) => (
                <PerkCard key={p.id} p={p} dim={p.pct < best} compact={compact} />
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function PerkCard({ p, dim, compact }: { p: Perk; dim: boolean; compact?: boolean }) {
  return (
    <div className={`perk${dim ? ' dim' : ' best'}`} title={`${p.name} ${p.pct}%${t('：', ': ')}${p.desc}`}>
      <img src={perkIcon(p.id)} alt="" loading="lazy" />
      <div className="perk-text">
        <div className="perk-head">
          <span className="perk-name">{p.name}</span>
          <span className="perk-pct">{p.pct}%</span>
        </div>
        {!compact && p.desc && <p className="perk-desc">{p.desc}</p>}
      </div>
      <div className="perk-bar" style={{ width: `${p.pct}%` }} />
    </div>
  )
}
