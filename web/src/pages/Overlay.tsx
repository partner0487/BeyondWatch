import { useEffect, useState, type CSSProperties } from 'react'
import Brand from '../components/Brand.tsx'
import { perkIcon } from '../data/stats.ts'
import { loadOverlay, type OverlayBan, type OverlayData, type OverlayPerk } from '../lib/overlay.ts'
import './Overlay.css'
import { t } from '../lib/i18n.ts'

const ROLE_SHORT: Record<string, string> = { tank: t('坦', 'Tank'), damage: t('輸出', 'DPS'), support: t('輔助', 'Support') }

/** 桌面版按住 Tab 時的浮動小視窗（只顯示，不能點；視窗由桌面程式控制顯示、隱藏） */
export default function Overlay() {
  const [data, setData] = useState<OverlayData | null>(loadOverlay)
  // 禁用投票畫面：視窗蓋滿整個螢幕（桌面程式送 overlay-ban）
  const [banMode, setBanMode] = useState(false)

  useEffect(() => {
    document.documentElement.classList.toggle('ov-ban-mode', banMode)
  }, [banMode])

  useEffect(() => {
    let off: (() => void) | undefined
    let alive = true
    import('@tauri-apps/api/event').then(async ({ listen }) => {
      const un = await listen<OverlayData>('overlay-data', (e) => setData(e.payload))
      // 每次按 Tab 再從 localStorage 讀一次（主視窗剛重新整理過、事件可能漏掉）
      const un2 = await listen<boolean>('overlay-tab', (e) => {
        if (e.payload) setData((d) => loadOverlay() ?? d)
      })
      const un3 = await listen<boolean>('overlay-ban', (e) => {
        setBanMode(e.payload)
        if (e.payload) setData((d) => loadOverlay() ?? d)
      })
      const stop = () => {
        un()
        un2()
        un3()
      }
      if (alive) off = stop
      else stop()
    })
    return () => {
      alive = false
      off?.()
    }
  }, [])

  if (banMode) return <BanLayer ban={data?.ban ?? null} />
  if (!data || (!data.recs.length && !data.current)) {
    return (
      <div className="ov">
        <div className="ov-head">
          <Brand className="ov-brand" />
        </div>
        <p className="ov-empty">
          {t(
            '按住 Tab 看計分面板，或在主視窗選好雙方陣容後，這裡會顯示推薦英雄與威能',
            'Hold Tab to view the scoreboard, or set both teams in the main window, and recommended heroes and perks will show here',
          )}
        </p>
      </div>
    )
  }
  return (
    <div className="ov">
      <div className="ov-head">
        <Brand className="ov-brand" />
        {data.title && <span className="ov-title">{data.title}</span>}
      </div>
      {data.recs.length > 0 && (
        <section>
          <h3>{data.heading}</h3>
          <ol className="ov-recs">
            {data.recs.map((r, i) => (
              <li key={r.id} style={{ '--hero': r.color } as CSSProperties}>
                <span className="ov-rank">{i + 1}</span>
                <img src={r.portrait} alt="" />
                <div className="ov-rec-text">
                  <div className="ov-rec-head">
                    <strong>{r.name}</strong>
                    {r.role && <span className="ov-role">{ROLE_SHORT[r.role]}</span>}
                    <span className={`ov-score ${r.score >= 0 ? 'pos' : 'neg'}`}>
                      {r.score >= 0 ? '+' : '−'}
                      {Math.abs(r.score).toFixed(1)}
                    </span>
                  </div>
                  <span className="ov-summary">{r.summary}</span>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}
      {data.current && (perkList(data.current.minor).length > 0 || perkList(data.current.major).length > 0) && (
        <section style={{ '--hero': data.current.color } as CSSProperties}>
          <h3>
            <img className="ov-cur" src={data.current.portrait} alt="" />
            {t(`${data.current.name} 推薦威能`, `${data.current.name} perks`)}
          </h3>
          <PerkRow label={t('次要', 'Minor')} ps={perkList(data.current.minor)} />
          <PerkRow label={t('主要', 'Major')} ps={perkList(data.current.major)} />
        </section>
      )}
    </div>
  )
}

/** 1080p 座標換成視窗（蓋滿整個螢幕）的比例 */
const vw = (x: number) => `${(x / 1920) * 100}vw`
const vh = (y: number) => `${(y / 1080) * 100}vh`

/** 禁用投票畫面：左下角列推薦禁用，推薦的英雄格子畫框（框上標名次） */
function BanLayer({ ban }: { ban: OverlayBan | null }) {
  return (
    <div className="ov-ban-layer">
      {ban?.marks.map((m) => (
        <div key={m.rank} className="ov-mark" style={{ left: vw(m.x), top: vh(m.y), width: vw(m.w), height: vh(m.h) }}>
          <span className="ov-mark-rank">{m.rank}</span>
        </div>
      ))}
      <div className="ov ov-ban-panel">
        <div className="ov-head">
          <Brand className="ov-brand" />
          <span className="ov-title">{t('推薦禁用', 'Ban picks')}</span>
        </div>
        {ban?.recs.length ? (
          <>
            <ol className="ov-recs">
              {ban.recs.map((r, i) => (
                <li key={r.id} style={{ '--hero': r.color } as CSSProperties}>
                  <span className="ov-rank">{i + 1}</span>
                  <img src={r.portrait} alt="" />
                  <div className="ov-rec-text">
                    <div className="ov-rec-head">
                      <strong>{r.name}</strong>
                      {r.team && <span className="ov-team">{t('隊伍在投', 'Team voting')}</span>}
                      <span className="ov-score pos">+{Math.max(0, r.score).toFixed(1)}</span>
                    </div>
                    <span className="ov-summary">{r.summary}</span>
                  </div>
                </li>
              ))}
            </ol>
            {ban.team.length > 0 && <p className="ov-team-line">{t('隊伍正在投：', 'Team is voting: ')}{ban.team.join(t('、', ', '))}</p>}
          </>
        ) : (
          <p className="ov-empty">{t('正在讀取禁用畫面，推薦禁用馬上出來', 'Reading the ban screen — ban picks coming up')}</p>
        )}
      </div>
    </div>
  )
}

/** 舊版存在 localStorage 的是單一個威能（不是陣列），當作沒有 */
const perkList = (ps: OverlayPerk[] | OverlayPerk | null | undefined): OverlayPerk[] => (Array.isArray(ps) ? ps : [])

/** 一層威能：兩個左右並排（OWPerks 上面的在左），票數較低的暗掉 */
function PerkRow({ label, ps }: { label: string; ps: OverlayPerk[] }) {
  if (!ps.length) return null
  const best = Math.max(...ps.map((p) => p.pct))
  return (
    <div className="ov-perk-row">
      <span className="ov-perk-type">{label}</span>
      <div className="ov-perk-pair">
        {ps.map((p) => (
          <div key={p.id} className={`ov-perk${p.pct < best ? ' dim' : ' best'}`}>
            <img src={perkIcon(p.id)} alt="" />
            <div className="ov-perk-text">
              <span className="ov-perk-name">{p.name}</span>
              <span className="ov-perk-pct">{p.pct}%</span>
            </div>
            <span className="ov-perk-bar" style={{ width: `${p.pct}%` }} />
          </div>
        ))}
      </div>
    </div>
  )
}
