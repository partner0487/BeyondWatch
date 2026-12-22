import { useEffect, useState } from 'react'
import { ROLE_LABEL, ROLE_ORDER } from '../data/labels.ts'
import type { Hero, Meta, Overpicker } from '../data/stats.ts'
import type { PendingFace, Vision } from '../lib/vision.ts'
import { bannerToPoint, letterToPoint, pointShort } from '../lib/points.ts'
import { isAutostart, setAutostart } from '../lib/desktop.ts'
import './VisionPanel.css'

type Props = { vision: Vision; meta: Meta; op: Overpicker; heroById: Map<string, Hero> }

/** 桌面版：按住 Tab 自動辨識的開關、狀態，以及「教它認英雄」 */
export default function VisionPanel({ vision, meta, op, heroById }: Props) {
  const { settings, update, status, match, pending } = vision
  const [teach, setTeach] = useState(false)
  // 開機自動啟動：狀態存在 Windows（登錄檔的啟動項目），不是網頁設定
  const [autostart, setAutostartState] = useState<boolean | null>(null)
  useEffect(() => {
    isAutostart().then(setAutostartState, () => {})
  }, [])

  let state: { text: string; tone: 'ok' | 'warn' | 'idle' }
  if (!settings.enabled) state = { text: '已關閉', tone: 'idle' }
  else if (!status?.ready) state = { text: '準備中…', tone: 'idle' }
  else if (status.lastError) state = { text: status.lastError, tone: 'warn' }
  else if (match) state = { text: `已辨識 ${status.scans} 次　擷取 ${match.captureMs} ms、辨識 ${match.analyzeMs} ms`, tone: 'ok' }
  else state = { text: settings.testMode ? '測試模式：在任何視窗按 Tab 都會辨識' : '遊戲中按住 Tab 看計分面板，就會自動辨識', tone: 'idle' }

  const me = match?.me != null ? match.ally[match.me]?.hero : null
  const meHero = me ? heroById.get(me) : undefined
  const mapName = match?.map ? meta?.maps.find((m) => m.id === match.map)?.name : undefined
  const pointName = match?.map && match.point ? letterToPoint(match.map, match.point) : null
  const bannerPoint = match?.map ? bannerToPoint(op, match.map, match.sub, match.side) : null

  return (
    <div className="vision">
      <div className="vision-row">
        <label className="switch">
          <input type="checkbox" checked={settings.enabled} onChange={(e) => update({ enabled: e.target.checked })} />
          <span>自動偵測（Tab 計分面板）</span>
        </label>
        <span className={`vision-state ${state.tone}`}>{state.text}</span>
      </div>

      {settings.enabled && (
        <>
          <div className="vision-row vision-opts">
            <label className="check">
              <input type="checkbox" checked={settings.autoFill} onChange={(e) => update({ autoFill: e.target.checked })} />
              自動填入陣容
            </label>
            <label className="check" title="按住 Tab 時在計分面板右邊顯示推薦英雄與威能，單螢幕不用切出遊戲">
              <input type="checkbox" checked={settings.overlay} onChange={(e) => update({ overlay: e.target.checked })} />
              Tab 浮動視窗
            </label>
            <label className="check" title="不限鬥陣特攻視窗：播影片測試用">
              <input type="checkbox" checked={settings.testMode} onChange={(e) => update({ testMode: e.target.checked })} />
              測試模式
            </label>
            <label className="check" title="每次辨識都保存整張畫面，回報辨識錯誤時用">
              <input type="checkbox" checked={settings.saveSamples} onChange={(e) => update({ saveSamples: e.target.checked })} />
              保存截圖
            </label>
            {autostart !== null && (
              <label className="check" title="開機後自動開啟 BeyondWatch（視窗先縮到工作列）">
                <input
                  type="checkbox"
                  checked={autostart}
                  onChange={(e) => {
                    const on = e.target.checked
                    setAutostartState(on)
                    setAutostart(on).catch(() => isAutostart().then(setAutostartState, () => {}))
                  }}
                />
                開機自動啟動
              </label>
            )}
            <button className="link" onClick={() => void vision.reset()}>
              新的一場
            </button>
            <button className="link" onClick={() => void vision.openFolder()}>
              開啟資料夾
            </button>
          </div>

          {match && (
            <div className="vision-row vision-found">
              {mapName && <span className="chip">地圖：{mapName}</span>}
              {!match.board && match.myRole && <span className="chip">預選：你是{ROLE_LABEL[match.myRole]}</span>}
              {!match.board && match.prefs.slice(1).some(Boolean) && (
                <span className="chip" title="預選畫面隊友的偏好英雄，不一定會選">
                  隊友偏好：
                  {match.prefs.slice(1).map((id, i) => {
                    const h = id ? heroById.get(id) : undefined
                    return h ? <img key={i} src={h.portrait} alt={h.name} title={h.name} /> : null
                  })}
                </span>
              )}
              {bannerPoint ? (
                <span className="chip" title="回合開始時左上角的橫幅">
                  回合：{pointShort(bannerPoint)}
                </span>
              ) : (
                match.sub && (
                  <span className="chip warn">子地圖「{match.sub}」：第一次遇到，請在上方「點位」選一次，之後會記住</span>
                )
              )}
              {match.point &&
                !bannerPoint &&
                (pointName ? (
                  <span className="chip">
                    控制點 {match.point}：{pointShort(pointName)}
                  </span>
                ) : (
                  !match.sub && <span className="chip warn">控制點 {match.point}：第一次遇到，請在上方「點位」選目前的子地圖，之後會記住</span>
                ))}
              {meHero && (
                <span className="chip">
                  你：<img src={meHero.portrait} alt="" />
                  {meHero.name}
                </span>
              )}
              {match.bans.length > 0 && (
                <span className="chip ban">
                  被禁：
                  {match.bans.map((id) => {
                    const h = heroById.get(id)
                    return h ? <img key={id} src={h.portrait} alt={h.name} title={h.name} /> : null
                  })}
                </span>
              )}
              {[...match.ally, ...match.enemy].some((s) => s.hero && !s.sure) && (
                <span className="muted small">虛線框：還沒學過的頭像，是粗略比對的結果</span>
              )}
            </div>
          )}

          {pending.length > 0 && (
            <div className="vision-teach">
              <button className="link" onClick={() => setTeach(!teach)}>
                {teach ? '收起' : `教它認英雄（${pending.length} 張待確認）`}
              </button>
              {teach && (
                <>
                  <p className="muted small">
                    這些頭像還沒學過，目前是粗略猜的。選對英雄按確定，之後就能準確辨識；每隻英雄教一次就夠了。
                  </p>
                  <div className="teach-grid">
                    {pending.map((p) => (
                      <TeachCard key={p.file} face={p} meta={meta} onLabel={vision.label} onDiscard={vision.discard} />
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}

function TeachCard({
  face,
  meta,
  onLabel,
  onDiscard,
}: {
  face: PendingFace
  meta: Meta
  onLabel: (file: string, hero: string) => Promise<void>
  onDiscard: (file: string) => Promise<void>
}) {
  const [hero, setHero] = useState(face.guess)
  return (
    <div className="teach-card">
      <img src={face.src} alt="待確認的頭像" />
      <select value={hero} onChange={(e) => setHero(e.target.value)} aria-label="這是哪隻英雄">
        <option value="">選擇英雄</option>
        {ROLE_ORDER.map((r) => (
          <optgroup key={r} label={ROLE_LABEL[r]}>
            {meta.heroes
              .filter((h) => h.role === r)
              .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'))
              .map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
      <div className="teach-actions">
        <button disabled={!hero} onClick={() => void onLabel(face.file, hero)}>
          確定
        </button>
        <button className="link" onClick={() => void onDiscard(face.file)}>
          刪除
        </button>
      </div>
    </div>
  )
}
