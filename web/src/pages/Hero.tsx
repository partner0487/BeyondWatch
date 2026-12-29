import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import AbilityTabs from '../components/AbilityTabs.tsx'
import { ChangeEntries } from '../components/PatchChanges.tsx'
import PerkPicks from '../components/PerkPicks.tsx'
import RoleIcon from '../components/RoleIcon.tsx'
import { Bar, Seg, WinBar } from '../components/StatBars.tsx'
import { INPUT_LABEL, MAP_MODE_LABEL, REGION_LABEL, ROLE_LABEL, SUBROLE_LABEL, TIER_LABEL } from '../data/labels.ts'
import {
  loadAbilities, loadMeta, loadOverpicker, loadPatches, loadPerks, loadRelations, loadStats,
  type Abilities, type Hero as HeroT, type HeroStat, type Meta, type Overpicker, type Patches, type Perks, type Query, type Relations,
} from '../data/stats.ts'
import { t } from '../lib/i18n.ts'
import { heroChanges, VERDICT_LABEL } from '../lib/patches.ts'
import { indexRelations } from '../lib/recommend.ts'
import './Heroes.css'
import './Hero.css'

const SINGLE_TIERS = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Emerald', 'Diamond', 'Master', 'Grandmaster']
const DEFAULTS = { input: 'PC', region: 'Asia' } as const
/** 每個關係最多列幾隻 */
const REL_MAX = 8

type Loaded = {
  /** 競技：tier → 這隻英雄的數據；all = 所有階級 */
  tiers: Record<string, HeroStat | null>
  /** 競技所有階級的全部英雄（算排名用） */
  compAll: Record<string, HeroStat> | null
  qp: HeroStat | null
  /** 競技所有階級 × 每張地圖 */
  maps: { id: string; win: number }[]
}

const pct = (v: number | null | undefined) => (v == null ? '—' : `${v.toFixed(1)}%`)

/** 英雄個別頁：數據（各牌位、地圖）、克制與配合、技能、推薦威能、這個版本的改動 */
export default function Hero() {
  const { id = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const input = (params.get('input') === 'Console' ? 'Console' : 'PC') as Query['input']
  const region = (['Americas', 'Asia', 'Europe'].includes(params.get('region') ?? '') ? params.get('region') : 'Asia') as Query['region']
  const set = (k: 'input' | 'region', v: string) => {
    const next = new URLSearchParams(params)
    if (v === DEFAULTS[k]) next.delete(k)
    else next.set(k, v)
    setParams(next, { replace: true })
  }

  const [meta, setMeta] = useState<Meta | null>(null)
  const [op, setOp] = useState<Overpicker | null>(null)
  const [rel, setRel] = useState<Relations | null>(null)
  const [perks, setPerks] = useState<Perks | null>(null)
  const [abilities, setAbilities] = useState<Abilities | null>(null)
  const [patches, setPatches] = useState<Patches | null>(null)
  const [data, setData] = useState<{ key: string; v: Loaded } | null>(null)
  /** 地圖勝率要看的模式；all = 全部 */
  // 地圖篩選記住是哪位英雄的：換英雄就回到「全部」
  const [mapSel, setMapSel] = useState({ id, mode: 'all' })
  const mapMode = mapSel.id === id ? mapSel.mode : 'all'

  useEffect(() => {
    loadMeta().then(setMeta, () => {})
    loadOverpicker().then(setOp, () => {})
    loadRelations().then(setRel, () => {})
    loadPerks().then(setPerks, () => {})
    loadAbilities().then(setAbilities, () => {})
    loadPatches().then(setPatches, () => {})
  }, [])

  // 從克制區點頭像換到別的英雄：回到新英雄頁最上面（同一個頁面元件，瀏覽器不會自己捲回去）
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [id])

  const key = `${id}|${input}|${region}`
  useEffect(() => {
    if (!meta) return
    let alive = true
    const q = (mode: Query['mode'], tier: string, map: string) => loadStats({ input, region, mode, tier, map })
    ;(async () => {
      const tiers: Loaded['tiers'] = {}
      for (const tier of ['All', ...SINGLE_TIERS]) tiers[tier] = (await q('comp', tier, 'all-maps'))?.[id] ?? null
      const compAll = await q('comp', 'All', 'all-maps')
      const qp = (await q('qp', 'All', 'all-maps'))?.[id] ?? null
      const maps: Loaded['maps'] = []
      for (const m of meta.maps) {
        const win = (await q('comp', 'All', m.id))?.[id]?.[0]
        if (win != null) maps.push({ id: m.id, win })
      }
      return { tiers, compAll, qp, maps }
    })().then(
      (v) => alive && setData({ key, v }),
      () => {},
    )
    return () => {
      alive = false
    }
  }, [meta, id, input, region, key])

  const heroById = useMemo(() => new Map(meta?.heroes.map((h) => [h.id, h])), [meta])
  const hero = heroById.get(id)
  const mapById = useMemo(() => new Map(meta?.maps.map((m) => [m.id, m])), [meta])
  const idx = useMemo(() => (op ? indexRelations(op, rel) : null), [op, rel])
  const changes = useMemo(
    () => (patches && meta ? heroChanges(patches, '5v5', heroById).find((h) => h.hero?.id === id) : undefined),
    [patches, meta, heroById, id],
  )
  const loaded = data?.key === key ? data.v : null

  if (meta && !hero) {
    return (
      <section className="hero-page">
        <p className="state muted">{t('找不到這位英雄。', 'Hero not found.')}</p>
        <Link to="/heroes">{t('← 回英雄數據', '← Back to Hero Stats')}</Link>
      </section>
    )
  }
  if (!hero) return <p className="state muted">{t('讀取中…', 'Loading…')}</p>

  const all = loaded?.tiers.All ?? null
  // 同職責裡的勝率、選用率排名
  const sameRole = loaded?.compAll ? meta!.heroes.filter((h) => h.role === hero.role && loaded.compAll![h.id]?.[0] != null) : []
  const rankBy = (i: 0 | 1) => {
    if (!loaded?.compAll || all?.[i] == null) return null
    const list = [...sameRole].sort((a, b) => (loaded.compAll![b.id]![i] ?? 0) - (loaded.compAll![a.id]![i] ?? 0))
    return list.findIndex((h) => h.id === id) + 1
  }
  const winRank = rankBy(0)
  const pickRank = rankBy(1)
  const tier = op?.tiers.All?.[id]
  const maxPick = Math.max(1, ...SINGLE_TIERS.map((tr) => loaded?.tiers[tr]?.[1] ?? 0))
  const maxBan = Math.max(1, ...SINGLE_TIERS.map((tr) => loaded?.tiers[tr]?.[2] ?? 0))
  const maps = [...(loaded?.maps ?? [])].sort((a, b) => b.win - a.win)
  const mapModes = [...new Set(meta!.maps.map((m) => m.mode))]
  const shownMaps = mapMode === 'all' ? maps : maps.filter((m) => mapById.get(m.id)?.mode === mapMode)

  // 克制關係：他克制誰、誰克制他、跟誰配合好
  const others = meta!.heroes.filter((h) => h.id !== id)
  const winOf = (hid: string) => loaded?.compAll?.[hid]?.[0] ?? 50
  const relList = (score: (o: string) => number, reason: (o: string) => string | null) =>
    idx
      ? others
          .map((o) => ({ hero: o, s: score(o.id), reason: reason(o.id) }))
          .filter((x) => x.s > 0)
          .sort((a, b) => b.s - a.s || winOf(b.hero.id) - winOf(a.hero.id))
          .slice(0, REL_MAX)
      : []
  const beats = relList((o) => idx!.vs(id, o), (o) => idx!.counterReason(id, o))
  const beatenBy = relList((o) => idx!.vs(o, id), (o) => idx!.counterReason(o, id))
  const synergy = relList((o) => idx!.syn(id, o), (o) => idx!.synergyReason(id, o))

  const ha = abilities?.heroes[id]
  const hp = perks?.heroes[id]
  const search = params.toString() ? `?${params}` : ''

  const sections = [
    ...(changes ? [{ id: 'changes', label: t('版本改動', 'Changes') }] : []),
    ...(ha?.length ? [{ id: 'abilities', label: t('技能', 'Abilities') }] : []),
    ...(hp ? [{ id: 'perks', label: t('推薦威能', 'Perks') }] : []),
    { id: 'stats', label: t('各牌位／地圖', 'Ranks & maps') },
    ...(idx ? [{ id: 'counters', label: t('克制與配合', 'Counters') }] : []),
  ]
  const jump = (sid: string) => document.getElementById(`hp-${sid}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const roleRank = (n: number | null) => (n ? t(`${ROLE_LABEL[hero.role]}第 ${n} / ${sameRole.length}`, `#${n} of ${sameRole.length} ${ROLE_LABEL[hero.role]}`) : null)
  const winTone = all?.[0] == null ? '' : all[0] >= 52 ? 'good' : all[0] <= 48 ? 'bad' : ''

  return (
    <section className="hero-page" style={{ '--hero': hero.color } as CSSProperties}>
      <div className="hp-banner">
        <Link className="hp-back" to={`/heroes${search}`}>
          {t('← 英雄數據', '← Hero Stats')}
        </Link>
        <div className="hp-banner-main">
          <img className="hp-portrait" src={hero.portrait} alt="" width="104" height="104" />
          <div className="hp-title">
            <h1>{hero.name}</h1>
            <span className={`sub role-${hero.role}`}>
              <RoleIcon role={hero.role} size={15} ring={false} />
              {ROLE_LABEL[hero.role]} ‧ {SUBROLE_LABEL[hero.subrole] ?? hero.subrole}
            </span>
            <div className="hp-badges">
              {tier && (
                <span className="hp-badge">
                  <span className={`tier-badge t-${tier}`}>{tier}</span>
                  {t('分級', 'Tier')}
                </span>
              )}
              {changes && (
                <button type="button" className={`hp-badge changed v-${changes.verdict}`} onClick={() => jump('changes')}>
                  {t(`這個版本${VERDICT_LABEL[changes.verdict]}`, `${VERDICT_LABEL[changes.verdict]} this season`)}
                </button>
              )}
            </div>
          </div>
          <dl className="hp-stats">
            <Stat label={t('勝率', 'Win rate')} value={pct(all?.[0])} sub={roleRank(winRank)} tone={winTone} />
            <Stat label={t('選用率', 'Pick rate')} value={pct(all?.[1])} sub={roleRank(pickRank)} />
            <Stat label={t('禁用率', 'Ban rate')} value={pct(all?.[2])} />
            <Stat label={t('快速對戰勝率', 'Quick Play win')} value={pct(loaded?.qp?.[0])} sub={loaded?.qp?.[1] != null ? t(`選用率 ${pct(loaded.qp[1])}`, `Pick ${pct(loaded.qp[1])}`) : null} />
          </dl>
        </div>
        <p className="hp-banner-note">
          {t('競技對戰、所有牌位', 'Competitive, all ranks')} ‧ {INPUT_LABEL[input]} ‧ {REGION_LABEL[region]}
        </p>
      </div>

      <div className="hp-bar">
        <nav className="hp-tabs" aria-label={t('英雄頁區塊', 'Sections')}>
          {sections.map((x) => (
            <button key={x.id} type="button" onClick={() => jump(x.id)}>
              {x.label}
            </button>
          ))}
        </nav>
        <div className="hp-filters">
          <Seg label={t('裝置', 'Input')} value={input} options={INPUT_LABEL} onChange={(v) => set('input', v)} />
          <Seg label={t('地區', 'Region')} value={region} options={REGION_LABEL} onChange={(v) => set('region', v)} />
        </div>
      </div>

      {changes && (
        <Box
          id="changes"
          title={t('版本改動', 'Changes this season')}
          note={t(`依數值變化自動判斷${VERDICT_LABEL[changes.verdict]}，僅供參考`, `Auto-detected as ${VERDICT_LABEL[changes.verdict].toLowerCase()} from the numbers; only a guide`)}
          className="row-changes"
        >
          <ChangeEntries h={changes} />
        </Box>
      )}

      {ha && ha.length > 0 && (
        <Box id="abilities" title={t('技能', 'Abilities')} className="row-abilities">
          <AbilityTabs key={id} list={ha} />
        </Box>
      )}

      {hp && (
        <Box
          id="perks"
          title={t('推薦威能', 'Recommended perks')}
          note={
            <>
              {t('OWPerks 社群投票', 'OWPerks community votes')}
              <span className="hp-perk-vote">
                {t('不符合你的習慣？', 'Not how you play?')}
                {/* OWPerks 首頁每位英雄有錨點，代號用底線（jetpack_cat） */}
                <a href={`${t('https://owperks.com/zh-TW', 'https://owperks.com/en')}#${id.replace(/-/g, '_')}`} target="_blank" rel="noreferrer">
                  {t(`前往 OWPerks 幫${hero.name}投票`, `Vote for ${hero.name} on OWPerks`)} ↗
                </a>
              </span>
            </>
          }
        >
          <PerkPicks key={id} perks={hp} />
        </Box>
      )}

      <div className="hp-grid" id="hp-stats">
        <Box title={t('各牌位', 'By rank')} note={t('競技對戰', 'Competitive')}>
          <table className="hp-table">
            <thead>
              <tr>
                <th>{t('牌位', 'Rank')}</th>
                <th>{t('勝率', 'Win')}</th>
                <th>{t('選用率', 'Pick')}</th>
                <th>{t('禁用率', 'Ban')}</th>
              </tr>
            </thead>
            <tbody>
              {SINGLE_TIERS.map((tr) => {
                const st = loaded?.tiers[tr]
                return (
                  <tr key={tr}>
                    <td className="hp-rank">
                      <img src={`/ranks/${tr}.png`} alt="" width="22" height="22" />
                      {TIER_LABEL[tr]}
                    </td>
                    <td><WinBar v={st?.[0] ?? null} /></td>
                    <td><Bar v={st?.[1] ?? null} max={maxPick} kind="pick" /></td>
                    <td><Bar v={st?.[2] ?? null} max={maxBan} kind="ban" /></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </Box>

        <Box title={t('地圖勝率', 'Map win rates')} note={t('競技對戰、所有牌位', 'Competitive, all ranks')} className="hp-map-body">
          {maps.length === 0 ? (
            <p className="muted">{loaded ? t('沒有地圖數據。', 'No map data.') : t('讀取中…', 'Loading…')}</p>
          ) : (
            <>
              <div className="hp-mode-filter" role="radiogroup" aria-label={t('地圖模式', 'Map mode')}>
                {['all', ...mapModes].map((m) => (
                  <button key={m} type="button" role="radio" aria-checked={mapMode === m} onClick={() => setMapSel({ id, mode: m })}>
                    {m !== 'all' && <ModeIcon mode={m} />}
                    {m === 'all' ? t('全部', 'All') : (MAP_MODE_LABEL[m] ?? m)}
                  </button>
                ))}
              </div>
              <MapList list={shownMaps} mapById={mapById} showMode={mapMode === 'all'} />
            </>
          )}
        </Box>
      </div>

      {idx && (
        <Box id="counters" title={t('克制與配合', 'Counters & synergy')} note={t('資料來自 Overpicker；點一下看原因，點頭像進那位英雄的頁面', 'From Overpicker; click for the reason, click the portrait to open that hero')}>
          {/* 換英雄時重設展開狀態 */}
          <div className="hp-rels" key={id}>
            <RelList title={t('對位優勢', 'Favorable matchups')} hint={t(`對面有這些英雄時，適合選${hero.name}`, `Pick ${hero.name} into these`)} list={beats} search={search} tone="good" />
            <RelList title={t('對位劣勢', 'Unfavorable matchups')} hint={t(`對面有這些英雄時，玩${hero.name}要小心`, `Be careful on ${hero.name} into these`)} list={beatenBy} search={search} tone="bad" />
            <RelList title={t('搭配', 'Synergy')} hint={t(`隊友有這些英雄時，跟${hero.name}配合好`, `Teammates that work well with ${hero.name}`)} list={synergy} search={search} tone="syn" />
          </div>
        </Box>
      )}

      <p className="hp-note muted">
        {t('勝率、選用率、禁用率來自官方英雄數據；走勢圖會在累積幾天數據後加上。', 'Win, pick and ban rates from official hero statistics; trend charts will be added once a few days of data are collected.')}
      </p>
    </section>
  )
}

function Box({ id, title, note, className = '', children }: { id?: string; title: string; note?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className="hp-box" id={id ? `hp-${id}` : undefined}>
      <header className="hp-box-head">
        <h2>{title}</h2>
        {note && <em>{note}</em>}
      </header>
      <div className={`hp-box-body ${className}`}>{children}</div>
    </section>
  )
}

function Stat({ label, value, sub, tone = '' }: { label: string; value: string; sub?: string | null; tone?: string }) {
  return (
    <div className={`hp-stat ${tone}`}>
      <dt>{label}</dt>
      <dd>
        <strong>{value}</strong>
        {sub && <span>{sub}</span>}
      </dd>
    </div>
  )
}

/** 地圖勝率：依勝率排序；高度跟牌位區一樣，超過就在框裡捲動 */
function MapList({ list, mapById, showMode }: { list: { id: string; win: number }[]; mapById: Map<string, { name: string; mode: string }>; showMode: boolean }) {
  return (
    <ol className="hp-map-list">
      {list.map((m, i) => {
        const map = mapById.get(m.id)
        return (
          <li key={m.id}>
            <span className="hp-map-rank">{i + 1}</span>
            <span className="hp-map-name">
              {map && <ModeIcon mode={map.mode} />}
              {map?.name ?? m.id}
              {map && showMode && <em>{MAP_MODE_LABEL[map.mode] ?? map.mode}</em>}
            </span>
            <span className={`hp-map-win ${m.win >= 52 ? 'good' : m.win <= 48 ? 'bad' : ''}`}>{pct(m.win)}</span>
          </li>
        )
      })}
    </ol>
  )
}

/** 克制、配合的強度（Overpicker 1～2）用文字標籤，比圓點直觀 */
const STRENGTH: Record<string, [string, string]> = {
  good: [t('略佔優勢', 'Slight edge'), t('大幅克制', 'Hard counter')],
  bad: [t('略居劣勢', 'Slight disadvantage'), t('被大幅克制', 'Hard countered')],
  syn: [t('配合不錯', 'Works well'), t('非常搭', 'Great combo')],
}

function RelList({ title, hint, list, search, tone }: { title: string; hint: string; list: { hero: HeroT; s: number; reason: string | null }[]; search: string; tone: string }) {
  /** 展開看原因的英雄 */
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })
  return (
    <div className={`hp-rel ${tone}`}>
      <span className="hp-sub">{title}</span>
      <span className="hp-rel-hint">{hint}</span>
      {list.length === 0 ? (
        <p className="muted">—</p>
      ) : (
        <ul>
          {list.map(({ hero, s, reason }) => {
            const shown = open.has(hero.id)
            return (
              <li key={hero.id} className={shown ? 'open' : undefined}>
                <div className="hp-rel-row">
                  <Link to={`/heroes/${hero.id}${search}`} className="hp-rel-face" title={t(`看${hero.name}的英雄頁`, `Open ${hero.name}`)}>
                    <img src={hero.portrait} alt={hero.name} width="46" height="46" loading="lazy" />
                  </Link>
                  <button type="button" className="hp-rel-btn" onClick={() => toggle(hero.id)} aria-expanded={shown} disabled={!reason}>
                    <FitName name={hero.name} />
                    <span className={`hp-rel-s s${Math.min(2, s)}`}>{STRENGTH[tone][Math.min(2, s) - 1]}</span>
                    <span className="hp-rel-chev" aria-hidden="true">{reason ? (shown ? '▾' : '▸') : ''}</span>
                  </button>
                </div>
                {reason && shown && <p>{reason}</p>}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/** 地圖模式圖示（控制、護送、混合、推進、閃擊點），用遮罩上色，深淺色都看得清楚 */
function ModeIcon({ mode }: { mode: string }) {
  const label = MAP_MODE_LABEL[mode] ?? mode
  return <span className="mode-icon" role="img" aria-label={label} title={label} style={{ '--icon': `url(/modes/${mode}.png)` } as CSSProperties} />
}

/** 名字固定一行：放不下就縮小字（最小 70%），不換行 */
function FitName({ name }: { name: string }) {
  const box = useRef<HTMLSpanElement>(null)
  const text = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const b = box.current
    const el = text.current
    if (!b || !el) return
    const fit = () => {
      el.style.fontSize = ''
      const room = b.clientWidth
      const need = el.scrollWidth
      if (need > room && room > 0) el.style.fontSize = `${Math.max(0.7, room / need)}em`
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(b)
    return () => ro.disconnect()
  }, [name])
  return (
    <span className="hp-rel-name" ref={box}>
      <span ref={text}>{name}</span>
    </span>
  )
}
