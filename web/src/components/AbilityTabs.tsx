import { useMemo, useState } from 'react'
import type { Ability, AbilityForm, AbilityKey } from '../data/stats.ts'
import { t } from '../lib/i18n.ts'

/** 按鍵名稱照遊戲裡的說法（預設按鍵） */
const KEY_LABEL: Record<AbilityKey, string> = {
  primary: t('主要攻擊', 'Primary Fire'),
  secondary: t('次要攻擊', 'Secondary Fire'),
  ability1: t('技能 1（Shift）', 'Ability 1 (Shift)'),
  ability2: t('技能 2（E）', 'Ability 2 (E)'),
  ultimate: t('大招（Q）', 'Ultimate (Q)'),
  crouch: t('蹲下（Ctrl）', 'Crouch (Ctrl)'),
  melee: t('近戰（V）', 'Quick Melee (V)'),
  passive: t('被動', 'Passive'),
}
/** 圖示角落的短標：只標實體按鍵，主要／次要攻擊和被動看下面的說明 */
const KEY_SHORT: Partial<Record<AbilityKey, string>> = { ability1: 'Shift', ability2: 'E', ultimate: 'Q', crouch: 'Ctrl', melee: 'V' }
/** 排序：被動 → 主要、次要攻擊 → 技能 1 → 技能 2 → 蹲下、近戰（例如火爆鋼球的 Ctrl）→ 大招 */
const KEY_ORDER: AbilityKey[] = ['passive', 'primary', 'secondary', 'ability1', 'ability2', 'crouch', 'melee', 'ultimate']
// 不知道按鍵的技能（例如 Doctrine 的兩個技能）放在大招前面
const rank = (a: Ability) => (a.key ? KEY_ORDER.indexOf(a.key) : KEY_ORDER.indexOf('ultimate') - 0.5)
/** 從 Wiki 補的技能圖存在網站裡（相對路徑），官網的是完整網址 */
const iconSrc = (u: string) => (/^https?:/.test(u) ? u : `${import.meta.env.BASE_URL}${u}`)

type Group = AbilityForm | 'shared'
const FORM_ORDER: Group[] = ['mech', 'pilot', 'omnic', 'nemesis', 'shared']
const FORM_LABEL: Record<Group, string> = {
  mech: t('機甲型態', 'Mech'),
  pilot: t('人形態', 'Pilot'),
  omnic: t('智械形態', 'Omnic Form'),
  nemesis: t('復仇形態', 'Nemesis Form'),
  shared: t('共用', 'Both forms'),
}

/** 英雄技能：一排圖示（有兩種型態的英雄分組），點哪個就在下面顯示名稱、按鍵、冷卻和說明 */
export default function AbilityTabs({ list }: { list: Ability[] }) {
  const groups = useMemo(() => {
    const sorted = list.map((a, i) => ({ a, i })).sort((x, y) => rank(x.a) - rank(y.a) || x.i - y.i).map((x) => x.a)
    const raw = sorted.some((a) => a.form)
      ? FORM_ORDER.map((form) => ({ form: form as Group | null, items: sorted.filter((a) => (a.form ?? 'shared') === form) })).filter((g) => g.items.length)
      : [{ form: null as Group | null, items: sorted }]
    // 每組第一個在整排裡的位置，給選取用
    return raw.map((g, k) => ({ ...g, start: raw.slice(0, k).reduce((sum, x) => sum + x.items.length, 0) }))
  }, [list])
  const flat = groups.flatMap((g) => g.items)
  const [sel, setSel] = useState(0)
  const a = flat[Math.min(sel, flat.length - 1)]
  // 大招已經有「大招」標籤，不再重複寫按鍵
  const meta = [a.key && !a.ult && KEY_LABEL[a.key], a.cd && t(`冷卻 ${a.cd} 秒`, `${a.cd}s cooldown`)].filter(Boolean)
  return (
    <>
      <div className="ability-icons" role="tablist" aria-label={t('技能', 'Abilities')}>
        {groups.map((g) => (
          <div key={g.form ?? 'all'} className="ability-group">
            {g.form && <span className="ability-form">{FORM_LABEL[g.form]}</span>}
            <div className="ability-row">
              {g.items.map((x, j) => {
                const i = g.start + j
                return (
                  <button
                    key={x.name}
                    type="button"
                    role="tab"
                    aria-selected={i === sel}
                    className={`ability-icon${x.ult ? ' is-ult' : ''}${i === sel ? ' on' : ''}`}
                    title={x.key ? `${x.name}（${KEY_LABEL[x.key]}）` : x.name}
                    onClick={() => setSel(i)}
                  >
                    <img src={iconSrc(x.icon)} alt={x.name} loading="lazy" />
                    {x.key && KEY_SHORT[x.key] && <span className="ability-key">{KEY_SHORT[x.key]}</span>}
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="ability-info" role="tabpanel">
        <span className="ability-name">
          {a.name}
          {a.ult && <span className="ult-tag">{t('大招', 'Ultimate')}</span>}
          {meta.map((m) => (
            <span key={String(m)} className="ability-chip">{m}</span>
          ))}
        </span>
        <p>{a.desc}</p>
      </div>
    </>
  )
}
