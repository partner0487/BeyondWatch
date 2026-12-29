import { useEffect, useMemo, useState, type CSSProperties, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router'
import { NotFoundHelp, OPEN_PLAYER_MENU, PublicProfileSteps } from '../components/PlayerMenu.tsx'
import { RankBadge } from '../components/RankRange.tsx'
import RoleIcon from '../components/RoleIcon.tsx'
import { ROLE_LABEL } from '../data/labels.ts'
import { loadMeta, type Hero, type Meta, type Role } from '../data/stats.ts'
import { idToTag, overfast, overfastError, tagToId, type PlayerSummary, type StatBlock, type StatsSummary } from '../lib/overfast.ts'
import { isBattleTag, usePlayer } from '../lib/player.ts'
import './Heroes.css'
import './Player.css'
import { LANG, t } from '../lib/i18n.ts'

type Mode = 'competitive' | 'quickplay'
const MODE_LABEL: Record<Mode, string> = { competitive: t('競技對戰', 'Competitive'), quickplay: t('快速對戰', 'Quick Play') }
const ROLE_KEYS = ['tank', 'damage', 'support', 'open'] as const
const ROLE_NAME: Record<string, string> = { ...ROLE_LABEL, open: t('開放', 'Open') }

type Loaded =
  | { state: 'loading' }
  | { state: 'notfound' }
  | { state: 'error'; message: string }
  | { state: 'ok'; summary: PlayerSummary; stats: StatsSummary | null }

type SortKey = 'time' | 'games' | 'win' | 'kda' | 'elim' | 'death' | 'damage' | 'heal'
const COLS: { key: SortKey; label: string; title?: string }[] = [
  { key: 'time', label: t('遊玩時間', 'Time') },
  { key: 'games', label: t('場數', 'Games') },
  { key: 'win', label: t('勝率', 'Win %') },
  { key: 'kda', label: 'KDA', title: t('（擊殺＋助攻）÷ 死亡', '(eliminations + assists) ÷ deaths') },
  { key: 'elim', label: t('擊殺', 'Elims'), title: t('每 10 分鐘', 'Per 10 minutes') },
  { key: 'death', label: t('死亡', 'Deaths'), title: t('每 10 分鐘', 'Per 10 minutes') },
  { key: 'damage', label: t('傷害', 'Damage'), title: t('每 10 分鐘', 'Per 10 minutes') },
  { key: 'heal', label: t('治療', 'Healing'), title: t('每 10 分鐘', 'Per 10 minutes') },
]
const value = (s: StatBlock, k: SortKey): number => {
  const a = s.average ?? {}
  return (
    {
      time: s.time_played,
      games: s.games_played,
      win: s.winrate,
      kda: s.kda,
      elim: a.eliminations,
      death: a.deaths,
      damage: a.damage,
      heal: a.healing,
    }[k] ?? -1
  )
}

const fmtHours = (sec?: number | null) => {
  if (!sec) return t('0 分', '0 min')
  const h = sec / 3600
  return h >= 1 ? `${h >= 100 ? Math.round(h) : h.toFixed(1)}${t(' 小時', ' h')}` : `${Math.round(sec / 60)}${t(' 分', ' min')}`
}
const fmtInt = (n?: number | null) => (n == null ? '–' : Math.round(n).toLocaleString(LANG))
const fmt1 = (n?: number | null) => (n == null ? '–' : n.toFixed(n >= 100 ? 0 : 1))

/** 玩家數據：/player 看自己（要先登入），/player/名字-1234 看任何公開生涯資料的玩家 */
export default function Player() {
  const { id } = useParams()
  const me = usePlayer()
  const navigate = useNavigate()
  const tag = id ? idToTag(decodeURIComponent(id)) : me && me.status !== 'notfound' ? me.tag : null
  const isMe = !!me && !!tag && me.tag.toLowerCase() === tag.toLowerCase()

  const [meta, setMeta] = useState<Meta | null>(null)
  const [mode, setMode] = useState<Mode | null>(null)
  const [data, setData] = useState<{ key: string; v: Loaded } | null>(null)
  const [search, setSearch] = useState('')
  const [searchErr, setSearchErr] = useState<string | null>(null)
  const [sort, setSort] = useState<SortKey>('time')

  useEffect(() => {
    loadMeta().then(setMeta, () => {})
  }, [])

  // 沒選模式時：先看競技，沒打過競技就換快速
  const want = mode ?? 'competitive'
  // 自己的資料在背景更新後（me.fetchedAt 變了），這頁也跟著重讀
  const fresh = isMe ? me.fetchedAt : 0
  const key = tag ? `${tag}|${want}` : ''
  useEffect(() => {
    if (!tag) return
    let alive = true
    const pid = encodeURIComponent(tagToId(tag))
    ;(async () => {
      const sum = await overfast(`/players/${pid}/summary`)
      if (sum.status === 404) return { state: 'notfound' } as Loaded
      if (sum.status !== 200)
        return { state: 'error', message: overfastError(sum.status) } as Loaded
      const st = await overfast(`/players/${pid}/stats/summary?gamemode=${want}`)
      const stats = st.status === 200 ? (st.body as StatsSummary) : null
      return { state: 'ok', summary: sum.body as PlayerSummary, stats } as Loaded
    })()
      .catch(() => ({ state: 'error', message: t('連不到 OverFast，稍後再試', 'Can’t reach OverFast, try again later') }) as Loaded)
      .then((v) => {
        if (!alive) return
        // 自動挑模式：競技沒資料就看快速
        const empty = v.state === 'ok' && !Object.keys(v.stats?.heroes ?? {}).length
        if (empty && mode === null && want === 'competitive') setMode('quickplay')
        // 背景重讀失敗時保留原本顯示的資料
        else setData((prev) => (prev?.key === key && prev.v.state === 'ok' && v.state === 'error' ? prev : { key, v }))
      })
    return () => {
      alive = false
    }
  }, [tag, want, key, mode, fresh])

  const loaded: Loaded = data?.key === key ? data.v : { state: 'loading' }
  const heroById = useMemo(() => new Map(meta?.heroes.map((h) => [h.id, h])), [meta])

  const onSearch = (e: FormEvent) => {
    e.preventDefault()
    if (!isBattleTag(search)) return setSearchErr(t('格式是「名字#數字」，例如 Player#1234', 'Use the format Name#1234'))
    setSearchErr(null)
    setMode(null)
    navigate(`/player/${encodeURIComponent(tagToId(search))}`)
    setSearch('')
  }

  return (
    <div className="player-page">
      <header className="player-top">
        <div>
          <h1>{t('玩家數據', 'Player Stats')}</h1>
          <p className="muted">{t('暴雪官網公開生涯資料裡的英雄時數、勝率與每 10 分鐘數據。', 'Hero time played, win rates and per-10-minute stats from public career profiles on Blizzard’s site.')}</p>
        </div>
        <form className="player-search" onSubmit={onSearch}>
          <input className="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('查詢玩家：名字#1234', 'Look up a player: Name#1234')} spellCheck={false} />
          <button className="pm-go" disabled={!search.trim()}>
            {t('查詢', 'Search')}
          </button>
          {searchErr && <p className="pm-error">{searchErr}</p>}
        </form>
      </header>

      {!tag ? (
        <div className="player-empty">
          <p>
            <button className="pm-go" onClick={() => window.dispatchEvent(new Event(OPEN_PLAYER_MENU))}>
              {t('用 BattleTag 登入', 'Sign in with BattleTag')}
            </button>
          </p>
          <p className="muted">{t('登入後這裡會顯示你自己的數據；也可以在右上方直接查其他玩家。', 'Sign in to see your own stats here, or look up any player at the top right.')}</p>
        </div>
      ) : loaded.state === 'loading' ? (
        <p className="state muted">{t(`讀取 ${tag} 的生涯資料…（第一次查可能要十幾秒）`, `Loading ${tag}’s career profile… (the first lookup can take 10+ seconds)`)}</p>
      ) : loaded.state === 'notfound' ? (
        <div className="player-notfound">
          <NotFoundHelp tag={tag} />
        </div>
      ) : loaded.state === 'error' ? (
        <p className="state error">{loaded.message}</p>
      ) : (
        <Profile
          tag={tag}
          isMe={isMe}
          summary={loaded.summary}
          stats={loaded.stats}
          mode={want}
          setMode={setMode}
          heroById={heroById}
          sort={sort}
          setSort={setSort}
        />
      )}
      <p className="player-credit muted">
        {t('資料來自暴雪官網的公開生涯資料，透過 ', 'Data from public career profiles on Blizzard’s site, read via ')}
        <a href="https://github.com/TeKrop/overfast-api" target="_blank" rel="noreferrer">
          OverFast API
        </a>
        {t(' 讀取；暴雪通常在打完一場後才更新。', '; Blizzard usually updates it after each match.')}
      </p>
    </div>
  )
}

function Profile(props: {
  tag: string
  isMe: boolean
  summary: PlayerSummary
  stats: StatsSummary | null
  mode: Mode
  setMode: (m: Mode) => void
  heroById: Map<string, Hero>
  sort: SortKey
  setSort: (k: SortKey) => void
}) {
  const { summary, stats, heroById, sort } = props
  const comp = summary.competitive?.pc ?? summary.competitive?.console ?? null
  const ranks = ROLE_KEYS.map((r) => [r, comp?.[r]] as const).filter(([, v]) => v && typeof v === 'object') as [string, { division: string; tier: number }][]
  const g = stats?.general ?? null
  const heroes = Object.entries(stats?.heroes ?? {})
    .filter(([id, s]) => s && heroById.has(id) && (s.time_played ?? 0) > 0)
    .map(([id, s]) => [heroById.get(id)!, s!] as const)
    .sort((a, b) => value(b[1], sort) - value(a[1], sort))
  const maxTime = Math.max(1, ...heroes.map(([, s]) => s.time_played ?? 0))
  const isPrivate = !g && !heroes.length

  return (
    <>
      <section className="player-card" style={summary.namecard ? ({ '--namecard': `url("${summary.namecard}")` } as CSSProperties) : undefined}>
        {summary.avatar && <img className="player-avatar" src={summary.avatar} alt="" />}
        <div className="player-id">
          <h2>{summary.username ?? props.tag.split('#')[0]}</h2>
          <div className="player-sub">
            <span>{props.tag}</span>
            {summary.title && <span>{summary.title}</span>}
            {summary.endorsement?.level ? <span>{t('讚賞等級', 'Endorsement')} {summary.endorsement.level}</span> : null}
            {props.isMe && <span className="player-me">{t('你', 'You')}</span>}
          </div>
        </div>
        {ranks.length > 0 && (
          <div className="player-ranks">
            {ranks.map(([r, rk]) => (
              <div key={r} className="player-rank">
                <small>{ROLE_NAME[r]}</small>
                <RankBadge tier={rk.division.charAt(0).toUpperCase() + rk.division.slice(1)} />
                <b>{rk.tier}</b>
              </div>
            ))}
            {typeof comp?.season === 'number' && <small className="player-season">{t(`第 ${comp.season} 賽季`, `Season ${comp.season}`)}</small>}
          </div>
        )}
      </section>

      <div className="filters">
        <div className="field">
          <span>{t('模式', 'Mode')}</span>
          <div className="seg" role="radiogroup">
            {(['competitive', 'quickplay'] as Mode[]).map((m) => (
              <button key={m} role="radio" aria-checked={props.mode === m} onClick={() => props.setMode(m)}>
                {MODE_LABEL[m]}
              </button>
            ))}
          </div>
        </div>
      </div>

      {isPrivate ? (
        <div className="pm-private player-private">
          <b>{t(`沒有${MODE_LABEL[props.mode]}的資料`, `No ${MODE_LABEL[props.mode]} data`)}</b>
          {t('：生涯資料可能沒有公開，或這個模式還沒打過。', ': the career profile may not be public, or this mode hasn’t been played yet.')}
          {props.isMe && (
            <>
              {t('改成公開：', 'To make it public:')}
              <PublicProfileSteps />
            </>
          )}
        </div>
      ) : (
        <>
          {g && (
            <div className="player-tiles">
              <Tile label={t('遊玩時間', 'Time played')} value={fmtHours(g.time_played)} />
              <Tile
                label={t('場數', 'Games')}
                value={fmtInt(g.games_played)}
                sub={t(`${fmtInt(g.games_won)} 勝 ${fmtInt(g.games_lost)} 敗`, `${fmtInt(g.games_won)} W ${fmtInt(g.games_lost)} L`)}
              />
              <Tile label={t('勝率', 'Win rate')} value={g.winrate == null ? '–' : `${g.winrate.toFixed(1)}%`} tone={g.winrate == null ? '' : g.winrate >= 50 ? 'good' : 'bad'} />
              <Tile label="KDA" value={fmt1(g.kda)} />
              <Tile label={t('擊殺／10 分', 'Elims / 10 min')} value={fmt1(g.average?.eliminations)} />
              <Tile label={t('死亡／10 分', 'Deaths / 10 min')} value={fmt1(g.average?.deaths)} />
              <Tile label={t('傷害／10 分', 'Damage / 10 min')} value={fmtInt(g.average?.damage)} />
              <Tile label={t('治療／10 分', 'Healing / 10 min')} value={fmtInt(g.average?.healing)} />
            </div>
          )}

          <div className="player-roles">
            {(['tank', 'damage', 'support'] as Role[]).map((r) => {
              const s = stats?.roles?.[r]
              const share = g?.time_played && s?.time_played ? s.time_played / g.time_played : 0
              return (
                <div key={r} className={`player-role role-${r}`}>
                  <div className="player-role-head">
                    <RoleIcon role={r} />
                    <b>{ROLE_LABEL[r]}</b>
                    <span className="muted">{fmtHours(s?.time_played)}</span>
                  </div>
                  <span className="track">
                    <i style={{ width: `${share * 100}%`, background: 'var(--role)' }} />
                  </span>
                  <div className="player-role-stats muted">
                    <span>{t(`${fmtInt(s?.games_played)} 場`, `${fmtInt(s?.games_played)} games`)}</span>
                    <span className={s?.winrate == null ? '' : s.winrate >= 50 ? 'good' : 'bad'}>{t('勝率', 'Win rate')} {s?.winrate == null ? '–' : `${s.winrate.toFixed(1)}%`}</span>
                    <span>KDA {fmt1(s?.kda)}</span>
                  </div>
                </div>
              )
            })}
          </div>

          <div className="table-wrap">
            <table className="stats-table player-table">
              <thead>
                <tr>
                  <th>{t('英雄', 'Hero')}</th>
                  {COLS.map((c) => (
                    <th key={c.key} aria-sort={sort === c.key ? 'descending' : undefined} title={c.title}>
                      <button onClick={() => props.setSort(c.key)}>{c.label}</button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {heroes.map(([h, s]) => (
                  <tr key={h.id}>
                    <td>
                      <span className="player-hero">
                        <img src={h.portrait} alt="" />
                        <span>
                          {h.name}
                          <small className={`role-${h.role}`}>
                            <RoleIcon role={h.role} /> {ROLE_LABEL[h.role]}
                          </small>
                        </span>
                      </span>
                    </td>
                    <td className="player-time">
                      {fmtHours(s.time_played)}
                      <span className="track">
                        <i style={{ width: `${((s.time_played ?? 0) / maxTime) * 100}%` }} />
                      </span>
                    </td>
                    <td>{fmtInt(s.games_played)}</td>
                    <td className={s.winrate == null || !s.games_played ? '' : s.winrate >= 50 ? 'good' : 'bad'}>{s.winrate == null || !s.games_played ? '–' : `${s.winrate.toFixed(0)}%`}</td>
                    <td>{fmt1(s.kda)}</td>
                    <td>{fmt1(s.average?.eliminations)}</td>
                    <td>{fmt1(s.average?.deaths)}</td>
                    <td>{fmtInt(s.average?.damage)}</td>
                    <td>{fmtInt(s.average?.healing)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  )
}

function Tile({ label, value, sub, tone = '' }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="player-tile">
      <small>{label}</small>
      <b className={tone}>{value}</b>
      {sub && <span className="muted">{sub}</span>}
    </div>
  )
}
