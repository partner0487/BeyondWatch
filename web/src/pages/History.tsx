import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import ModeIcon from '../components/ModeIcon.tsx'
import { Seg } from '../components/StatBars.tsx'
import { MAP_MODE_LABEL, RANK_NAME, ROLE_LABEL } from '../data/labels.ts'
import { loadMeta, type Hero, type Meta } from '../data/stats.ts'
import { isDesktop } from '../lib/desktop.ts'
import {
  addTo,
  clearHistory,
  emptyTally,
  exportHistory,
  importHistory,
  removeMatch,
  setResult,
  useHistory,
  winRate,
  type MatchRecord,
  type Outcome,
  type Tally,
} from '../lib/history.ts'
import { LANG, t } from '../lib/i18n.ts'
import './History.css'

type View = 'matches' | 'heroes' | 'maps' | 'enemies'
const VIEWS: Record<View, string> = {
  matches: t('每場明細', 'Matches'),
  heroes: t('英雄', 'Heroes'),
  maps: t('地圖', 'Maps'),
  enemies: t('對手', 'Opponents'),
}
const RESULT_LABEL: Record<Outcome, string> = { win: t('勝', 'W'), loss: t('敗', 'L'), draw: t('平', 'D') }
const RESULT_FULL: Record<Outcome, string> = { win: t('勝利', 'Victory'), loss: t('落敗', 'Defeat'), draw: t('平手', 'Draw') }
/** 對手統計至少遇過幾場才列出來（一兩場看不出什麼） */
const MIN_FACED = 2

const when = new Intl.DateTimeFormat(LANG, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
const pct = (v: number | null) => (v == null ? '—' : `${v.toFixed(0)}%`)
const tone = (v: number | null) => (v == null ? '' : v >= 55 ? 'good' : v <= 45 ? 'bad' : '')

export default function History() {
  const list = useHistory()
  const [meta, setMeta] = useState<Meta | null>(null)
  const [view, setView] = useState<View>('matches')
  const [msg, setMsg] = useState<string | null>(null)
  useEffect(() => {
    loadMeta().then(setMeta, () => {})
  }, [])

  const heroById = useMemo(() => new Map((meta?.heroes ?? []).map((h) => [h.id, h])), [meta])
  const mapById = useMemo(() => new Map((meta?.maps ?? []).map((m) => [m.id, m])), [meta])

  const total = useMemo(() => {
    const tl = emptyTally()
    list.forEach((r) => addTo(tl, r))
    return tl
  }, [list])

  if (!isDesktop) {
    return (
      <section className="history">
        <header>
          <h1>{t('對戰紀錄', 'Match History')}</h1>
        </header>
        <p className="state muted">
          {t('對戰紀錄只在桌面版：自動記下每場的地圖、陣容、勝負。', 'Match history is a desktop app feature: it records the map, teams and result of every match automatically.')}{' '}
          <a href="/download/BeyondWatch-setup.exe" download>
            {t('下載桌面版', 'Download the app')}
          </a>
        </p>
      </section>
    )
  }

  return (
    <section className="history">
      <header>
        <h1>{t('對戰紀錄', 'Match History')}</h1>
        <p className="muted">
          {t(
            '自動記下每場的地圖、雙方陣容、你玩的英雄和勝負（比賽結束畫面自動判斷，錯了可以點開那場改）。紀錄只存在這台電腦。',
            'Every match is recorded automatically: map, both teams, the heroes you played and the result (read from the end-of-match screen; open a match to fix it). Stored only on this computer.',
          )}
        </p>
      </header>

      <div className="hist-summary">
        <div>
          <span>{t('場次', 'Matches')}</span>
          <b>{total.games}</b>
        </div>
        <div>
          <span>{t('勝／敗／平', 'W / L / D')}</span>
          <b>
            <em className="good">{total.win}</em> / <em className="bad">{total.loss}</em> / {total.draw}
          </b>
        </div>
        <div>
          <span>{t('勝率', 'Win rate')}</span>
          <b className={tone(winRate(total))}>{pct(winRate(total))}</b>
        </div>
        <div className="hist-recent">
          <span>{t('最近 20 場', 'Last 20')}</span>
          <ol aria-label={t('最近 20 場，新的在左', 'Last 20 matches, newest first')}>
            {list.slice(0, 20).map((r) => (
              <li key={r.id} className={r.result ?? 'unknown'} title={r.result ? RESULT_FULL[r.result] : t('勝負不明', 'Unknown result')} />
            ))}
          </ol>
        </div>
      </div>

      <div className="hist-bar">
        <Seg label={t('檢視', 'View')} value={view} options={VIEWS} onChange={(v) => setView(v as View)} />
        <Tools onMessage={setMsg} empty={list.length === 0} />
      </div>
      {msg && (
        <p className="hist-msg" role="status">
          {msg}
        </p>
      )}

      {list.length === 0 ? (
        <p className="state muted">
          {t(
            '還沒有紀錄。打一場比賽、按 Tab 看過計分面板，就會自動記下來。',
            'No matches yet. Play a match and open the scoreboard (Tab) once; it will be recorded automatically.',
          )}
        </p>
      ) : !meta ? (
        <p className="state muted">{t('載入中…', 'Loading…')}</p>
      ) : view === 'matches' ? (
        <ul className="hist-list">
          {list.map((r) => (
            <MatchRow key={r.id} r={r} heroById={heroById} mapById={mapById} />
          ))}
        </ul>
      ) : view === 'heroes' ? (
        <StatTable
          rows={tallyBy(list, (r) => r.played).map(([id, tl]) => ({ key: id, label: <HeroLabel hero={heroById.get(id)} id={id} link />, tl }))}
          head={t('英雄', 'Hero')}
          note={t('一場換過好幾隻英雄的，每隻都算一場。', 'A match where you switched heroes counts for each hero you played.')}
        />
      ) : view === 'maps' ? (
        <StatTable
          rows={tallyBy(list, (r) => (r.map ? [r.map] : [])).map(([id, tl]) => {
            const m = mapById.get(id)
            return {
              key: id,
              label: (
                <span className="hist-map">
                  {m && <ModeIcon mode={m.mode} />}
                  {m?.name ?? id}
                </span>
              ),
              tl,
            }
          })}
          head={t('地圖', 'Map')}
        />
      ) : (
        <StatTable
          rows={tallyBy(list, (r) => r.enemy)
            .filter(([, tl]) => tl.games >= MIN_FACED)
            .sort((a, b) => (winRate(a[1]) ?? 101) - (winRate(b[1]) ?? 101) || b[1].games - a[1].games)
            .map(([id, tl]) => ({ key: id, label: <HeroLabel hero={heroById.get(id)} id={id} link />, tl }))}
          head={t('對面的英雄', 'Enemy hero')}
          note={t(
            `對面有這些英雄時你的勝率，最常輸的排前面（至少遇過 ${MIN_FACED} 場）。`,
            `Your win rate when the enemy team had these heroes, worst first (at least ${MIN_FACED} matches).`,
          )}
        />
      )}
    </section>
  )
}

/** 依某個欄位分組統計，場次多的在前 */
function tallyBy(list: MatchRecord[], keys: (r: MatchRecord) => string[]): [string, Tally][] {
  const m = new Map<string, Tally>()
  for (const r of list) {
    for (const k of new Set(keys(r))) {
      const tl = m.get(k) ?? emptyTally()
      addTo(tl, r)
      m.set(k, tl)
    }
  }
  return [...m.entries()].sort((a, b) => b[1].games - a[1].games)
}

function HeroLabel({ hero, id, link }: { hero: Hero | undefined; id: string; link?: boolean }) {
  const body = (
    <>
      {hero && <img src={hero.portrait} alt="" width="32" height="32" loading="lazy" />}
      {hero?.name ?? id}
    </>
  )
  return link && hero ? (
    <Link className="hist-hero" to={`/heroes/${id}`}>
      {body}
    </Link>
  ) : (
    <span className="hist-hero">{body}</span>
  )
}

function StatTable({ rows, head, note }: { rows: { key: string; label: ReactNode; tl: Tally }[]; head: string; note?: string }) {
  if (!rows.length) return <p className="state muted">{t('資料還不夠。', 'Not enough data yet.')}</p>
  return (
    <div className="hist-table-wrap">
      {note && <p className="muted hist-note">{note}</p>}
      <table className="hist-table">
        <thead>
          <tr>
            <th>{head}</th>
            <th>{t('場次', 'Matches')}</th>
            <th>{t('勝／敗／平', 'W / L / D')}</th>
            <th>{t('勝率', 'Win rate')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, label, tl }) => {
            const wr = winRate(tl)
            return (
              <tr key={key}>
                <td>{label}</td>
                <td>{tl.games}</td>
                <td>
                  <em className="good">{tl.win}</em> / <em className="bad">{tl.loss}</em> / {tl.draw}
                </td>
                <td>
                  <span className="hist-wr">
                    <b className={tone(wr)}>{pct(wr)}</b>
                    <i style={{ width: `${wr ?? 0}%` }} className={tone(wr)} />
                  </span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function Faces({ ids, heroById }: { ids: string[]; heroById: Map<string, Hero> }) {
  if (!ids.length) return <span className="muted">—</span>
  return (
    <span className="hist-faces">
      {ids.map((id) => {
        const h = heroById.get(id)
        return h ? <img key={id} src={h.portrait} alt={h.name} title={h.name} width="34" height="34" loading="lazy" /> : null
      })}
    </span>
  )
}

function MatchRow({ r, heroById, mapById }: { r: MatchRecord; heroById: Map<string, Hero>; mapById: Map<string, Meta['maps'][number]> }) {
  const [open, setOpen] = useState(false)
  const map = r.map ? mapById.get(r.map) : undefined
  return (
    <li className={`hist-row ${r.result ?? 'unknown'}${open ? ' open' : ''}`}>
      <button type="button" className="hist-main" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="hist-result">{r.result ? RESULT_LABEL[r.result] : '?'}</span>
        <span className="hist-when">{when.format(r.start)}</span>
        <span className="hist-map">
          {map && <ModeIcon mode={map.mode} />}
          <span>{map?.name ?? t('未知地圖', 'Unknown map')}</span>
        </span>
        <Faces ids={r.played} heroById={heroById} />
        <span className="hist-dur muted">{r.duration ? mmss(r.duration) : ''}</span>
        <span className="hist-chev" aria-hidden="true">
          {open ? '▾' : '▸'}
        </span>
      </button>
      {open && (
        <div className="hist-detail">
          <dl>
            <dt>{t('我方', 'Your team')}</dt>
            <dd>
              <Faces ids={r.ally} heroById={heroById} />
            </dd>
            <dt>{t('對面', 'Enemy team')}</dt>
            <dd>
              <Faces ids={r.enemy} heroById={heroById} />
            </dd>
            {r.bans.length > 0 && (
              <>
                <dt>{t('禁用', 'Bans')}</dt>
                <dd>
                  <Faces ids={r.bans} heroById={heroById} />
                </dd>
              </>
            )}
            <dt>{t('資訊', 'Info')}</dt>
            <dd className="muted">
              {[
                map && (MAP_MODE_LABEL[map.mode] ?? map.mode),
                r.role && ROLE_LABEL[r.role],
                r.rankLow && r.rankHigh && `${RANK_NAME[r.rankLow] ?? r.rankLow} – ${RANK_NAME[r.rankHigh] ?? r.rankHigh}`,
                r.duration && t(`對戰時間 ${mmss(r.duration)}`, `Duration ${mmss(r.duration)}`),
              ]
                .filter(Boolean)
                .join(' ‧ ') || '—'}
            </dd>
          </dl>
          <div className="hist-edit">
            <div className="seg" role="radiogroup" aria-label={t('勝負', 'Result')}>
              {(['win', 'loss', 'draw', null] as const).map((o) => (
                <button key={o ?? 'none'} type="button" role="radio" aria-checked={r.result === o} onClick={() => setResult(r.id, o)}>
                  {o ? RESULT_FULL[o] : t('不知道', 'Unknown')}
                </button>
              ))}
            </div>
            {r.result && !r.manual && <span className="muted hist-auto">{t('自動判斷', 'Detected automatically')}</span>}
            <button
              type="button"
              className="link hist-del"
              onClick={() => {
                if (confirm(t('刪除這場紀錄？', 'Delete this match?'))) removeMatch(r.id)
              }}
            >
              {t('刪除這場', 'Delete')}
            </button>
          </div>
        </div>
      )}
    </li>
  )
}

/** 匯出（存到「下載」資料夾）、匯入備份、全部清除 */
function Tools({ onMessage, empty }: { onMessage: (m: string | null) => void; empty: boolean }) {
  const file = useRef<HTMLInputElement>(null)
  const doExport = async () => {
    try {
      const { invoke } = await import('@tauri-apps/api/core')
      const d = new Date()
      const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      const path = await invoke<string>('history_export', { content: exportHistory(), date })
      onMessage(t(`已匯出到 ${path}`, `Exported to ${path}`))
    } catch (e) {
      onMessage(t(`匯出失敗：${e}`, `Export failed: ${e}`))
    }
  }
  const doImport = async (f: File | undefined) => {
    if (!f) return
    try {
      const n = importHistory(await f.text())
      onMessage(t(`已匯入，新增 ${n} 場`, `Imported ${n} new matches`))
    } catch {
      onMessage(t('這個檔案不是對戰紀錄備份。', 'That file is not a match history backup.'))
    }
    if (file.current) file.current.value = ''
  }
  return (
    <div className="hist-tools">
      <button type="button" className="icon-btn" onClick={doExport} disabled={empty}>
        {t('匯出備份', 'Export')}
      </button>
      <button type="button" className="icon-btn" onClick={() => file.current?.click()}>
        {t('匯入備份', 'Import')}
      </button>
      <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => doImport(e.target.files?.[0])} />
      <button
        type="button"
        className="icon-btn hist-clear"
        disabled={empty}
        onClick={() => {
          if (confirm(t('清除全部對戰紀錄？建議先匯出備份。', 'Clear all match history? Export a backup first.'))) {
            clearHistory()
            onMessage(null)
          }
        }}
      >
        {t('全部清除', 'Clear all')}
      </button>
    </div>
  )
}
