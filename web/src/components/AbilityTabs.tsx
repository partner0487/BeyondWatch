import { useState } from 'react'
import type { Ability, AbilityKey } from '../data/stats.ts'
import { t } from '../lib/i18n.ts'

/** 按鍵名稱照遊戲裡的說法（預設按鍵） */
const KEY_LABEL: Record<AbilityKey, string> = {
  primary: t('主要攻擊', 'Primary Fire'),
  secondary: t('次要攻擊', 'Secondary Fire'),
  ability1: t('技能 1（Shift）', 'Ability 1 (Shift)'),
  ability2: t('技能 2（E）', 'Ability 2 (E)'),
  ultimate: t('大招（Q）', 'Ultimate (Q)'),
  jump: t('跳躍（空白鍵）', 'Jump (Space)'),
  crouch: t('蹲下（Ctrl）', 'Crouch (Ctrl)'),
  melee: t('近戰（V）', 'Quick Melee (V)'),
  passive: t('被動', 'Passive'),
}
/** 圖示角落的短標：只標實體按鍵，主要／次要攻擊和被動看下面的說明 */
const KEY_SHORT: Partial<Record<AbilityKey, string>> = {
  ability1: 'Shift',
  ability2: 'E',
  ultimate: 'Q',
  jump: t('空白', 'Space'),
  crouch: 'Ctrl',
  melee: 'V',
}

/** 英雄技能：一排圖示，點哪個就在下面顯示那個技能的名稱、按鍵、冷卻和說明 */
export default function AbilityTabs({ list }: { list: Ability[] }) {
  const [sel, setSel] = useState(0)
  const a = list[Math.min(sel, list.length - 1)]
  // 大招已經有「大招」標籤，不再重複寫按鍵
  const meta = [a.key && !a.ult && KEY_LABEL[a.key], a.cd && t(`冷卻 ${a.cd} 秒`, `${a.cd}s cooldown`)].filter(Boolean)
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
            title={x.key ? `${x.name}（${KEY_LABEL[x.key]}）` : x.name}
            onClick={() => setSel(i)}
          >
            <img src={x.icon} alt={x.name} loading="lazy" />
            {x.key && KEY_SHORT[x.key] && <span className="ability-key">{KEY_SHORT[x.key]}</span>}
          </button>
        ))}
      </div>
      <div className="ability-info" role="tabpanel">
        <span className="ability-name">
          {a.name}
          {a.ult && <span className="ult-tag">{t('大招', 'Ultimate')}</span>}
          {meta.length > 0 && <span className="ability-meta">{meta.join(' ‧ ')}</span>}
        </span>
        <p>{a.desc}</p>
      </div>
    </>
  )
}
