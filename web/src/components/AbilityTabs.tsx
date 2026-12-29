import { useState } from 'react'
import type { Ability } from '../data/stats.ts'
import { t } from '../lib/i18n.ts'

/** 英雄技能：一排圖示，點哪個就在下面顯示那個技能的名稱和說明 */
export default function AbilityTabs({ list }: { list: Ability[] }) {
  const [sel, setSel] = useState(0)
  const a = list[Math.min(sel, list.length - 1)]
  return (
    <>
      <div className="ability-icons" role="tablist" aria-label={t('技能', 'Abilities')}>
        {list.map((x, i) => (
          <button
            key={x.name}
            type="button"
            role="tab"
            aria-selected={i === sel}
            className={`ability-icon${x.ult ? ' is-ult' : ''}${i === sel ? ' on' : ''}`}
            title={x.name}
            onClick={() => setSel(i)}
          >
            <img src={x.icon} alt={x.name} loading="lazy" />
          </button>
        ))}
      </div>
      <div className="ability-info" role="tabpanel">
        <span className="ability-name">
          {a.name}
          {a.ult && <span className="ult-tag">{t('大招', 'Ultimate')}</span>}
        </span>
        <p>{a.desc}</p>
      </div>
    </>
  )
}
