import { useEffect, useState, type CSSProperties } from 'react'
import { perkIcon } from '../data/stats.ts'
import { loadOverlay, type OverlayData, type OverlayPerk } from '../lib/overlay.ts'
import './Overlay.css'

const ROLE_SHORT: Record<string, string> = { tank: '坦', damage: '輸出', support: '輔助' }

/** 桌面版按住 Tab 時的浮動小視窗（只顯示，不能點；視窗由桌面程式控制顯示、隱藏） */
export default function Overlay() {
  const [data, setData] = useState<OverlayData | null>(loadOverlay)

  useEffect(() => {
    let off: (() => void) | undefined
    let alive = true
    import('@tauri-apps/api/event').then(async ({ listen }) => {
      const un = await listen<OverlayData>('overlay-data', (e) => setData(e.payload))
      // 每次按 Tab 再從 localStorage 讀一次（主視窗剛重新整理過、事件可能漏掉）
      const un2 = await listen<boolean>('overlay-tab', (e) => {
        if (e.payload) setData((d) => loadOverlay() ?? d)
      })
      const stop = () => {
        un()
        un2()
      }
      if (alive) off = stop
      else stop()
    })
    return () => {
      alive = false
      off?.()
    }
  }, [])

  if (!data || (!data.recs.length && !data.current)) {
    return (
      <div className="ov">
        <div className="ov-head">
          <span className="ov-brand">BEYOND<b>WATCH</b></span>
        </div>
        <p className="ov-empty">打開「陣容推薦」頁後，這裡會顯示推薦英雄與威能</p>
      </div>
    )
  }
  return (
    <div className="ov">
      <div className="ov-head">
        <span className="ov-brand">BEYOND<b>WATCH</b></span>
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
      {data.current && (data.current.minor || data.current.major) && (
        <section style={{ '--hero': data.current.color } as CSSProperties}>
          <h3>
            <img className="ov-cur" src={data.current.portrait} alt="" />
            {data.current.name} 推薦威能
          </h3>
          <PerkLine label="次要" p={data.current.minor} />
          <PerkLine label="主要" p={data.current.major} />
        </section>
      )}
    </div>
  )
}

function PerkLine({ label, p }: { label: string; p: OverlayPerk | null }) {
  if (!p) return null
  return (
    <div className="ov-perk">
      <span className="ov-perk-type">{label}</span>
      <img src={perkIcon(p.id)} alt="" />
      <span className="ov-perk-name">{p.name}</span>
      <span className="ov-perk-pct">{p.pct}%</span>
    </div>
  )
}
