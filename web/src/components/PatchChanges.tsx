import { useMemo } from 'react'
import { ROLE_LABEL } from '../data/labels.ts'
import type { PatchItem } from '../data/stats.ts'
import { itemDir, laterKey, patchDate, patchKind, statKey, VERDICT_LABEL, type HeroChanges, type Verdict } from '../lib/patches.ts'
import RoleIcon from './RoleIcon.tsx'
import './PatchChanges.css'
import { isEn, t } from '../lib/i18n.ts'

/** later：這些數值後來又被調整（key 見 laterKey）→ 劃掉並標出日期 */
function Items({ items, ability, later }: { items: PatchItem[]; ability: string; later: Record<string, string> }) {
  return (
    <ul className="pc-items">
      {items.map((it, i) => {
        const k = statKey(it.t)
        const re = k ? later[laterKey(ability, k)] : undefined
        const dir = itemDir(it.t)
        return (
        <li key={i} className={re ? 'superseded' : undefined}>
          <span className={`pc-dir ${dir > 0 ? 'up' : dir < 0 ? 'down' : ''}`} title={dir > 0 ? t('有利（自動判斷）', 'Favorable (auto-detected)') : dir < 0 ? t('不利（自動判斷）', 'Unfavorable (auto-detected)') : undefined}>
            {dir > 0 ? '▲' : dir < 0 ? '▼' : '•'}
          </span>
          <span className="pc-t">{it.t}</span>
          {re && <span className="pc-later">{t(`${re} 又調整`, `changed again ${re}`)}</span>}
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

/** 一隻英雄這個版本的每一次改動（依更新先後） */
export function ChangeEntries({ h }: { h: HeroChanges }) {
  return (
    <>
      {h.entries.map(({ patch, change, later, verdict }) => (
        <section key={patch.id + change.group} className="pc-entry">
          <div className="pc-patch">
            <span className={`pc-kind ${patch.season ? 'season' : 'hotfix'}`}>{patchKind(patch)}</span>
            <a href={patch.url} target="_blank" rel="noreferrer" title={patch.title} onClick={(e) => e.stopPropagation()}>
              {patchDate(patch)}
            </a>
            {h.entries.length > 1 && <span className={`pc-verdict small v-${verdict}`}>{VERDICT_LABEL[verdict]}</span>}
            {!change.mode && <span className="pc-tag">{change.group}</span>}
            {patch.lang === 'en' && !isEn && <span className="pc-tag" title="官方繁中還沒翻譯，翻好後會自動換成中文">英文原文</span>}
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
    </>
  )
}

const ORDER: Verdict[] = ['buff', 'nerf', 'adjust']

/** 英雄數據的「改動」：依整個版本合起來是增強、削弱、調整分三區，每隻英雄一張卡，依更新先後列出改動 */
export default function PatchChanges({ list }: { list: HeroChanges[] }) {
  const groups = useMemo(() => {
    const sorted = [...list].sort((a, b) => b.last.localeCompare(a.last) || a.name.localeCompare(b.name, 'zh-Hant'))
    return ORDER.map((v) => [v, sorted.filter((h) => h.verdict === v)] as const).filter(([, hs]) => hs.length)
  }, [list])
  if (!groups.length) return <p className="state muted">{t('這個版本沒有符合的英雄改動。', 'No matching hero changes this season.')}</p>
  return (
    <>
      {groups.map(([v, heroes]) => (
        <section key={v} className={`pc-group v-${v}`}>
          <h2 className="pc-group-title">
            {VERDICT_LABEL[v]}
            <small>{heroes.length}</small>
          </h2>
          <div className="pc-list">
            {heroes.map((h) => (
              <article key={h.key} className={`pc-card v-${h.verdict}`}>
                <header className="pc-head">
                  <img src={h.icon} alt="" width="44" height="44" loading="lazy" style={{ background: h.hero?.color }} />
                  <div>
                    <strong>
                      {h.name}
                      <span className={`pc-verdict v-${h.verdict}`}>{VERDICT_LABEL[h.verdict]}</span>
                    </strong>
                    {h.hero && (
                      <span className={`pc-role role-${h.hero.role}`}>
                        <RoleIcon role={h.hero.role} size={13} ring={false} />
                        {ROLE_LABEL[h.hero.role]}
                      </span>
                    )}
                  </div>
                </header>
                <ChangeEntries h={h} />
              </article>
            ))}
          </div>
        </section>
      ))}
    </>
  )
}
