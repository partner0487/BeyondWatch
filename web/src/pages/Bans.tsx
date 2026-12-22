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

  if (error) return <p className="state error">讀取資料失敗：{error}</p>
  if (!meta || !idx) return <p className="state muted">載入中…</p>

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
  const statsLabel = map ? `${mapName}，所有階級` : `${TIER_LABEL[tier]}，所有地圖`

  return (
    <section className="bans">
      <header>
        <h1>禁用推薦</h1>
        <p className="muted">設定你常玩的英雄，推薦競技模式該禁誰：版本強勢、又剛好克制你的英雄優先。</p>
      </header>

      <div className="filters">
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
          <select value={map ? 'All' : tier} disabled={!!map} onChange={(e) => set({ tier: e.target.value })}>
            {Object.entries(TIER_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>地圖</span>
          <select value={map} onChange={(e) => set({ map: e.target.value })}>
            <option value="">不指定</option>
            {meta.maps.map((m) => (
              <option key={m.id} value={m.id}>
                {m.modeName}：{m.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="pool">
        <div className="pool-head">
          <h2>
            我的常用英雄 <small className="muted">{myPool.length} / {MAX_POOL}</small>
          </h2>
          <div className="pool-actions">
            {myPool.length > 0 && (
              <button className="link" onClick={() => setPool([])}>
                清空
              </button>
            )}
            <button className="btn" onClick={() => setOpen(!open)}>
              {open ? '完成' : '編輯'}
            </button>
          </div>
        </div>
        {poolFromPlayer(myPool, player) ? (
          <p className="muted pool-src">
            依 BattleTag {player!.name ?? player!.tag} 的{player!.source === 'competitive' ? '競技' : ''}遊玩時間自動帶入，每 6 小時更新；手動改過就不會再被覆蓋。
          </p>
        ) : player?.status === 'private' ? (
          <div className="pool-private">
            BattleTag {player.tag} 的<b>生涯資料沒有公開</b>，沒辦法自動帶入常用英雄。改成公開：
            <PublicProfileSteps />
          </div>
        ) : (
          !player && (
            <p className="muted pool-src">
              也可以
              <button className="link" onClick={() => window.dispatchEvent(new Event(OPEN_PLAYER_MENU))}>
                用 BattleTag 登入
              </button>
              ，自動帶入你競技最常玩的英雄。
            </p>
          )
        )}
        {myPool.length === 0 ? (
          <p className="muted pool-empty">還沒設定。從下面點選你常玩的英雄（存在這台裝置的瀏覽器裡）。</p>
        ) : (
          <div className="pool-chips">
            {myPool.map((id) => {
              const h = heroById.get(id)!
              return (
                <button key={id} className="chip" style={{ '--hero': h.color } as CSSProperties} onClick={() => toggle(id)} title={`移除 ${h.name}`}>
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
            hint="點英雄加入或移除常用英雄"
            pressed={(h) => myPool.includes(h.id)}
            classFor={(h) => (myPool.includes(h.id) ? 'in-pool' : '')}
            disabledReason={(h) => (myPool.includes(h.id) || myPool.length < MAX_POOL ? null : `最多 ${MAX_POOL} 隻`)}
            onPick={(h) => toggle(h.id)}
          />
        )}
      </div>

      <div className="results">
        <div className="results-head">
          <h2>推薦禁用</h2>
          <p className="muted">
            數據：{REGION_LABEL[region]}競技，{statsLabel}
            {myPool.length === 0 && !myPref && '　‧　沒設定常用英雄，只看版本強度'}
          </p>
          {(myPref || teamPrefs.length > 0) && (
            <p className="muted">
              {myPref && `這場你想玩${heroById.get(myPref)!.name}，一起算進去`}
              {myPref && teamPrefs.length > 0 && '　‧　'}
              {teamPrefs.length > 0 && `隊友想玩${teamPrefs.map((id) => heroById.get(id)!.name).join('、')}，不推薦禁`}
            </p>
          )}
        </div>
        {stats === undefined ? (
          <p className="state muted">計算中…</p>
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
          <h2>你的英雄怕誰</h2>
          <p className="muted">每隻常用英雄最怕的對手，以及被禁掉的機率（官方禁用率）。</p>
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
                      <span className={`ban-chance${ban >= 15 ? ' high' : ''}`} title="官方禁用率">
                        被禁 {ban.toFixed(1)}%
                      </span>
                    )}
                  </div>
                  {foes.length === 0 ? (
                    <p className="muted fear-none">沒有明顯剋星</p>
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
                              {f.reason && <>：{f.reason}</>}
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
        克制、配合、地圖分數與英雄分級來自{' '}
        <a href="https://overpicker.com" target="_blank" rel="noreferrer">
          Overpicker
        </a>
        ；原因說明由{' '}
        <a href="https://github.com/cyrus123456/Overwatch-2-Hero-Counters" target="_blank" rel="noreferrer">
          cyrus123456 / Overwatch-2-Hero-Counters
        </a>{' '}
        整理，謝謝！勝率、選用率、禁用率為官方統計。
      </p>
    </section>
  )
}
