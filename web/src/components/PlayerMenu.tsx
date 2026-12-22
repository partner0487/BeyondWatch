import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { ROLE_LABEL } from '../data/labels.ts'
import { loadMeta, type Meta } from '../data/stats.ts'
import { isBattleTag, loadPlayer, logoutPlayer, usePlayer, type Player } from '../lib/player.ts'
import { RankBadge } from './RankRange.tsx'
import './PlayerMenu.css'

/** 別的地方（例如禁用推薦頁）要打開登入選單時發這個事件 */
export const OPEN_PLAYER_MENU = 'bw-open-player'

const ROLE_KEYS = ['tank', 'damage', 'support', 'open'] as const
const ROLE_NAME: Record<string, string> = { ...ROLE_LABEL, open: '開放' }

/** 遊戲內把生涯資料改成公開的步驟 */
export function PublicProfileSteps() {
  return (
    <>
      <ol className="pm-steps">
        <li>在遊戲裡按 Esc →「選項」，切到「社交」</li>
        <li>點「隱私」分頁</li>
        <li>找到「身分」底下的「生涯總覽隱私設定」</li>
        <li>改成「公開」（「不公開」「僅限好友」「僅限團隊」都查不到）</li>
      </ol>
      <a className="pm-guide" href="/guide/career-public.jpg" target="_blank" rel="noreferrer" title="開啟大圖">
        <img src="/guide/career-public.jpg" alt="遊戲內「選項 → 社交 → 隱私 → 生涯總覽隱私設定 → 公開」的位置" loading="lazy" />
      </a>
      <p className="pm-steps-note">
        改完要<b>打完一場</b>，暴雪才會更新；之後官網的生涯頁面還要再一段時間才查得到，<b>保守估計等一小時</b>再回來查。查不到的 BattleTag 會被記住約 10 分鐘，這段時間重查還是一樣。
      </p>
    </>
  )
}

/** 查不到：沒公開的生涯資料跟打錯的 BattleTag，暴雪那邊看起來一樣，所以兩種都講 */
export function NotFoundHelp({ tag }: { tag: string }) {
  return (
    <div className="pm-private pm-notfound">
      <b>查不到 {tag} 這位玩家</b>
      <p className="pm-nf-why">
        暴雪官網對「生涯資料沒公開」和「不存在的 BattleTag」回應完全一樣，所以分不出是哪一種。先確認 BattleTag 沒打錯（大小寫、# 後面的數字）；沒打錯的話，就是生涯資料設成了「不公開」「僅限好友」或「僅限團隊」。
      </p>
      要公開的話：
      <PublicProfileSteps />
    </div>
  )
}

function ago(t: number) {
  const m = Math.round((Date.now() - t) / 60000)
  if (m < 1) return '剛剛'
  if (m < 60) return `${m} 分鐘前`
  const h = Math.round(m / 60)
  return h < 24 ? `${h} 小時前` : `${Math.round(h / 24)} 天前`
}

/** 右上角「登入」：輸入 BattleTag，讀公開生涯資料，競技最常玩的英雄自動當常用英雄 */
export default function PlayerMenu() {
  const player = usePlayer()
  const [open, setOpen] = useState(false)
  const [meta, setMeta] = useState<Meta | null>(null)
  const [tag, setTag] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()

  useEffect(() => {
    const onOpen = () => setOpen(true)
    window.addEventListener(OPEN_PLAYER_MENU, onOpen)
    return () => window.removeEventListener(OPEN_PLAYER_MENU, onOpen)
  }, [])
  useEffect(() => {
    if (!open) return
    loadMeta().then(setMeta, () => {})
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  /** login：從登入表單送出的；讀到了就關掉選單、跳到玩家數據 */
  const run = async (t: string, login = false) => {
    setBusy(true)
    setError(null)
    try {
      const p = await loadPlayer(t)
      if (login && p.status !== 'notfound') {
        setOpen(false)
        navigate('/player')
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '讀取失敗')
    } finally {
      setBusy(false)
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!isBattleTag(tag)) return setError('格式是「名字#數字」，例如 Player#1234')
    run(tag, true)
  }
  const logout = () => {
    logoutPlayer()
    setTag('')
    setError(null)
  }

  const ok = player?.status === 'ok'
  const label = player && player.status !== 'notfound' ? (player.name ?? player.tag.split('#')[0]) : '登入'
  const heroById = new Map(meta?.heroes.map((h) => [h.id, h]))

  return (
    <div className="player-menu" ref={box}>
      <button className="icon-btn pm-btn" aria-pressed={open} aria-haspopup="true" title="用 BattleTag 登入" onClick={() => setOpen(!open)}>
        {ok && player.avatar ? (
          <img className="pm-avatar" src={player.avatar} alt="" />
        ) : (
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="8" r="4" />
            <path d="M4 21a8 8 0 0 1 16 0" />
          </svg>
        )}
        <span>{label}</span>
        {player?.status === 'private' && <i className="pm-dot" title="生涯資料沒有公開" />}
      </button>
      {open && (
        <div className="pm-pop" role="dialog" aria-label="BattleTag 登入">
          {!player || player.status === 'notfound' ? (
            <LoginForm tag={tag} setTag={setTag} busy={busy} submit={submit} notFound={player?.status === 'notfound' ? player.tag : null} />
          ) : (
            <Profile player={player} heroById={heroById} />
          )}
          {error && <p className="pm-error">{error}</p>}
          {player && player.status !== 'notfound' && (
            <div className="pm-actions">
              <button className="link" disabled={busy} onClick={() => run(player.tag)}>
                {busy ? '讀取中…' : '重新讀取'}
              </button>
              <span className="muted">{ago(player.fetchedAt)}更新</span>
              <button className="link pm-logout" onClick={logout}>
                登出
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function LoginForm(props: { tag: string; setTag: (s: string) => void; busy: boolean; submit: (e: FormEvent) => void; notFound: string | null }) {
  return (
    <form onSubmit={props.submit}>
      <h4>用 BattleTag 登入</h4>
      <p className="pm-hint">自動用你競技最常玩的英雄當「常用英雄」，推薦禁用時會參考。不用密碼。</p>
      <div className="pm-row">
        <input
          className="pm-input"
          value={props.tag}
          onChange={(e) => props.setTag(e.target.value)}
          placeholder="名字#1234"
          autoFocus
          spellCheck={false}
          autoComplete="off"
        />
        <button className="pm-go" disabled={props.busy || !props.tag.trim()}>
          {props.busy ? '讀取中…' : '讀取'}
        </button>
      </div>
      {props.notFound && <NotFoundHelp tag={props.notFound} />}
      <p className="pm-note">
        資料來自暴雪官網的公開生涯資料（透過 <a href="https://github.com/TeKrop/overfast-api" target="_blank" rel="noreferrer">OverFast API</a>），只存在這台裝置。生涯資料要設成公開才讀得到。
      </p>
    </form>
  )
}

function Profile({ player, heroById }: { player: Player; heroById: Map<string, Meta['heroes'][number]> }) {
  const ranks = ROLE_KEYS.filter((r) => player.ranks?.[r])
  return (
    <>
      <div className="pm-head">
        {player.avatar && <img className="pm-big-avatar" src={player.avatar} alt="" />}
        <div>
          <strong>{player.name ?? player.tag.split('#')[0]}</strong>
          <div className="muted">{player.tag}</div>
        </div>
      </div>
      {player.status === 'private' ? (
        <div className="pm-private">
          <b>生涯資料沒有公開</b>（或還沒有任何紀錄），讀不到常玩的英雄。改成公開：
          <PublicProfileSteps />
        </div>
      ) : (
        <>
          {ranks.length > 0 && (
            <div className="pm-ranks">
              {ranks.map((r) => {
                const rk = player.ranks![r]!
                const tier = rk.division.charAt(0).toUpperCase() + rk.division.slice(1)
                return (
                  <span key={r} className="pm-rank">
                    <small>{ROLE_NAME[r]}</small>
                    <RankBadge tier={tier} /> {rk.tier}
                  </span>
                )
              })}
            </div>
          )}
          <h4>常用英雄（{player.source === 'competitive' ? '競技' : '所有模式'}遊玩時間）</h4>
          <div className="pm-heroes">
            {player.heroes?.map((id) => {
              const h = heroById.get(id)
              return h ? <img key={id} src={h.portrait} alt={h.name} title={h.name} /> : null
            })}
          </div>
          <p className="pm-note">已自動設成「常用英雄」，在禁用推薦頁可以再手動調整（調整後就不會被覆蓋）。</p>
        </>
      )}
    </>
  )
}
