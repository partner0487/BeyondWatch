import { Fragment, useEffect, useMemo, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { useSearchParams } from 'react-router'
import { INPUT_LABEL, MODE_LABEL, opTierKey, REGION_LABEL, ROLE_LABEL, ROLE_ORDER, SUBROLE_LABEL, TIER_LABEL, tierForLowest } from '../data/labels.ts'
import { RankRange } from '../components/RankRange.tsx'
import { useAutoTier } from '../lib/vision.ts'
import { loadAbilities, loadMeta, loadOverpicker, loadPatches, loadPerks, loadStats, type Abilities, type Hero, type HeroStat, type Meta, type Overpicker, type Patches, type Perks, type Query, type Tier } from '../data/stats.ts'
import PatchChanges, { ChangeEntries } from '../components/PatchChanges.tsx'
import { heroChanges, VERDICT_LABEL, type PatchMode } from '../lib/patches.ts'
import PerkPicks from '../components/PerkPicks.tsx'
import RoleIcon from '../components/RoleIcon.tsx'
import './Heroes.css'
import { isEn, LANG, t } from '../lib/i18n.ts'

type SortKey = 'name' | 'tier' | 'win' | 'pick' | 'ban'

const TIER_RANK: Record<Tier, number> = { S: 5, A: 4, B: 3, C: 2, D: 1 }
const DEFAULTS = {
  mode: 'comp',
  input: 'PC',
  region: 'Asia',
  tier: 'All',
  map: 'all-maps',
  role: 'all',
  sort: 'tier',
  dir: 'desc',
  /** stats＝數據表、changes＝這個版本的改動 */
  view: 'stats',
  /** 改動看 5v5 還是 6v6 */
  pm: '5v5',
} as const
type Param = keyof typeof DEFAULTS

const ALLOWED: Partial<Record<Param, readonly string[]>> = {
  mode: Object.keys(MODE_LABEL),
  input: Object.keys(INPUT_LABEL),
  region: Object.keys(REGION_LABEL),
  tier: Object.keys(TIER_LABEL),
  role: ['all', ...ROLE_ORDER],
  sort: ['name', 'tier', 'win', 'pick', 'ban'],
  dir: ['asc', 'desc'],
  view: ['stats', 'changes'],
  pm: ['5v5', '6v6'],
}

type Row = { hero: Hero; tier: number | null; win: number | null; pick: number | null; ban: number | null }

export default function Heroes() {
  const [params, setParams] = useSearchParams()
  const [meta, setMeta] = useState<Meta | null>(null)
  const [op, setOp] = useState<Overpicker | null>(null)
  const [loaded, setLoaded] = useState<{ key: string; data: Record<string, HeroStat> | null } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [perks, setPerks] = useState<Perks | null>(null)
  const [abilities, setAbilities] = useState<Abilities | null>(null)
  const [patches, setPatches] = useState<Patches | null>(null)
  /** 點開看威能的英雄 */
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const toggleOpen = (id: string) =>
    setOpened((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })

  /** 網址參數 → 篩選條件（不合法的值退回預設） */
  const get = (k: Param): string => {
    const v = params.get(k)
    if (v == null) return DEFAULTS[k]
    if (k === 'map') return v === 'all-maps' || meta?.maps.some((m) => m.id === v) || !meta ? v : DEFAULTS.map
    return ALLOWED[k]?.includes(v) ? v : DEFAULTS[k]
  }
  const f = {
    mode: get('mode') as Query['mode'],
    input: get('input') as Query['input'],
    region: get('region') as Query['region'],
    tier: get('tier'),
    map: get('map'),
    role: get('role'),
    // 快速對戰沒有禁用率欄位
    sort: (get('mode') === 'qp' && get('sort') === 'ban' ? 'win' : get('sort')) as SortKey,
    dir: get('dir') as 'asc' | 'desc',
    view: get('view') as 'stats' | 'changes',
    pm: get('pm') as PatchMode,
  }
  const isComp = f.mode === 'comp'

  const set = (patch: Partial<Record<Param, string>>) => {
    // 官方只有「各階級 × 全部地圖」與「所有階級 × 單一地圖」：選了一邊，另一邊回到全部
    if (patch.tier && patch.tier !== 'All') patch.map = 'all-maps'
    if (patch.map && patch.map !== 'all-maps') patch.tier = 'All'
    // 以網址列當下的值為底（連續快速操作時，元件還沒重新渲染，params 可能是舊的）
    const next = new URLSearchParams(window.location.search)
    for (const [k, v] of Object.entries(patch)) {
      if (v === DEFAULTS[k as Param]) next.delete(k)
      else next.set(k, v)
    }
    setParams(next, { replace: true })
  }

  // 桌面版：認出這場的牌位範圍 → 自動切到競技、「最低牌位+」
  const rankMatch = useAutoTier('heroes', tierForLowest, (t) => set({ mode: 'comp', tier: t }))
  const autoTier = rankMatch?.rankLow ? tierForLowest(rankMatch.rankLow) : null

  useEffect(() => {
    loadMeta().then(setMeta, (e: Error) => setError(e.message))
    // 分級是附加資訊：讀不到就不顯示那一欄
    loadOverpicker().then(setOp, () => {})
    // 威能也是附加資訊：讀不到就不能點開
    loadPerks().then(setPerks, () => {})
    loadAbilities().then(setAbilities, () => {})
    // 這個版本的改動：讀不到就不顯示「改動」
    loadPatches().then(setPatches, () => {})
  }, [])

  // 條件變了而新數據還沒回來時，stats 是 undefined（顯示載入中）
  const statsKey = [f.input, f.mode, f.region, f.tier, f.map].join('|')
  const stats = loaded?.key === statsKey ? loaded.data : undefined
  useEffect(() => {
    let alive = true
    const [input, mode, region, tier, map] = statsKey.split('|') as [Query['input'], Query['mode'], Query['region'], string, string]
    loadStats({ input, mode, region, tier, map }).then(
      (data) => alive && setLoaded({ key: statsKey, data }),
      (e: Error) => alive && setError(e.message),
    )
    return () => {
      alive = false
    }
  }, [statsKey])

  /** Overpicker 分級：選了階級就用該階級的，否則用 Overpicker 自評 */
  const tiers = useMemo(() => (op ? (op.tiers[opTierKey(f.tier)] ?? op.tiers.All) : null), [op, f.tier])
  const rows = useMemo<Row[]>(() => {
    if (!meta || !stats) return []
    const q = search.trim().toLowerCase()
    const list = meta.heroes
      .filter((h) => f.role === 'all' || h.role === f.role)
      .filter((h) => !q || h.name.toLowerCase().includes(q) || h.nameEn.toLowerCase().includes(q))
      .map((hero) => {
        const s = stats[hero.id]
        const t = tiers?.[hero.id]
        return { hero, tier: t ? TIER_RANK[t] : null, win: s?.[0] ?? null, pick: s?.[1] ?? null, ban: s?.[2] ?? null }
      })
    const sign = f.dir === 'asc' ? 1 : -1
    // 分級還沒載入（或讀不到）時先依勝率排
    const sort = f.sort === 'tier' && !tiers ? 'win' : f.sort
    const val = (r: Row) => (sort === 'name' ? null : r[sort])
    return list.sort((a, b) => {
      if (sort === 'name') return sign * a.hero.name.localeCompare(b.hero.name, 'zh-Hant')
      const va = val(a)
      const vb = val(b)
      if (va == null && vb == null) return 0
      if (va == null) return 1 // 沒資料永遠排最後
      if (vb == null) return -1
      // 同分級再依勝率排
      const tie = sort === 'tier' ? (b.win ?? 0) - (a.win ?? 0) : 0
      return sign * (va - vb) || tie || a.hero.nameEn.localeCompare(b.hero.nameEn)
    })
  }, [meta, stats, tiers, search, f.role, f.sort, f.dir])

  const maxPick = Math.max(1, ...rows.map((r) => r.pick ?? 0))
  const maxBan = Math.max(1, ...rows.map((r) => r.ban ?? 0))

  const toggleSort = (k: SortKey) => {
    if (f.sort === k) set({ dir: f.dir === 'desc' ? 'asc' : 'desc' })
    else set({ sort: k, dir: k === 'name' ? 'asc' : 'desc' })
  }
  const ariaSort = (k: SortKey) => (f.sort === k ? (f.dir === 'asc' ? 'ascending' : 'descending') : undefined)

  const mapGroups = useMemo(() => {
    const g = new Map<string, Meta['maps']>()
    for (const m of meta?.maps ?? []) g.set(m.modeName, [...(g.get(m.modeName) ?? []), m])
    return [...g]
  }, [meta])

  const heroById = useMemo(() => new Map(meta?.heroes.map((h) => [h.id, h]) ?? []), [meta])
  const changes = useMemo(() => (patches ? heroChanges(patches, f.pm, heroById) : []), [patches, f.pm, heroById])
  /** 數據表上標「改動」的英雄（數據是 5v5 的） */
  // 表格是 5v5 數據：展開時列出這隻英雄這個版本的 5v5 改動
  const changedBy = useMemo(
    () => new Map(patches ? heroChanges(patches, '5v5', heroById).flatMap((h) => (h.hero ? [[h.hero.id, h] as const] : [])) : []),
    [patches, heroById],
  )
  const shownChanges = useMemo(() => {
    const q = search.trim().toLowerCase()
    return changes.filter((c) => !q || c.name.toLowerCase().includes(q) || (c.hero?.nameEn.toLowerCase().includes(q) ?? false))
  }, [changes, search])
  const season = patches?.patches.find((p) => p.season)?.season
  const showChanges = f.view === 'changes' && Boolean(patches)

  const roleCount = (r: string) => meta?.heroes.filter((h) => r === 'all' || h.role === r).length ?? 0

  return (
    <section className="heroes">
      <header className="heroes-head">
        <div>
          <h1>{t('英雄數據', 'Hero Stats')}</h1>
          <p className="muted">
            {t('官方統計的勝率、選用率、禁用率', 'Official win, pick and ban rates')}
            {perks && (
              <>
                {t('；點英雄看技能和推薦威能（', '; click a hero for abilities and recommended perks (')}
                <a href={t('https://owperks.com/zh-TW', 'https://owperks.com/en')} target="_blank" rel="noreferrer">
                  OWPerks
                </a>
                {t(' 社群投票）', ' community votes)')}
              </>
            )}
            {meta && <> ‧ {t('更新於', 'Updated')} {new Date(meta.updatedAt).toLocaleString(LANG, { dateStyle: 'medium', timeStyle: 'short' })}</>}
          </p>
        </div>
      </header>

      {!showChanges && (
      <>
      <div className="filters">
        <Seg label={t('模式', 'Mode')} value={f.mode} options={MODE_LABEL} onChange={(v) => set({ mode: v })} />
        <Seg label={t('裝置', 'Input')} value={f.input} options={INPUT_LABEL} onChange={(v) => set({ input: v })} />
        <Seg label={t('地區', 'Region')} value={f.region} options={REGION_LABEL} onChange={(v) => set({ region: v })} />
        {isComp && (
          <label className="field">
            <span>{t('階級', 'Rank')}</span>
            <select value={f.tier} onChange={(e) => set({ tier: e.target.value })}>
              {Object.entries(TIER_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          <span>{t('地圖', 'Map')}</span>
          <select value={f.map} onChange={(e) => set({ map: e.target.value })}>
            <option value="all-maps">{t('所有地圖', 'All Maps')}</option>
            {mapGroups.map(([mode, maps]) => (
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
      </div>
      {isComp && (
        <p className="filters-note muted">
          {t(
            '官方的階級與地圖只能擇一細分：選了特定階級就是全部地圖，選了特定地圖就是所有階級。',
            'Official stats can be split by rank or by map, not both: a specific rank covers all maps, a specific map covers all ranks. ',
          )}
          {opTierKey(f.tier) !== f.tier &&
            t(
              '「白金+」這類區間是本站依各牌位的場數比例加總估算（官方沒有提供），分級沿用最低那個牌位的。',
              'Ranges like “Platinum+” are our estimate, weighting each rank by games played (not provided officially); tiers use the lowest rank. ',
            )}
          {rankMatch?.rankLow && autoTier === f.tier && (
            <strong className="auto-tier">
              {t(' 已依這場的牌位範圍（', 'Switched to “')}
              {isEn ? (
                <>
                  {TIER_LABEL[f.tier]}” to match this game’s ranks (<RankRange low={rankMatch.rankLow} high={rankMatch.rankHigh} />).
                </>
              ) : (
                <>
                  <RankRange low={rankMatch.rankLow} high={rankMatch.rankHigh} />）自動切到「{TIER_LABEL[f.tier]}」。
                </>
              )}
            </strong>
          )}
        </p>
      )}
      </>
      )}
      {showChanges && patches && (
        <p className="filters-note muted">
          {isEn
            ? `Hero changes in ${season ?? 'this season'}, plus later hotfixes and addenda; when a value was changed again later, the old one is struck through with the date. Buff/nerf is detected automatically from the numbers and is only a guide. Source: `
            : `${season ?? '這個版本'}的英雄改動，加上之後的熱修正與附錄；同一個數值後來又調整的，會劃掉舊的並標出日期。增強／削弱是依數值變化自動判斷，僅供參考。資料來自 `}
          <a href={patches.source} target="_blank" rel="noreferrer">
            {t('官方更新說明', 'official patch notes')}
          </a>
          {' '}‧ {t('更新於', 'Updated')} {new Date(patches.updatedAt).toLocaleString(LANG, { dateStyle: 'medium', timeStyle: 'short' })}
        </p>
      )}

      <div className="toolbar">
        <div className="role-tabs" role="tablist" aria-label={t('角色類型', 'Role')}>
          {(['all', ...ROLE_ORDER] as const).map((r) => (
            <button
              key={r}
              role="tab"
              aria-selected={!showChanges && f.role === r}
              className={`role-tab role-${r}`}
              onClick={() => set({ role: r, view: 'stats' })}
            >
              {r !== 'all' && <RoleIcon role={r} size={16} />}
              {r === 'all' ? t('全部', 'All') : ROLE_LABEL[r]}
              <small>{roleCount(r)}</small>
            </button>
          ))}
          {patches && (
            <button
              role="tab"
              aria-selected={showChanges}
              className="role-tab view-changes"
              onClick={() => set({ view: 'changes' })}
              title={t('這個版本（含熱修正）所有英雄的改動', 'All hero changes this season (including hotfixes)')}
            >
              {t('改動', 'Changes')}
              <small>{showChanges ? changes.length : changedBy.size}</small>
            </button>
          )}
          {showChanges && (
            <div className="seg pm-seg" role="radiogroup" aria-label={t('5v5 或 6v6', '5v5 or 6v6')}>
              {(['5v5', '6v6'] as const).map((m) => (
                <button key={m} role="radio" aria-checked={f.pm === m} onClick={() => set({ pm: m })}>
                  {m}
                </button>
              ))}
            </div>
          )}
        </div>
        <input
          className="search"
          type="search"
          placeholder={t('搜尋英雄（中英文）', 'Search heroes')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label={t('搜尋英雄', 'Search heroes')}
        />
      </div>

      {showChanges ? (
        <PatchChanges list={shownChanges} />
      ) : error ? (
        <p className="state error">{t('讀取數據失敗：', 'Failed to load stats: ')}{error}</p>
      ) : !meta || stats === undefined ? (
        <p className="state muted">{t('載入中…', 'Loading…')}</p>
      ) : stats === null ? (
        <p className="state muted">{t('這個條件組合沒有數據。', 'No data for this combination.')}</p>
      ) : (
        <div className="table-wrap">
          <table className="stats-table">
            <thead>
              <tr>
                <th className="col-rank">#</th>
                <th className="col-hero" aria-sort={ariaSort('name')}>
                  <button onClick={() => toggleSort('name')}>{t('英雄', 'Hero')}</button>
                </th>
                {tiers && (
                  <th className="col-tier" aria-sort={ariaSort('tier')} title={t('Overpicker 分級（依所選階級；全部階級為 Overpicker 自評）', 'Overpicker tier (for the selected rank; “All Ranks” uses Overpicker’s own rating)')}>
                    <button onClick={() => toggleSort('tier')}>{t('分級', 'Tier')}</button>
                  </th>
                )}
                <th className="col-num" aria-sort={ariaSort('win')}>
                  <button onClick={() => toggleSort('win')}>{t('勝率', 'Win rate')}</button>
                </th>
                <th className="col-num" aria-sort={ariaSort('pick')}>
                  <button onClick={() => toggleSort('pick')}>{t('選用率', 'Pick rate')}</button>
                </th>
                {isComp && (
                  <th className="col-num" aria-sort={ariaSort('ban')}>
                    <button onClick={() => toggleSort('ban')}>{t('禁用率', 'Ban rate')}</button>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const hp = perks?.heroes[r.hero.id]
                const hc = changedBy.get(r.hero.id)
                const ha = abilities?.heroes[r.hero.id]
                const can = Boolean(hp || hc || ha?.length)
                const open = can && opened.has(r.hero.id)
                const onKey = (e: KeyboardEvent) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    toggleOpen(r.hero.id)
                  }
                }
                return (
                <Fragment key={r.hero.id}>
                <tr
                  style={{ '--hero': r.hero.color } as CSSProperties}
                  className={can ? `expandable${open ? ' open' : ''}` : undefined}
                  onClick={can ? () => toggleOpen(r.hero.id) : undefined}
                  onKeyDown={can ? onKey : undefined}
                  tabIndex={can ? 0 : undefined}
                  aria-expanded={can ? open : undefined}
                  title={
                    can
                      ? open
                        ? t('收合', 'Collapse')
                        : t('點開看技能、推薦威能和改動', 'Show abilities, perks and changes')
                      : undefined
                  }
                >
                  <td className="col-rank">{i + 1}</td>
                  <td className="col-hero">
                    <div className="hero-cell">
                      <img src={r.hero.portrait} alt="" width="44" height="44" loading="lazy" />
                      <div>
                        <strong>
                          {r.hero.name}
                          {can && <span className="chev" aria-hidden="true">{open ? '▾' : '▸'}</span>}
                          {hc && (
                            <span className={`changed-badge v-${hc.verdict}`} title={t(`這個版本${VERDICT_LABEL[hc.verdict]}，點開看改動`, `${VERDICT_LABEL[hc.verdict]} this season — click to see changes`)}>
                              {VERDICT_LABEL[hc.verdict]}
                            </span>
                          )}
                        </strong>
                        <span className={`sub role-${r.hero.role}`}>
                          <RoleIcon role={r.hero.role} size={13} ring={false} />
                          {ROLE_LABEL[r.hero.role]} ‧ {SUBROLE_LABEL[r.hero.subrole] ?? r.hero.subrole}
                        </span>
                      </div>
                    </div>
                  </td>
                  {tiers && (
                    <td className="col-tier">
                      {tiers[r.hero.id] ? <span className={`tier-badge t-${tiers[r.hero.id]}`}>{tiers[r.hero.id]}</span> : <span className="muted">—</span>}
                    </td>
                  )}
                  <td className="col-num">
                    <WinBar v={r.win} />
                  </td>
                  <td className="col-num">
                    <Bar v={r.pick} max={maxPick} kind="pick" />
                  </td>
                  {isComp && (
                    <td className="col-num">
                      <Bar v={r.ban} max={maxBan} kind="ban" />
                    </td>
                  )}
                </tr>
                {open && (
                  <tr className="perk-tr" style={{ '--hero': r.hero.color } as CSSProperties}>
                    <td colSpan={4 + (tiers ? 1 : 0) + (isComp ? 1 : 0)}>
                      <div className="hero-detail">
                      {ha && ha.length > 0 && (
                        <div className="perk-panel row-abilities">
                          <span className="perk-panel-title">{t('技能', 'Abilities')}</span>
                          <ul className="ability-list">
                            {ha.map((a) => (
                              <li key={a.name} className={a.ult ? 'is-ult' : undefined}>
                                <span className="ability-icon">
                                  <img src={a.icon} alt="" loading="lazy" />
                                </span>
                                <div>
                                  <span className="ability-name">
                                    {a.name}
                                    {a.ult && <span className="ult-tag">{t('大招', 'Ultimate')}</span>}
                                  </span>
                                  <p>{a.desc}</p>
                                </div>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {hp && (
                        <div className="perk-panel row-perks">
                          <span className="perk-panel-title">
                            {t('推薦威能', 'Recommended perks')} <em>{t('OWPerks 社群投票', 'OWPerks community votes')}</em>
                          </span>
                          <PerkPicks perks={hp} />
                        </div>
                      )}
                      {hc && (
                        <div className="perk-panel row-changes">
                          <span className="perk-panel-title">
                            {t('這個版本的改動', 'Changes this season')}{' '}
                            <em>{t(`依數值變化自動判斷${VERDICT_LABEL[hc.verdict]}，僅供參考`, `Auto-detected as ${VERDICT_LABEL[hc.verdict].toLowerCase()} from the numbers; only a guide`)}</em>
                          </span>
                          <ChangeEntries h={hc} />
                        </div>
                      )}
                      </div>
                    </td>
                  </tr>
                )}
                </Fragment>
                )
              })}
            </tbody>
          </table>
          {rows.length === 0 && <p className="state muted">{t('找不到符合的英雄。', 'No heroes match.')}</p>}
        </div>
      )}
    </section>
  )
}

function Seg({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: Record<string, string>
  onChange: (v: string) => void
}) {
  return (
    <div className="field">
      <span id={`seg-${label}`}>{label}</span>
      <div className="seg" role="radiogroup" aria-labelledby={`seg-${label}`}>
        {Object.entries(options).map(([k, v]) => (
          <button key={k} role="radio" aria-checked={value === k} onClick={() => onChange(k)}>
            {v}
          </button>
        ))}
      </div>
    </div>
  )
}

const fmt = (v: number | null) => (v == null ? '—' : `${v.toFixed(1)}%`)

/** 勝率：以 50% 為中心往左（低）或往右（高）長，±8% 畫滿 */
function WinBar({ v }: { v: number | null }) {
  const diff = v == null ? 0 : v - 50
  const w = Math.min(Math.abs(diff) / 8, 1) * 50
  const tone = v == null ? '' : diff >= 2 ? 'good' : diff <= -2 ? 'bad' : 'even'
  return (
    <div className={`metric win ${tone}`}>
      <span className="val">{fmt(v)}</span>
      <span className="track diverge">
        <i style={diff >= 0 ? { left: '50%', width: `${w}%` } : { right: '50%', width: `${w}%` }} />
      </span>
    </div>
  )
}

function Bar({ v, max, kind }: { v: number | null; max: number; kind: string }) {
  return (
    <div className={`metric ${kind}`}>
      <span className="val">{fmt(v)}</span>
      <span className="track">
        <i style={{ width: `${((v ?? 0) / max) * 100}%` }} />
      </span>
    </div>
  )
}
