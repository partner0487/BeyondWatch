import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { useSearchParams } from 'react-router'
import HeroGrid from '../components/HeroGrid.tsx'
import RecCard from '../components/RecCard.tsx'
import RoleIcon from '../components/RoleIcon.tsx'
import { REGION_LABEL, ROLE_LABEL, TIER_LABEL } from '../data/labels.ts'
import { loadMeta, loadOverpicker, loadRelations, loadStats, type HeroStat, type Meta, type Query, type Overpicker, type Relations } from '../data/stats.ts'
import { usePool } from '../lib/pool.ts'
import { poolFromPlayer, usePlayer } from '../lib/player.ts'
import { OPEN_PLAYER_MENU, PublicProfileSteps } from '../components/PlayerMenu.tsx'
import { countersOf, indexRelations, recommendBans } from '../lib/recommend.ts'
import { useVisionMatch } from '../lib/vision.ts'
import './Bans.css'
import { isEn, t } from '../lib/i18n.ts'

const DEFAULTS = { region: 'Asia', tier: 'All', map: '' }
const MAX_POOL = 12

export default function Bans() {
  const [params, setParams] = useSearchParams()
  const [meta, setMeta] = useState<Meta | null>(null)
  const [rel, setRel] = useState<Relations | null>(null)
  const [op, setOp] = useState<Overpicker | null>(null)
  const [loaded, setLoaded] = useState<{ key: string; data: Record<string, HeroStat> | null } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pool, setPool] = usePool()
  const player = usePlayer()
  // 桌面版：預選畫面讀到的偏好（第一個是自己）。開打前才用（看過計分面板就是上一場的）
  const vm = useVisionMatch()
  const prefs = vm && !vm.board ? vm.prefs : []
  // 打開頁面時還沒有常用英雄，就直接展開英雄清單
  const [open, setOpen] = useState(() => pool.length === 0)

  const region = (Object.keys(REGION_LABEL).includes(params.get('region') ?? '') ? params.get('region') : DEFAULTS.region) as Query['region']
  const tier = Object.keys(TIER_LABEL).includes(params.get('tier') ?? '') ? params.get('tier')! : DEFAULTS.tier
  const map = meta?.maps.some((m) => m.id === params.get('map')) ? params.get('map')! : ''
  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(window.location.search)
    for (const [k, v] of Object.entries(patch)) {
      if (v === '' || v === DEFAULTS[k as keyof typeof DEFAULTS]) next.delete(k)
      else next.set(k, v)
    }
    setParams(next, { replace: true })
  }

  useEffect(() => {
    Promise.all([loadMeta(), loadOverpicker(), loadRelations().catch(() => null)]).then(
      ([m, o, r]) => {
        setMeta(m)
        setOp(o)
        setRel(r)
      },
      (e: Error) => setError(e.message),
    )
  }, [])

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
  const heroById = useMemo(() => new Map(meta?.heroes.map((h) => [h.id, h]) ?? []), [meta])

  if (error) return <p className="state error">{t('讀取資料失敗：', 'Failed to load data: ')}{error}</p>
  if (!meta || !idx) return <p className="state muted">{t('載入中…', 'Loading…')}</p>

  const myPool = pool.filter((id) => heroById.has(id))
  const toggle = (id: string) => setPool(myPool.includes(id) ? myPool.filter((x) => x !== id) : [...myPool, id])
  // 自己這場想玩的也算常用英雄；隊友想玩的不推薦禁
  const myPref = prefs[0] && heroById.has(prefs[0]) && !myPool.includes(prefs[0]) ? prefs[0] : null
  const teamPrefs = [...new Set(prefs.slice(1).filter((id): id is string => !!id && heroById.has(id)))]
  const bans =
    stats === undefined
      ? []
      : recommendBans({ heroes: meta.heroes, idx, stats, pool: myPref ? [...myPool, myPref] : myPool }).filter(
          (r) => !teamPrefs.includes(r.hero.id),
        )
  const mapName = meta.maps.find((m) => m.id === map)?.name
  const statsLabel = map ? t(`${mapName}，所有階級`, `${mapName}, all ranks`) : t(`${TIER_LABEL[tier]}，所有地圖`, `${TIER_LABEL[tier]}, all maps`)

  return (
    <section className="bans">
      <header>
        <h1>{t('禁用推薦', 'Ban Picks')}</h1>
        <p className="muted">
          {t(
            '設定你常玩的英雄，推薦競技模式該禁誰：版本強勢、又剛好克制你的英雄優先。',
            'Set your main heroes to see who to ban in Competitive: strong heroes that also counter yours come first.',
          )}
        </p>
      </header>

      <div className="filters">
        <label className="field">
          <span>{t('地區', 'Region')}</span>
          <select value={region} onChange={(e) => set({ region: e.target.value })}>
            {Object.entries(REGION_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t('階級', 'Rank')}</span>
          <select value={map ? 'All' : tier} disabled={!!map} onChange={(e) => set({ tier: e.target.value })}>
            {Object.entries(TIER_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t('地圖', 'Map')}</span>
          <select value={map} onChange={(e) => set({ map: e.target.value })}>
            <option value="">{t('不指定', 'Any')}</option>
            {meta.maps.map((m) => (
              <option key={m.id} value={m.id}>
                {m.modeName}
                {t('：', ': ')}
                {m.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="pool">
        <div className="pool-head">
          <h2>
            {t('我的常用英雄', 'My main heroes')} <small className="muted">{myPool.length} / {MAX_POOL}</small>
          </h2>
          <div className="pool-actions">
            {myPool.length > 0 && (
              <button className="link" onClick={() => setPool([])}>
                {t('清空', 'Clear')}
              </button>
            )}
            <button className="btn" onClick={() => setOpen(!open)}>
              {open ? t('完成', 'Done') : t('編輯', 'Edit')}
            </button>
          </div>
        </div>
        {poolFromPlayer(myPool, player) ? (
          <p className="muted pool-src">
            {isEn
              ? `Filled in from ${player!.name ?? player!.tag}’s ${player!.source === 'competitive' ? 'Competitive ' : ''}time played, updated every 6 hours; once you edit it, it won’t be overwritten.`
              : `依 BattleTag ${player!.name ?? player!.tag} 的${player!.source === 'competitive' ? '競技' : ''}遊玩時間自動帶入，每 6 小時更新；手動改過就不會再被覆蓋。`}
          </p>
        ) : player?.status === 'private' ? (
          <div className="pool-private">
            {isEn ? (
              <>
                The <b>career profile</b> of {player.tag} <b>isn’t public</b>, so your heroes can’t be filled in. To make it public:
              </>
            ) : (
              <>
                BattleTag {player.tag} 的<b>生涯資料沒有公開</b>，沒辦法自動帶入常用英雄。改成公開：
              </>
            )}
            <PublicProfileSteps />
          </div>
        ) : (
          !player && (
            <p className="muted pool-src">
              {t('也可以', 'You can also ')}
              <button className="link" onClick={() => window.dispatchEvent(new Event(OPEN_PLAYER_MENU))}>
                {t('用 BattleTag 登入', 'sign in with BattleTag')}
              </button>
              {t('，自動帶入你競技最常玩的英雄。', ' to fill in your most-played Competitive heroes.')}
            </p>
          )
        )}
        {myPool.length === 0 ? (
          <p className="muted pool-empty">
            {t('還沒設定。從下面點選你常玩的英雄（存在這台裝置的瀏覽器裡）。', 'Not set yet. Pick the heroes you play below (saved in this browser).')}
          </p>
        ) : (
          <div className="pool-chips">
            {myPool.map((id) => {
              const h = heroById.get(id)!
              return (
                <button key={id} className="chip" style={{ '--hero': h.color } as CSSProperties} onClick={() => toggle(id)} title={t(`移除 ${h.name}`, `Remove ${h.name}`)}>
                  <img src={h.portrait} alt="" />
                  {h.name}
                </button>
              )
            })}
          </div>
        )}
        {open && (
          <HeroGrid
            heroes={meta.heroes}
            hint={t('點英雄加入或移除常用英雄', 'Click a hero to add or remove it')}
            pressed={(h) => myPool.includes(h.id)}
            classFor={(h) => (myPool.includes(h.id) ? 'in-pool' : '')}
            disabledReason={(h) => (myPool.includes(h.id) || myPool.length < MAX_POOL ? null : t(`最多 ${MAX_POOL} 隻`, `Up to ${MAX_POOL} heroes`))}
            onPick={(h) => toggle(h.id)}
          />
        )}
      </div>

      <div className="results">
        <div className="results-head">
          <h2>{t('推薦禁用', 'Recommended bans')}</h2>
          <p className="muted">
            {t(`數據：${REGION_LABEL[region]}競技，${statsLabel}`, `Stats: ${REGION_LABEL[region]} Competitive, ${statsLabel}`)}
            {myPool.length === 0 && !myPref && t('　‧　沒設定常用英雄，只看版本強度', ' · No main heroes set, so this is meta strength only')}
          </p>
          {(myPref || teamPrefs.length > 0) && (
            <p className="muted">
              {myPref && t(`這場你想玩${heroById.get(myPref)!.name}，一起算進去`, `You want ${heroById.get(myPref)!.name} this game, so it’s included`)}
              {myPref && teamPrefs.length > 0 && t('　‧　', ' · ')}
              {teamPrefs.length > 0 &&
                t(
                  `隊友想玩${teamPrefs.map((id) => heroById.get(id)!.name).join('、')}，不推薦禁`,
                  `Teammates want ${teamPrefs.map((id) => heroById.get(id)!.name).join(', ')}, so they’re not banned`,
                )}
            </p>
          )}
        </div>
        {stats === undefined ? (
          <p className="state muted">{t('計算中…', 'Calculating…')}</p>
        ) : (
          <ol className="rec-list">
            {bans.slice(0, 6).map((r, i) => (
              <RecCard key={r.hero.id} rec={r} rank={i + 1} heroById={heroById} />
            ))}
          </ol>
        )}
      </div>

      {myPool.length > 0 && stats !== undefined && (
        <div className="fears">
          <h2>{t('你的英雄怕誰', 'Who your heroes fear')}</h2>
          <p className="muted">{t('每隻常用英雄最怕的對手，以及被禁掉的機率（官方禁用率）。', 'The toughest counters for each main hero, and how often it gets banned (official ban rate).')}</p>
          <div className="fear-grid">
            {myPool.map((id) => {
              const h = heroById.get(id)!
              const ban = stats?.[id]?.[2]
              const foes = countersOf(id, idx, stats ?? null).slice(0, 3)
              return (
                <div key={id} className="fear" style={{ '--hero': h.color } as CSSProperties}>
                  <div className="fear-head">
                    <img src={h.portrait} alt="" />
                    <div>
                      <strong>{h.name}</strong>
                      <span className={`muted fear-role role-${h.role}`}>
                        <RoleIcon role={h.role} size={13} ring={false} />
                        {ROLE_LABEL[h.role]}
                      </span>
                    </div>
                    {ban != null && (
                      <span className={`ban-chance${ban >= 15 ? ' high' : ''}`} title={t('官方禁用率', 'Official ban rate')}>
                        {t('被禁', 'Banned')} {ban.toFixed(1)}%
                      </span>
                    )}
                  </div>
                  {foes.length === 0 ? (
                    <p className="muted fear-none">{t('沒有明顯剋星', 'No clear counters')}</p>
                  ) : (
                    <ul>
                      {foes.map((f) => {
                        const fh = heroById.get(f.hero)
                        if (!fh) return null
                        return (
                          <li key={f.hero}>
                            <img src={fh.portrait} alt="" />
                            <span>
                              <b>{fh.name}</b>
                              {f.reason && <>{t('：', ': ')}{f.reason}</>}
                            </span>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      <p className="credit muted">
        {t('克制、配合、地圖分數與英雄分級來自', 'Counter, synergy and map scores and hero tiers from')}{' '}
        <a href="https://overpicker.com" target="_blank" rel="noreferrer">
          Overpicker
        </a>
        {t('；原因說明由', '; reasons compiled by')}{' '}
        <a href="https://github.com/cyrus123456/Overwatch-2-Hero-Counters" target="_blank" rel="noreferrer">
          cyrus123456 / Overwatch-2-Hero-Counters
        </a>
        {t(' 整理，謝謝！勝率、選用率、禁用率為官方統計。', '. Thank you! Win, pick and ban rates are official statistics.')}
      </p>
    </section>
  )
}
