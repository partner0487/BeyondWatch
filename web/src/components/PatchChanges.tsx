import { useMemo, type CSSProperties } from 'react'
import { ROLE_LABEL } from '../data/labels.ts'
import type { PatchItem } from '../data/stats.ts'
import { laterKey, patchDate, patchKind, statKey, type HeroChanges } from '../lib/patches.ts'
import RoleIcon from './RoleIcon.tsx'
import './PatchChanges.css'

/** later：這些數值後來又被調整（key 見 laterKey）→ 劃掉並標出日期 */
function Items({ items, ability, later }: { items: PatchItem[]; ability: string; later: Record<string, string> }) {
  return (
    <ul className="pc-items">
      {items.map((it, i) => {
        const k = statKey(it.t)
        const re = k ? later[laterKey(ability, k)] : undefined
        return (
        <li key={i} className={re ? 'superseded' : undefined}>
          <span className="pc-t">{it.t}</span>
          {re && <span className="pc-later">{re} 又調整</span>}
          {it.sub && (
            <ul>
              {it.sub.map((s, j) => (
                <li key={j}>{s}</li>
              ))}
            </ul>
          )}
        </li>
        )
      })}
    </ul>
  )
}

/** 英雄數據的「改動」：每隻英雄一張卡，依更新先後列出這個版本的改動 */
export default function PatchChanges({ list }: { list: HeroChanges[] }) {
  const sorted = useMemo(() => [...list].sort((a, b) => b.last.localeCompare(a.last) || a.name.localeCompare(b.name, 'zh-Hant')), [list])
  if (!sorted.length) return <p className="state muted">這個版本沒有符合的英雄改動。</p>
  return (
    <div className="pc-list">
      {sorted.map((h) => (
        <article key={h.key} className="pc-card" style={{ '--hero': h.hero?.color } as CSSProperties}>
          <header className="pc-head">
            <img src={h.icon} alt="" width="44" height="44" loading="lazy" />
            <div>
              <strong>{h.name}</strong>
              {h.hero && (
                <span className={`pc-role role-${h.hero.role}`}>
                  <RoleIcon role={h.hero.role} size={13} ring={false} />
                  {ROLE_LABEL[h.hero.role]}
                </span>
              )}
            </div>
          </header>
          {h.entries.map(({ patch, change, later }) => (
            <section key={patch.id + change.group} className="pc-entry">
              <div className="pc-patch">
                <span className={`pc-kind ${patch.season ? 'season' : 'hotfix'}`}>{patchKind(patch)}</span>
                <a href={patch.url} target="_blank" rel="noreferrer" title={patch.title}>
                  {patchDate(patch)}
                </a>
                {!change.mode && <span className="pc-tag">{change.group}</span>}
                {patch.lang === 'en' && <span className="pc-tag" title="官方繁中還沒翻譯，翻好後會自動換成中文">英文原文</span>}
              </div>
              {change.general.length > 0 && <Items items={change.general} ability="" later={later} />}
              {change.abilities.map((a) => (
                <div key={a.name} className="pc-ability">
                  <div className="pc-ab-name">
                    {a.icon && <img src={a.icon} alt="" width="22" height="22" loading="lazy" />}
                    {a.name}
                  </div>
                  <Items items={a.items} ability={a.name} later={later} />
                </div>
              ))}
              {change.dev && <p className="pc-dev">{change.dev}</p>}
            </section>
          ))}
        </article>
      ))}
    </div>
  )
}
