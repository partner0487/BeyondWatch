import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { useSearchParams } from 'react-router'
import { REGION_LABEL, ROLE_LABEL, ROLE_ORDER, TIER_LABEL } from '../data/labels.ts'
import {
  loadMeta,
  loadRelations,
  loadStats,
  type Hero,
  type HeroStat,
  type Meta,
  type Query,
  type Relations,
  type Role,
} from '../data/stats.ts'
import { indexRelations, recommend, ROLE_SLOTS, type Reason, type Recommendation } from '../lib/recommend.ts'
import './Draft.css'

type Team = 'ally' | 'enemy'
type MyRole = Role | 'auto'
const TEAM_LABEL: Record<Team, string> = { ally: '我方', enemy: '敵方' }
const DEFAULTS = { region: 'Asia', tier: 'All', map: '', role: 'auto' }

const list = (v: string | null) => (v ? v.split(',').filter(Boolean) : [])

export default function Draft() {
  const [params, setParams] = useSearchParams()
  const [meta, setMeta] = useState<Meta | null>(null)
  const [rel, setRel] = useState<Relations | null>(null)
  const [loaded, setLoaded] = useState<{ key: string; data: Record<string, HeroStat> | null } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [active, setActive] = useState<Team>('enemy')
  const [search, setSearch] = useState('')

  const heroById = useMemo(() => new Map(meta?.heroes.map((h) => [h.id, h]) ?? []), [meta])
  const valid = (ids: string[]) => (meta ? ids.filter((id) => heroById.has(id)) : ids)
  const allies = valid(list(params.get('a')))
  const enemies = valid(list(params.get('e')))
  const region = (Object.keys(REGION_LABEL).includes(params.get('region') ?? '') ? params.get('region') : DEFAULTS.region) as Query['region']
  const tier = Object.keys(TIER_LABEL).includes(params.get('tier') ?? '') ? params.get('tier')! : DEFAULTS.tier
  const map = meta?.maps.some((m) => m.id === params.get('map')) ? params.get('map')! : ''
  const myRoleParam = params.get('role')
  const myRole: MyRole = myRoleParam && (ROLE_ORDER as string[]).includes(myRoleParam) ? (myRoleParam as Role) : 'auto'

  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(window.location.search)
    for (const [k, v] of Object.entries(patch)) {
      if (v === '' || v === DEFAULTS[k as keyof typeof DEFAULTS]) next.delete(k)
      else next.set(k, v)
    }
    setParams(next, { replace: true })
  }

  useEffect(() => {
    Promise.all([loadMeta(), loadRelations()]).then(
      ([m, r]) => {
        setMeta(m)
        setRel(r)
      },
      (e: Error) => setError(e.message),
    )
  }, [])

  // 勝率：選了地圖用「所有階級 × 該地圖」，否則用「該階級 × 所有地圖」
  const statsKey = `${region}|${map ? 'All' : tier}|${map || 'all-maps'}`
  const stats = loaded?.key === statsKey ? loaded.data : undefined
  useEffect(() => {
    let alive = true
    const [r, t, m] = statsKey.split('|')
    loadStats({ input: 'PC', mode: 'comp', region: r as Query['region'], tier: t, map: m }).then(
      (data) => alive && setLoaded({ key: statsKey, data }),
      (e: Error) => alive && setError(e.message),
    )
    return () => {
      alive = false
    }
  }, [statsKey])

  const idx = useMemo(() => (rel ? indexRelations(rel) : null), [rel])

  // ---- 角色佇列 ----
  const roleOf = (id: string) => heroById.get(id)?.role
  const count = (ids: string[], r: Role) => ids.filter((id) => roleOf(id) === r).length
  /** 自己玩的角色：手動選的，或隊友 4 人選滿時剩下的那個位置 */
  const inferred = allies.length === 4 ? ROLE_ORDER.find((r) => count(allies, r) < ROLE_SLOTS[r]) ?? null : null
  const effectiveRole: Role | null = myRole !== 'auto' ? myRole : inferred
  const capacity = (team: Team, r: Role) =>
    team === 'enemy' ? ROLE_SLOTS[r] : ROLE_SLOTS[r] - (myRole !== 'auto' && myRole === r ? 1 : 0)
  const teamIds = (t: Team) => (t === 'ally' ? allies : enemies)
  const canAdd = (t: Team, h: Hero) => {
    const ids = teamIds(t)
    if (ids.includes(h.id)) return true // 已在隊上 → 點了是移除
    if (t === 'ally' && ids.length >= 4) return false
    return count(ids, h.role) < capacity(t, h.role)
  }
  const toggle = (t: Team, id: string) => {
    const ids = teamIds(t)
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]
    set({ [t === 'ally' ? 'a' : 'e']: next.join(',') })
  }
  const setMyRole = (r: MyRole) => {
    // 換成某角色時，隊友該角色若已滿，移除最後一位，讓出位置
    if (r !== 'auto' && count(allies, r) > ROLE_SLOTS[r] - 1) {
      const drop = [...allies].reverse().find((id) => roleOf(id) === r)
      set({ role: r, a: allies.filter((id) => id !== drop).join(',') })
    } else set({ role: r })
  }

  // ---- 推薦 ----
  // 只有 55 隻英雄，每次重算即可
  const recs: Recommendation[] =
    meta && idx && stats !== undefined
      ? recommend({ heroes: meta.heroes, idx, stats, allies, enemies, map: map || null, role: effectiveRole })
      : []

  const byRole = (r: Role) => recs.filter((x) => x.hero.role === r)

  if (error) return <p className="state error">讀取資料失敗：{error}</p>
  if (!meta || !rel) return <p className="state muted">載入中…</p>

  const q = search.trim().toLowerCase()
  const mapName = meta.maps.find((m) => m.id === map)?.name
  const statsLabel = map ? `${mapName}，所有階級` : `${TIER_LABEL[tier]}，所有地圖`

  return (
    <section className="draft">
      <header>
        <h1>陣容推薦</h1>
        <p className="muted">選好雙方英雄和地圖，依克制、配合、地圖與官方勝率推薦你該玩誰。</p>
      </header>

      <div className="filters draft-filters">
        <label className="field">
          <span>地圖</span>
          <select value={map} onChange={(e) => set({ map: e.target.value })}>
            <option value="">不指定</option>
            {groupMaps(meta).map(([mode, maps]) => (
              <optgroup key={mode} label={mode}>
                {maps.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="field">
          <span>地區</span>
          <select value={region} onChange={(e) => set({ region: e.target.value })}>
            {Object.entries(REGION_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>階級</span>
          <select value={map ? 'All' : tier} disabled={!!map} onChange={(e) => set({ tier: e.target.value })} title={map ? '選了地圖時，勝率使用該地圖所有階級的數據' : undefined}>
            {Object.entries(TIER_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <div className="field">
          <span id="my-role">我要玩</span>
          <div className="seg" role="radiogroup" aria-labelledby="my-role">
            {(['auto', ...ROLE_ORDER] as MyRole[]).map((r) => (
              <button key={r} role="radio" aria-checked={myRole === r} onClick={() => setMyRole(r)}>
                {r === 'auto' ? '不限' : ROLE_LABEL[r]}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="teams">
        {(['ally', 'enemy'] as Team[]).map((t) => (
          <div
            key={t}
            className={`team team-${t}${active === t ? ' is-active' : ''}`}
            onClick={() => setActive(t)}
          >
            <div className="team-head">
              <button className="team-pick" aria-pressed={active === t} onClick={() => setActive(t)}>
                {active === t ? `正在選${TEAM_LABEL[t]}` : `改選${TEAM_LABEL[t]}`}
              </button>
              <h2>{TEAM_LABEL[t]}</h2>
              {t === 'ally' && !effectiveRole && <span className="team-hint muted">你在其中一個空位</span>}
              {teamIds(t).length > 0 && (
                <button
                  className="link"
                  onClick={(e) => {
                    e.stopPropagation()
                    set({ [t === 'ally' ? 'a' : 'e']: '' })
                  }}
                >
                  清空
                </button>
              )}
            </div>
            <div className="slots">
              {ROLE_ORDER.flatMap((r) => {
                const ids = teamIds(t).filter((id) => roleOf(id) === r)
                const n = ROLE_SLOTS[r]
                const meSlot = t === 'ally' && effectiveRole === r
                return Array.from({ length: n }, (_, i) => {
                  if (meSlot && i === n - 1) {
                    const ghost = recs.find((x) => x.hero.role === r)?.hero
                    return <MeSlot key={`${r}-me`} role={r} ghost={ghost} />
                  }
                  const id = ids[i]
                  const h = id ? heroById.get(id) : undefined
                  return h ? (
                    <button
                      key={id}
                      className="slot filled"
                      style={{ '--hero': h.color } as CSSProperties}
                      onClick={(e) => {
                        e.stopPropagation()
                        toggle(t, id)
                      }}
                      title={`移除 ${h.name}`}
                    >
                      <img src={h.portrait} alt="" />
                      <span>{h.name}</span>
                    </button>
                  ) : (
                    <div key={`${r}-${i}`} className={`slot empty role-${r}`}>
                      <RoleIcon role={r} />
                      <span>{ROLE_LABEL[r]}</span>
                    </div>
                  )
                })
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="palette">
        <div className="palette-head">
          <p>
            點英雄加入<strong className={`team-word team-${active}`}>{TEAM_LABEL[active]}</strong>，再點一次移除
          </p>
          <input
            className="search"
            type="search"
            placeholder="搜尋英雄"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="搜尋英雄"
          />
        </div>
        {ROLE_ORDER.map((r) => (
          <div key={r} className="palette-role">
            <h3 className={`role-${r}`}>{ROLE_LABEL[r]}</h3>
            <div className="palette-grid">
              {meta.heroes
                .filter((h) => h.role === r)
                .filter((h) => !q || h.name.toLowerCase().includes(q) || h.nameEn.toLowerCase().includes(q))
                .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'))
                .map((h) => {
                  const inAlly = allies.includes(h.id)
                  const inEnemy = enemies.includes(h.id)
                  const selected = active === 'ally' ? inAlly : inEnemy
                  const ok = canAdd(active, h)
                  return (
                    <button
                      key={h.id}
                      className={`pick${selected ? ' selected' : ''}${inAlly ? ' in-ally' : ''}${inEnemy ? ' in-enemy' : ''}`}
                      disabled={!ok}
                      aria-pressed={selected}
                      title={ok ? h.name : `${TEAM_LABEL[active]}的${ROLE_LABEL[r]}已滿`}
                      onClick={() => toggle(active, h.id)}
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

      <div className="results">
        <div className="results-head">
          <h2>{effectiveRole ? `推薦你玩的${ROLE_LABEL[effectiveRole]}` : '推薦英雄'}</h2>
          <p className="muted">
            勝率：{REGION_LABEL[region]}競技，{statsLabel}
            {!effectiveRole && '　‧　選「我要玩」或排滿 4 位隊友，就只看你那個位置'}
          </p>
        </div>
        {stats === undefined ? (
          <p className="state muted">計算中…</p>
        ) : effectiveRole ? (
          <ol className="rec-list">
            {recs.slice(0, 8).map((r, i) => (
              <RecCard key={r.hero.id} rec={r} rank={i + 1} heroById={heroById} mapName={mapName} />
            ))}
          </ol>
        ) : (
          <div className="rec-columns">
            {ROLE_ORDER.map((role) => (
              <div key={role}>
                <h3 className={`role-${role}`}>{ROLE_LABEL[role]}</h3>
                <ol className="rec-list">
                  {byRole(role)
                    .slice(0, 4)
                    .map((r, i) => (
                      <RecCard key={r.hero.id} rec={r} rank={i + 1} heroById={heroById} mapName={mapName} compact />
                    ))}
                </ol>
              </div>
            ))}
          </div>
        )}
      </div>

      <p className="credit muted">
        克制、配合與地圖推薦資料由{' '}
        <a href={rel.source.repo} target="_blank" rel="noreferrer">
          cyrus123456 / Overwatch-2-Hero-Counters
        </a>{' '}
        整理，經作者同意使用，謝謝！勝率為官方統計。
      </p>
    </section>
  )
}

function groupMaps(meta: Meta) {
  const g = new Map<string, Meta['maps']>()
  for (const m of meta.maps) g.set(m.modeName, [...(g.get(m.modeName) ?? []), m])
  return [...g]
}

function MeSlot({ role, ghost }: { role: Role | null; ghost?: Hero }) {
  return (
    <div className={`slot me${role ? ` role-${role}` : ''}`} title={ghost ? `目前最推薦：${ghost.name}` : undefined}>
      {ghost ? <img src={ghost.portrait} alt="" /> : <RoleIcon role={role} />}
      <span>你{ghost ? `：${ghost.name}？` : ''}</span>
    </div>
  )
}

function RoleIcon({ role }: { role: Role | null }) {
  return <i className={`role-icon role-${role ?? 'any'}`} aria-hidden="true" />
}

const fmtPts = (p: number) => `${p >= 0 ? '+' : '−'}${Math.abs(p).toFixed(1)}`

function RecCard({
  rec,
  rank,
  heroById,
  mapName,
  compact,
}: {
  rec: Recommendation
  rank: number
  heroById: Map<string, Hero>
  mapName?: string
  compact?: boolean
}) {
  const [open, setOpen] = useState(false)
  const shown = open ? rec.reasons : rec.reasons.slice(0, compact ? 2 : 4)
  const more = rec.reasons.length - shown.length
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
        {(more > 0 || open) && rec.reasons.length > (compact ? 2 : 4) && (
          <button className="link" onClick={() => setOpen(!open)}>
            {open ? '收合' : `還有 ${more} 條原因`}
          </button>
        )}
      </div>
    </li>
  )
}

function ReasonLine({ r, heroById, mapName }: { r: Reason; heroById: Map<string, Hero>; mapName?: string }) {
  const who = r.hero ? heroById.get(r.hero)?.name ?? r.hero : ''
  const head =
    r.kind === 'counter'
      ? `克制 ${who}`
      : r.kind === 'countered'
        ? `被 ${who} 克制`
        : r.kind === 'synergy'
          ? `和 ${who} 配合`
          : r.kind === 'map'
            ? `${mapName ?? '地圖'}推薦`
            : `官方勝率 ${r.text}`
  return (
    <li className={`reason ${r.kind}`}>
      <span className="pts">{fmtPts(r.points)}</span>
      <span>
        <b>{head}</b>
        {r.kind !== 'winrate' && r.text && <>：{r.text}</>}
      </span>
    </li>
  )
}
