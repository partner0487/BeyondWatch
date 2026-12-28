import { useState, type ReactNode } from 'react'
import { ROLE_LABEL, ROLE_ORDER } from '../data/labels.ts'
import type { Hero } from '../data/stats.ts'
import RoleIcon from './RoleIcon.tsx'
import './HeroGrid.css'
import { t } from '../lib/i18n.ts'

type Props = {
  heroes: Hero[]
  /** 清單上方的說明文字 */
  hint: ReactNode
  pressed: (h: Hero) => boolean
  onPick: (h: Hero) => void
  /** 額外的 class（例如標示在哪一隊） */
  classFor?: (h: Hero) => string
  /** 回傳不能點的原因；null = 可以點 */
  disabledReason?: (h: Hero) => string | null
}

/** 依角色分組的英雄頭像清單，附搜尋 */
export default function HeroGrid({ heroes, hint, pressed, onPick, classFor, disabledReason }: Props) {
  const [search, setSearch] = useState('')
  const q = search.trim().toLowerCase()
  return (
    <div className="palette">
      <div className="palette-head">
        <p>{hint}</p>
        <input
          className="search"
          type="search"
          placeholder={t('搜尋英雄', 'Search heroes')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label={t('搜尋英雄', 'Search heroes')}
        />
      </div>
      {ROLE_ORDER.map((r) => (
        <div key={r} className="palette-role">
          <h3 className={`role-${r}`}>
            <RoleIcon role={r} size={16} />
            {ROLE_LABEL[r]}
          </h3>
          <div className="palette-grid">
            {heroes
              .filter((h) => h.role === r)
              .filter((h) => !q || h.name.toLowerCase().includes(q) || h.nameEn.toLowerCase().includes(q))
              .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'))
              .map((h) => {
                const on = pressed(h)
                const why = disabledReason?.(h) ?? null
                return (
                  <button
                    key={h.id}
                    className={`hero-pick${on ? ' selected' : ''} ${classFor?.(h) ?? ''}`}
                    disabled={why != null}
                    aria-pressed={on}
                    title={why ?? h.name}
                    onClick={() => onPick(h)}
                  >
                    <img src={h.portrait} alt="" loading="lazy" />
                    <span>{h.name}</span>
                  </button>
                )
              })}
          </div>
        </div>
      ))}
    </div>
  )
}
