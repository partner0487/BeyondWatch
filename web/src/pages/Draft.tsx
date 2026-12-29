import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router'
import { opTierKey, REGION_LABEL, ROLE_LABEL, ROLE_ORDER, TIER_LABEL, tierForLowest } from '../data/labels.ts'
import { RankRange } from '../components/RankRange.tsx'
import {
  loadMeta,
  loadOverpicker,
  loadPerks,
  loadRelations,
  loadStats,
  type Hero,
  type HeroStat,
  type Meta,
  type Query,
  type Overpicker,
  type Perk,
  type Perks,
  type Relations,
  type Role,
} from '../data/stats.ts'
import HeroGrid from '../components/HeroGrid.tsx'
import RecCard from '../components/RecCard.tsx'
import { reasonHead } from '../lib/reasons.ts'
import RoleIcon from '../components/RoleIcon.tsx'
import PerkPicks from '../components/PerkPicks.tsx'
import { indexRelations, recommend, recommendBans, ROLE_SLOTS, ROLE_SLOTS_6V6, type Recommendation } from '../lib/recommend.ts'
import { usePool } from '../lib/pool.ts'
import { isDesktop } from '../lib/desktop.ts'
import { draftParams, useDraftParams } from '../lib/draftParams.ts'
import { sendOverlay } from '../lib/overlay.ts'
import { SLOT_ROLES, useAutoTier, useVision } from '../lib/vision.ts'
import { bannerToPoint, learnLetter, learnSub, letterToPoint, pointOptions, pointShort } from '../lib/points.ts'
import VisionPanel from '../components/VisionPanel.tsx'
import './Draft.css'
import { t as tr } from '../lib/i18n.ts'

type Team = 'ally' | 'enemy'
type MyRole = Role | 'auto'
const TEAM_LABEL: Record<Team, string> = { ally: tr('我方', 'Your team'), enemy: tr('敵方', 'Enemy team') }
const SEP = tr('、', ', ')
const DEFAULTS = { region: 'Asia', tier: 'All', map: '', pt: '', role: 'auto', q: '5v5' }

const list = (v: string | null) => (v ? v.split(',').filter(Boolean) : [])

/** 推薦只列前幾名（不限職責時每個職責各幾名） */
const TOP_N = 3

export default function Draft() {
  const [params, setParams] = useDraftParams()
  const [meta, setMeta] = useState<Meta | null>(null)
  const [rel, setRel] = useState<Relations | null>(null)
  const [perks, setPerks] = useState<Perks | null>(null)
  const [op, setOp] = useState<Overpicker | null>(null)
  const [loaded, setLoaded] = useState<{ key: string; data: Record<string, HeroStat> | null } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [active, setActive] = useState<Team>('enemy')
  const [pool] = usePool()

  const heroById = useMemo(() => new Map(meta?.heroes.map((h) => [h.id, h]) ?? []), [meta])
  const valid = (ids: string[]) => (meta ? ids.filter((id) => heroById.has(id)) : ids)
  const allies = valid(list(params.get('a')))
  const enemies = valid(list(params.get('e')))
  const bans = valid(list(params.get('b')))
  const region = (Object.keys(REGION_LABEL).includes(params.get('region') ?? '') ? params.get('region') : DEFAULTS.region) as Query['region']
  const tier = Object.keys(TIER_LABEL).includes(params.get('tier') ?? '') ? params.get('tier')! : DEFAULTS.tier
  const map = meta?.maps.some((m) => m.id === params.get('map')) ? params.get('map')! : ''
  const pointOpts = op && map ? pointOptions(op, map) : []
  const point = pointOpts.some((o) => o.value === params.get('pt')) ? params.get('pt')! : ''
  // 自己正在玩的英雄（桌面版從計分面板讀到）；推薦還是照常算「你該玩誰」
  const current = heroById.get(params.get('me') ?? '')
  // 模式：5v5（預設）或 6v6（誰都能選任何職責，每隊最多 2 肉盾）
  const six = params.get('q') === '6v6'
  const slotsOf = six ? ROLE_SLOTS_6V6 : ROLE_SLOTS
  const teamSize = six ? 6 : 5
  /** 隊友最多幾人（不含自己） */
  const allyMax = teamSize - 1
  const myRoleParam = params.get('role')
  const myRole: MyRole = myRoleParam && (ROLE_ORDER as string[]).includes(myRoleParam) ? (myRoleParam as Role) : 'auto'

  const set = (patch: Record<string, string>) => {
    const next = draftParams()
    for (const [k, v] of Object.entries(patch)) {
      if (v === '' || v === DEFAULTS[k as keyof typeof DEFAULTS]) next.delete(k)
      else next.set(k, v)
    }
    setParams(next)
  }

  // ---- 桌面版：按 Tab 辨識計分面板，自動填入 ----
  const vision = useVision(meta, rel)
  // 認出這場的牌位範圍 → 勝率自動用「最低牌位+」
  useAutoTier('draft', tierForLowest, (t) => set({ tier: t }))
  const visionAt = vision.match?.at ?? 0
  // 自動偵測開著就自動填入陣容（不再分開設定）
  const autoFill = vision.settings.enabled
  const filledGame = useRef(0)
  useEffect(() => {
    const m = vision.match
    if (!isDesktop || !m || !autoFill) return
    const patch: Record<string, string> = {}
    if (m.board) {
      const me = m.me
      const six6 = m.ally.length === 6
      patch.q = six6 ? '6v6' : '5v5'
      const pick = (slots: typeof m.ally, skip?: number | null) =>
        [...new Set(slots.flatMap((s, i) => (i !== skip && s.hero ? [s.hero] : [])))]
      patch.a = pick(m.ally, me).join(',')
      patch.e = pick(m.enemy).join(',')
      patch.b = m.bans.join(',')
      // 職責看自己正在玩的英雄（快速對戰的列順序不是固定的坦補輸出）；還沒認出英雄才看列的位置
      const mine = me != null ? m.ally[me]?.hero : null
      patch.me = mine ?? ''
      const mineRole = mine ? heroById.get(mine)?.role : undefined
      if (mineRole) patch.role = mineRole
      else if (me != null && !m.myRole && !six6) patch.role = SLOT_ROLES[me]
    } else {
      if (filledGame.current && filledGame.current !== m.game) {
        // 換了一場、還沒按 Tab：清掉上一場的英雄
        Object.assign(patch, { a: '', e: '', b: '', me: '' })
      }
      // 禁用結果畫面讀到的被禁英雄
      if (m.bans.length) patch.b = m.bans.join(',')
      // 預選畫面：自己的職責、隊友的偏好英雄（第一個是自己）；6 個頭像是 6v6
      if (m.prefs.length) patch.q = m.prefs.length === 6 ? '6v6' : '5v5'
      if (m.myRole) patch.role = m.myRole
      const prefs = [...new Set(m.prefs.slice(1).filter((h): h is string => !!h))]
      if (prefs.length) patch.a = prefs.join(',')
    }
    filledGame.current = m.game
    if (m.map) {
      patch.map = m.map
      // 點位：回合橫幅（子地圖名、攻守）優先，其次控制點字母
      const fromBanner = op ? bannerToPoint(op, m.map, m.sub, m.side) : null
      const fromLetter = m.point ? letterToPoint(m.map, m.point) : null
      // 橫幅認出子地圖、同一回合又讀到字母：記住字母對應
      if (fromBanner && m.point && op?.points?.[m.map]?.mode === 'control') learnLetter(m.map, m.point, fromBanner)
      const pt = fromBanner ?? fromLetter
      if (pt) patch.pt = pt
      else if (m.map !== map) patch.pt = ''
    }
    set(patch)
    // 只在有新結果時填入；之後手動修改不會被蓋掉
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visionAt, autoFill])
  /** 粗略比對（還沒學過）的英雄：畫虛線框 */
  const guessed = new Set(
    vision.match && autoFill
      ? vision.match.board
        ? [...vision.match.ally, ...vision.match.enemy].flatMap((s) => (s.hero && !s.sure ? [s.hero] : []))
        : vision.match.prefs.filter((h): h is string => !!h) // 預選的偏好英雄不一定會選
      : [],
  )

  useEffect(() => {
    Promise.all([loadMeta(), loadOverpicker(), loadRelations().catch(() => null)]).then(
      ([m, o, r]) => {
        setMeta(m)
        setOp(o)
        setRel(r)
      },
      (e: Error) => setError(e.message),
    )
    // 威能資料讀不到也不影響推薦
    loadPerks().then(setPerks, () => {})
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

  const idx = useMemo(() => (op ? indexRelations(op, rel) : null), [op, rel])

  // ---- 角色佇列 ----
  const roleOf = (id: string) => heroById.get(id)?.role
  const count = (ids: string[], r: Role) => ids.filter((id) => roleOf(id) === r).length
  /** 自己玩的角色：手動選的，或隊友 4 人選滿時剩下的那個位置（6v6 不固定職責，推不出來） */
  const inferred = !six && allies.length === allyMax ? ROLE_ORDER.find((r) => count(allies, r) < slotsOf[r]) ?? null : null
  const effectiveRole: Role | null = myRole !== 'auto' ? myRole : inferred
  const capacity = (team: Team, r: Role) =>
    team === 'enemy' ? slotsOf[r] : slotsOf[r] - (myRole !== 'auto' && myRole === r ? 1 : 0)
  const teamIds = (t: Team) => (t === 'ally' ? allies : enemies)
  const canAdd = (t: Team, h: Hero) => {
    const ids = teamIds(t)
    if (ids.includes(h.id)) return true // 已在隊上 → 點了是移除
    if (bans.includes(h.id)) return false
    if (ids.length >= (t === 'ally' ? allyMax : teamSize)) return false
    return count(ids, h.role) < capacity(t, h.role)
  }
  const toggle = (t: Team, id: string) => {
    const ids = teamIds(t)
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]
    set({ [t === 'ally' ? 'a' : 'e']: next.join(',') })
  }
  const setMyRole = (r: MyRole) => {
    // 換成某角色時，隊友該角色若已滿，移除最後一位，讓出位置
    if (r !== 'auto' && count(allies, r) > slotsOf[r] - 1) {
      const drop = [...allies].reverse().find((id) => roleOf(id) === r)
      set({ role: r, a: allies.filter((id) => id !== drop).join(',') })
    } else set({ role: r })
  }

  /** 換模式：6v6 換回 5v5 時，超出名額的英雄（每個職責後面選的）移掉 */
  const setMode = (q: '5v5' | '6v6') => {
    if (q === '6v6') return set({ q })
    const fit = (ids: string[], team: Team) => {
      const kept: string[] = []
      for (const id of ids) {
        const r = roleOf(id)
        const cap = !r ? 0 : team === 'enemy' ? ROLE_SLOTS[r] : ROLE_SLOTS[r] - (myRole === r ? 1 : 0)
        if (r && kept.filter((k) => roleOf(k) === r).length < cap) kept.push(id)
      }
      return (team === 'ally' ? kept.slice(0, 4) : kept).join(',')
    }
    set({ q, a: fit(allies, 'ally'), e: fit(enemies, 'enemy') })
  }

  // ---- 推薦 ----
  // 只有 55 隻英雄，每次重算即可
  const recs: Recommendation[] =
    meta && idx && stats !== undefined
      ? recommend({
          // 6v6 隊友已有 2 肉盾：不再推薦肉盾
          heroes: meta.heroes.filter((h) => !bans.includes(h.id) && (!six || h.role !== 'tank' || count(allies, 'tank') < 2)),
          idx,
          stats,
          allies,
          enemies,
          map: map || null,
          point: point || null,
          role: effectiveRole,
          // 分級：選了地圖（階級固定所有階級）用 Overpicker 自評，否則用該階級的
          tiers: op ? (op.tiers[map ? 'All' : opTierKey(tier)] ?? op.tiers.All) : null,
        })
      : []

  const byRole = (r: Role) => recs.filter((x) => x.hero.role === r)

  // ---- 開打前（還沒有禁用、還沒看到敵方）：同一頁先列推薦禁用 ----
  const preGame = bans.length === 0 && enemies.length === 0 && !vision.match?.board
  // 預選畫面讀到的偏好：第一個是自己（算進常用英雄），其他是隊友（不推薦禁）
  const prefs = vision.match && !vision.match.board ? vision.match.prefs : []
  const myPool = pool.filter((id) => heroById.has(id))
  const myPref = prefs[0] && heroById.has(prefs[0]) && !myPool.includes(prefs[0]) ? prefs[0] : null
  const teamPrefs = [...new Set(prefs.slice(1).filter((id): id is string => !!id && heroById.has(id)))]
  const banRecs =
    preGame && meta && idx && stats !== undefined
      ? recommendBans({ heroes: meta.heroes, idx, stats, pool: myPref ? [...myPool, myPref] : myPool, allies: teamPrefs })
      : []
  /** 禁用投票畫面上方「隊伍禁用分數」目前的英雄：跟著隊伍投比較容易真的禁掉 */
  const teamVotes = (vision.match?.phase === 'ban' ? vision.match.teamBans ?? [] : []).filter((id) => heroById.has(id))

  // ---- 桌面版：按住 Tab 時浮動小視窗的內容（跟著推薦更新；內容一樣不會重送） ----
  useEffect(() => {
    if (!isDesktop || !meta) return
    const mName = meta.maps.find((m) => m.id === map)?.name
    const list = effectiveRole
      ? recs.slice(0, TOP_N)
      : ROLE_ORDER.map((r) => recs.find((x) => x.hero.role === r)).filter((x): x is Recommendation => !!x)
    const hp = current ? perks?.heroes[current.id] : undefined
    const slim = (ps?: Perk[]) => (ps ?? []).map((p) => ({ id: p.id, name: p.name, pct: p.pct }))
    const grid = vision.match?.banGrid ?? {}
    const banTop = banRecs.slice(0, TOP_N)
    sendOverlay({
      ban: banTop.length
        ? {
            recs: banTop.map((r) => ({
              id: r.hero.id,
              name: r.hero.name,
              portrait: r.hero.portrait,
              color: r.hero.color,
              role: '',
              score: r.score,
              summary: r.reasons
                .slice(0, 2)
                .map((x) => reasonHead(x, heroById, mName))
                .join(SEP),
              team: teamVotes.includes(r.hero.id),
            })),
            team: teamVotes.map((id) => heroById.get(id)!.name),
            marks: banTop.flatMap((r, i) => {
              const g = grid[r.hero.id]
              return g ? [{ rank: i + 1, x: g[0], y: g[1], w: g[2], h: g[3] }] : []
            }),
          }
        : null,
      title: mName ? (point ? `${mName}・${pointShort(point)}` : mName) : '',
      heading: effectiveRole ? tr(`推薦你玩的${ROLE_LABEL[effectiveRole]}`, `Recommended ${ROLE_LABEL[effectiveRole]}`) : tr('各位置推薦', 'Picks by role'),
      recs: list.map((r) => ({
        id: r.hero.id,
        name: r.hero.name,
        portrait: r.hero.portrait,
        color: r.hero.color,
        role: effectiveRole ? '' : r.hero.role,
        score: r.score,
        summary: r.reasons
          .slice(0, 2)
          .map((x) => reasonHead(x, heroById, mName))
          .join(SEP),
      })),
      current: current
        ? { name: current.name, portrait: current.portrait, color: current.color, minor: slim(hp?.minor), major: slim(hp?.major) }
        : null,
    })
  })

  if (error) return <p className="state error">{tr('讀取資料失敗：', 'Failed to load data: ')}{error}</p>
  if (!meta || !op) return <p className="state muted">{tr('載入中…', 'Loading…')}</p>

  const mapName = meta.maps.find((m) => m.id === map)?.name
  /** 推薦原因裡的地圖名：選了點位就加上點位 */
  const mapLabel = mapName && point ? `${mapName}・${pointShort(point)}` : mapName
  const choosePoint = (value: string) => {
    set({ pt: value })
    // 辨識到子地圖名或控制點字母、但還不知道是哪個點位：記住使用者選的
    const m = vision.match
    if (!value || m?.map !== map) return
    if (m.sub && !bannerToPoint(op, map, m.sub, m.side)) learnSub(map, m.sub, value)
    if (m.point && op.points?.[map]?.mode === 'control' && !letterToPoint(map, m.point)) learnLetter(map, m.point, value)
  }
  const rankLow = vision.match?.rankLow
  const statsLabel = map ? tr(`${mapName}，所有階級`, `${mapName}, all ranks`) : tr(`${TIER_LABEL[tier]}，所有地圖`, `${TIER_LABEL[tier]}, all maps`)

  return (
    <section className="draft">
      <header>
        <h1>{tr('陣容推薦', 'Draft')}</h1>
        <p className="muted">
          {tr(
            '選好雙方英雄和地圖，依克制、配合、地圖與官方勝率推薦你該玩誰。',
            'Set both teams and the map to see who you should play, based on counters, synergy, map and official win rates.',
          )}
        </p>
      </header>

      {current && perks?.heroes[current.id] && (
        <div className="my-perks" style={{ '--hero': current.color } as CSSProperties}>
          <img src={current.portrait} alt="" />
          <div>
            <h2>
              {tr(`${current.name} 推薦威能`, `${current.name} perks`)} <small className="muted">{tr('社群投票', 'community votes')}</small>
            </h2>
            <PerkPicks perks={perks.heroes[current.id]} />
          </div>
        </div>
      )}

      {/* 開打前推薦禁用和推薦英雄並排兩欄（禁用在左，照使用順序）；沒有推薦禁用時推薦英雄佔滿 */}
      <div className={banRecs.length > 0 ? `rec-pair${effectiveRole ? '' : ' wide'}` : undefined}>
        {banRecs.length > 0 && (
          <div className="results ban-recs">
            <div className="results-head">
              <h2>{tr('推薦禁用', 'Ban picks')}</h2>
              <p className="muted">
                <Phrases
                  text={
                    myPool.length === 0 && !myPref
                      ? tr('沒設定常用英雄，只看版本強度', 'No main heroes set, so this is meta strength only')
                      : tr('版本強勢、又剛好克制你的英雄優先', 'Strong heroes that also counter yours come first')
                  }
                />
                {teamPrefs.length > 0 && (
                  <>
                    {tr('　‧　', ' · ')}
                    <Phrases
                      text={tr(
                        `隊友想玩${teamPrefs.map((id) => heroById.get(id)!.name).join(SEP)}，不推薦禁、克制他們的優先`,
                        `Teammates want ${teamPrefs.map((id) => heroById.get(id)!.name).join(SEP)}: not banned, and their counters come first`,
                      )}
                    />
                  </>
                )}
                {teamVotes.length > 0 && (
                  <>
                    {tr('　‧　', ' · ')}
                    <Phrases text={tr('隊伍正在投：', 'Team is voting: ') + teamVotes.map((id) => heroById.get(id)!.name).join(SEP)} />
                  </>
                )}
                <br />
                <Link className="nobr" to="/bans">
                  {tr('設定常用英雄', 'Set main heroes')}
                </Link>
              </p>
            </div>
            <div>
              {/* 右邊分職責時，對齊右邊「肉盾／攻擊／輔助」那一列 */}
              {!effectiveRole && (
                <h3 className="ban-col-head">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M5.6 5.6l12.8 12.8" />
                  </svg>
                  {tr('所有職責', 'All roles')}
                </h3>
              )}
              <ol className="rec-list">
                {banRecs.slice(0, TOP_N).map((r, i) => (
                  <RecCard key={r.hero.id} rec={r} rank={i + 1} heroById={heroById} line tag={teamVotes.includes(r.hero.id) ? tr('隊伍在投', 'Team voting') : undefined} />
                ))}
              </ol>
            </div>
          </div>
        )}

        <div className="results">
          <div className="results-head">
            <h2>{effectiveRole ? tr(`推薦你玩的${ROLE_LABEL[effectiveRole]}`, `Recommended ${ROLE_LABEL[effectiveRole]}`) : tr('推薦英雄', 'Recommended heroes')}</h2>
            <p className="muted">
              {tr(`勝率：${REGION_LABEL[region]}競技，${statsLabel}`, `Win rates: ${REGION_LABEL[region]} Competitive, ${statsLabel}`)}
              {rankLow && (
                <>
                  {tr('（這場牌位 ', ' (this match: ')}
                  <RankRange low={rankLow} high={vision.match?.rankHigh} />
                  {tr('）', ')')}
                </>
              )}
              {!effectiveRole && (
                <>
                  <br />
                  <Phrases
                    text={tr(
                      `選「我要玩」或排滿 ${allyMax} 位隊友，就只看你那個位置`,
                      `Pick “I play” or fill all ${allyMax} teammates to see only your role`,
                    )}
                  />
                </>
              )}
            </p>
          </div>
          {stats === undefined ? (
            <p className="state muted">{tr('計算中…', 'Calculating…')}</p>
          ) : effectiveRole ? (
            <ol className="rec-list">
              {recs.slice(0, TOP_N).map((r, i) => (
                <RecCard key={r.hero.id} rec={r} rank={i + 1} heroById={heroById} mapName={mapLabel} line perks={perks?.heroes[r.hero.id]} />
              ))}
            </ol>
          ) : (
            <div className="rec-columns">
              {ROLE_ORDER.map((role) => (
                <div key={role}>
                  <h3 className={`role-${role}`}>
                    <RoleIcon role={role} size={18} />
                    {ROLE_LABEL[role]}
                  </h3>
                  <ol className="rec-list">
                    {byRole(role)
                      .slice(0, TOP_N)
                      .map((r, i) => (
                        <RecCard key={r.hero.id} rec={r} rank={i + 1} heroById={heroById} mapName={mapLabel} line perks={perks?.heroes[r.hero.id]} />
                      ))}
                  </ol>
                </div>
              ))}
            </div>
          )}
        </div>

      </div>

      <div className="filters draft-filters">
        <div className="field">
          <span id="draft-mode">{tr('模式', 'Mode')}</span>
          <div className="seg" role="radiogroup" aria-labelledby="draft-mode">
            {(['5v5', '6v6'] as const).map((q) => (
              <button key={q} role="radio" aria-checked={(q === '6v6') === six} onClick={() => setMode(q)}>
                {q}
              </button>
            ))}
          </div>
        </div>
        <label className="field">
          <span>{tr('地圖', 'Map')}</span>
          <select value={map} onChange={(e) => set({ map: e.target.value, pt: '' })}>
            <option value="">{tr('不指定', 'Any')}</option>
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
        {pointOpts.length > 0 && (
          <label className="field">
            <span>{tr('點位', 'Point')}</span>
            <select value={point} onChange={(e) => choosePoint(e.target.value)}>
              <option value="">{tr('整張地圖', 'Whole map')}</option>
              {pointOpts.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          <span>{tr('地區', 'Region')}</span>
          <select value={region} onChange={(e) => set({ region: e.target.value })}>
            {Object.entries(REGION_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{tr('階級', 'Rank')}</span>
          <select value={map ? 'All' : tier} disabled={!!map} onChange={(e) => set({ tier: e.target.value })} title={map ? tr('選了地圖時，勝率使用該地圖所有階級的數據', 'With a map selected, win rates use that map across all ranks') : undefined}>
            {Object.entries(TIER_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <div className="field">
          <span id="my-role">{tr('我要玩', 'I play')}</span>
          <div className="seg my-role" role="radiogroup" aria-labelledby="my-role">
            {(['auto', ...ROLE_ORDER] as MyRole[]).map((r) => (
              <button key={r} role="radio" aria-checked={myRole === r} onClick={() => setMyRole(r)} className={r === 'auto' ? undefined : `role-${r}`}>
                {r !== 'auto' && <RoleIcon role={r} size={15} />}
                {r === 'auto' ? tr('不限', 'Any') : ROLE_LABEL[r]}
              </button>
            ))}
          </div>
        </div>
      </div>

      {isDesktop && <VisionPanel vision={vision} meta={meta} op={op} heroById={heroById} />}

      {bans.length > 0 && (
        <div className="bans-row">
          <span className="muted">{tr('已禁用', 'Banned')}</span>
          {bans.map((id) => {
            const h = heroById.get(id)!
            return (
              <button key={id} className="ban-chip" title={tr(`取消禁用 ${h.name}`, `Unban ${h.name}`)} onClick={() => set({ b: bans.filter((x) => x !== id).join(',') })}>
                <img src={h.portrait} alt="" />
                {h.name}
              </button>
            )
          })}
        </div>
      )}

      <div className="teams">
        {(['ally', 'enemy'] as Team[]).map((t) => (
          <div
            key={t}
            className={`team team-${t}${active === t ? ' is-active' : ''}`}
            onClick={() => setActive(t)}
          >
            <div className="team-head">
              <button className="team-pick" aria-pressed={active === t} onClick={() => setActive(t)}>
                {active === t ? tr(`正在選${TEAM_LABEL[t]}`, `Picking ${TEAM_LABEL[t].toLowerCase()}`) : tr(`改選${TEAM_LABEL[t]}`, `Pick ${TEAM_LABEL[t].toLowerCase()}`)}
              </button>
              <h2>{TEAM_LABEL[t]}</h2>
              {t === 'ally' && !effectiveRole && <span className="team-hint muted">{tr('你在其中一個空位', 'You’re in one of the open slots')}</span>}
              {teamIds(t).length > 0 && (
                <button
                  className="link"
                  onClick={(e) => {
                    e.stopPropagation()
                    set({ [t === 'ally' ? 'a' : 'e']: '' })
                  }}
                >
                  {tr('清空', 'Clear')}
                </button>
              )}
            </div>
            <div className="slots">
              {six ? (
                // 6v6：6 格不分職責，依肉盾、攻擊、輔助排
                (() => {
                  const ids = ROLE_ORDER.flatMap((r) => teamIds(t).filter((id) => roleOf(id) === r))
                  const me = t === 'ally' && effectiveRole
                  const empties = teamSize - ids.length - (me ? 1 : 0)
                  return [
                    ...ids.map((id) => <TeamSlot key={id} h={heroById.get(id)!} guessed={guessed.has(id)} onRemove={() => toggle(t, id)} />),
                    me ? (
                      <MeSlot
                        key="me"
                        role={effectiveRole}
                        ghost={recs.find((x) => x.hero.role === effectiveRole)?.hero}
                        current={current?.role === effectiveRole ? current : undefined}
                      />
                    ) : null,
                    ...Array.from({ length: Math.max(0, empties) }, (_, i) => (
                      <div key={`empty-${i}`} className="slot empty">
                        <span>{tr('空位', 'Open')}</span>
                      </div>
                    )),
                  ]
                })()
              ) : ROLE_ORDER.flatMap((r) => {
                const ids = teamIds(t).filter((id) => roleOf(id) === r)
                const n = slotsOf[r]
                const meSlot = t === 'ally' && effectiveRole === r
                return Array.from({ length: n }, (_, i) => {
                  if (meSlot && i === n - 1) {
                    const ghost = recs.find((x) => x.hero.role === r)?.hero
                    return <MeSlot key={`${r}-me`} role={r} ghost={ghost} current={current?.role === r ? current : undefined} />
                  }
                  const id = ids[i]
                  const h = id ? heroById.get(id) : undefined
                  return h ? (
                    <TeamSlot key={id} h={h} guessed={guessed.has(id)} onRemove={() => toggle(t, id)} />
                  ) : (
                    <div key={`${r}-${i}`} className={`slot empty role-${r}`}>
                      <RoleIcon role={r} size={26} />
                      <span>{ROLE_LABEL[r]}</span>
                    </div>
                  )
                })
              })}
            </div>
          </div>
        ))}
      </div>

      <HeroGrid
        heroes={meta.heroes}
        hint={
          <>
            {tr('點英雄加入', 'Click a hero to add to ')}
            <strong className={`team-word team-${active}`}>{TEAM_LABEL[active]}</strong>
            {tr('，再點一次移除', '; click again to remove')}
          </>
        }
        pressed={(h) => teamIds(active).includes(h.id)}
        classFor={(h) => `${allies.includes(h.id) ? 'in-ally' : ''} ${enemies.includes(h.id) ? 'in-enemy' : ''}`}
        disabledReason={(h) =>
          canAdd(active, h)
            ? null
            : bans.includes(h.id)
              ? tr(`${h.name} 已被禁用`, `${h.name} is banned`)
              : teamIds(active).length >= (active === 'ally' ? allyMax : teamSize)
                ? tr(`${TEAM_LABEL[active]}已滿`, `${TEAM_LABEL[active]} is full`)
                : six
                  ? tr(`${TEAM_LABEL[active]}最多 2 個肉盾`, `${TEAM_LABEL[active]} can have at most 2 tanks`)
                  : tr(`${TEAM_LABEL[active]}的${ROLE_LABEL[h.role]}已滿`, `${TEAM_LABEL[active]} already has its ${ROLE_LABEL[h.role]}`)
        }
        onPick={(h) => toggle(active, h.id)}
      />

      <p className="credit muted">
        {tr('克制、配合、地圖分數與英雄分級來自', 'Counter, synergy and map scores and hero tiers from')}{' '}
        <a href="https://overpicker.com" target="_blank" rel="noreferrer">
          Overpicker
        </a>
        {tr('；原因說明由', '; reasons compiled by')}{' '}
        <a href="https://github.com/cyrus123456/Overwatch-2-Hero-Counters" target="_blank" rel="noreferrer">
          cyrus123456 / Overwatch-2-Hero-Counters
        </a>
        {tr(' 整理；威能投票比例來自', '; perk vote shares from')}{' '}
        <a href={tr('https://owperks.com/zh-TW', 'https://owperks.com/en')} target="_blank" rel="noreferrer">
          OWPerks
        </a>
        {tr('，謝謝！勝率、選用率、禁用率為官方統計。', '. Thank you! Win, pick and ban rates are official statistics.')}
      </p>
    </section>
  )
}

function groupMaps(meta: Meta) {
  const g = new Map<string, Meta['maps']>()
  for (const m of meta.maps) g.set(m.modeName, [...(g.get(m.modeName) ?? []), m])
  return [...g]
}

/** 自己的位置：知道你正在玩誰就顯示那隻；不知道就顯示目前最推薦的（加「？」） */
function TeamSlot({ h, guessed, onRemove }: { h: Hero; guessed: boolean; onRemove: () => void }) {
  return (
    <button
      className={`slot filled${guessed ? ' guessed' : ''}`}
      style={{ '--hero': h.color } as CSSProperties}
      onClick={(e) => {
        e.stopPropagation()
        onRemove()
      }}
      title={guessed ? tr(`${h.name}（粗略比對，可能不準）：點一下移除`, `${h.name} (rough match, may be wrong): click to remove`) : tr(`移除 ${h.name}`, `Remove ${h.name}`)}
    >
      <img src={h.portrait} alt="" />
      <span>{h.name}</span>
    </button>
  )
}

function MeSlot({ role, ghost, current }: { role: Role | null; ghost?: Hero; current?: Hero }) {
  if (current) {
    return (
      <div
        className={`slot me current role-${current.role}`}
        style={{ '--hero': current.color } as CSSProperties}
        title={
          tr(`你正在玩${current.name}`, `You’re playing ${current.name}`) +
          (ghost && ghost.id !== current.id ? tr(`；目前最推薦：${ghost.name}`, `; top pick right now: ${ghost.name}`) : '')
        }
      >
        <img src={current.portrait} alt="" />
        <span>{tr('你：', 'You: ')}{current.name}</span>
      </div>
    )
  }
  return (
    <div className={`slot me${role ? ` role-${role}` : ''}`} title={ghost ? tr(`目前最推薦：${ghost.name}`, `Top pick right now: ${ghost.name}`) : undefined}>
      {ghost ? <img src={ghost.portrait} alt="" /> : role ? <RoleIcon role={role} size={26} /> : null}
      <span>{tr('你', 'You')}{ghost ? tr(`：${ghost.name}？`, `: ${ghost.name}?`) : ''}</span>
    </div>
  )
}

/** 說明文字只在標點後面換行，不會把一個詞拆成兩行（例如「優／先」） */
function Phrases({ text }: { text: string }) {
  const parts = text.match(/[^、，：]+[、，：]?/g) ?? [text]
  return (
    <>
      {parts.map((p, i) => (
        <span key={i} className="nobr">
          {p}
        </span>
      ))}
    </>
  )
}
