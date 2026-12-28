import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { ROLE_LABEL } from '../data/labels.ts'
import { loadMeta, type Meta } from '../data/stats.ts'
import { isBattleTag, loadPlayer, logoutPlayer, usePlayer, type Player } from '../lib/player.ts'
import { RankBadge } from './RankRange.tsx'
import './PlayerMenu.css'
import { isEn, t } from '../lib/i18n.ts'

/** 別的地方（例如禁用推薦頁）要打開登入選單時發這個事件 */
export const OPEN_PLAYER_MENU = 'bw-open-player'

const ROLE_KEYS = ['tank', 'damage', 'support', 'open'] as const
const ROLE_NAME: Record<string, string> = { ...ROLE_LABEL, open: t('開放', 'Open') }

/** 遊戲內把生涯資料改成公開的步驟 */
export function PublicProfileSteps() {
  return (
    <>
      {isEn ? (
        <ol className="pm-steps">
          <li>In game press Esc → Options and open the Social tab</li>
          <li>Open the Privacy section</li>
          <li>Find Career Profile Visibility under Identity</li>
          <li>Set it to Public (any other setting can’t be looked up)</li>
        </ol>
      ) : (
        <ol className="pm-steps">
          <li>在遊戲裡按 Esc →「選項」，切到「社交」</li>
          <li>點「隱私」分頁</li>
          <li>找到「身分」底下的「生涯總覽隱私設定」</li>
          <li>改成「公開」（「不公開」「僅限好友」「僅限團隊」都查不到）</li>
        </ol>
      )}
      <a className="pm-guide" href="/guide/career-public.jpg" target="_blank" rel="noreferrer" title={t('開啟大圖', 'Open full size')}>
        <img
          src="/guide/career-public.jpg"
          alt={t('遊戲內「選項 → 社交 → 隱私 → 生涯總覽隱私設定 → 公開」的位置', 'Where to find Options → Social → Privacy → Career Profile Visibility → Public in game')}
          loading="lazy"
        />
      </a>
      {isEn ? (
        <p className="pm-steps-note">
          After changing it, <b>finish one match</b> so Blizzard updates it; the career page then takes a while longer to show up — <b>allow about an hour</b>{' '}
          before checking again. A BattleTag that isn’t found is remembered for about 10 minutes, so retrying sooner gives the same result.
        </p>
      ) : (
        <p className="pm-steps-note">
          改完要<b>打完一場</b>，暴雪才會更新；之後官網的生涯頁面還要再一段時間才查得到，<b>保守估計等一小時</b>再回來查。查不到的 BattleTag 會被記住約 10 分鐘，這段時間重查還是一樣。
        </p>
      )}
    </>
  )
}

/** 查不到：沒公開的生涯資料跟打錯的 BattleTag，暴雪那邊看起來一樣，所以兩種都講 */
export function NotFoundHelp({ tag }: { tag: string }) {
  return (
    <div className="pm-private pm-notfound">
      <b>{t(`查不到 ${tag} 這位玩家`, `Couldn’t find ${tag}`)}</b>
      <p className="pm-nf-why">
        {t(
          '暴雪官網對「生涯資料沒公開」和「不存在的 BattleTag」回應完全一樣，所以分不出是哪一種。先確認 BattleTag 沒打錯（大小寫、# 後面的數字）；沒打錯的話，就是生涯資料設成了「不公開」「僅限好友」或「僅限團隊」。',
          'Blizzard’s site responds the same way to a private career profile and a BattleTag that doesn’t exist, so we can’t tell which it is. Check the BattleTag first (capitalization and the number after #); if it’s right, the career profile isn’t set to Public.',
        )}
      </p>
      {t('要公開的話：', 'To make it public:')}
      <PublicProfileSteps />
    </div>
  )
}

function ago(at: number) {
  const m = Math.round((Date.now() - at) / 60000)
  if (m < 1) return t('剛剛', 'just now')
  if (m < 60) return t(`${m} 分鐘前`, `${m} min ago`)
  const h = Math.round(m / 60)
  return h < 24 ? t(`${h} 小時前`, `${h} h ago`) : t(`${Math.round(h / 24)} 天前`, `${Math.round(h / 24)} d ago`)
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
  const run = async (battleTag: string, login = false) => {
    setBusy(true)
    setError(null)
    try {
      const p = await loadPlayer(battleTag)
      if (login && p.status !== 'notfound') {
        setOpen(false)
        navigate('/player')
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : t('讀取失敗', 'Failed to load'))
    } finally {
      setBusy(false)
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!isBattleTag(tag)) return setError(t('格式是「名字#數字」，例如 Player#1234', 'Use the format Name#1234'))
    run(tag, true)
  }
  const logout = () => {
    logoutPlayer()
    setTag('')
    setError(null)
  }

  const ok = player?.status === 'ok'
  const label = player && player.status !== 'notfound' ? (player.name ?? player.tag.split('#')[0]) : t('登入', 'Sign in')
  const heroById = new Map(meta?.heroes.map((h) => [h.id, h]))

  return (
    <div className="player-menu" ref={box}>
      <button className="icon-btn pm-btn" aria-pressed={open} aria-haspopup="true" title={t('用 BattleTag 登入', 'Sign in with BattleTag')} onClick={() => setOpen(!open)}>
        {ok && player.avatar ? (
          <img className="pm-avatar" src={player.avatar} alt="" />
        ) : (
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="8" r="4" />
            <path d="M4 21a8 8 0 0 1 16 0" />
          </svg>
        )}
        <span>{label}</span>
        {player?.status === 'private' && <i className="pm-dot" title={t('生涯資料沒有公開', 'Career profile is not public')} />}
      </button>
      {open && (
        <div className="pm-pop" role="dialog" aria-label={t('BattleTag 登入', 'BattleTag sign-in')}>
          {!player || player.status === 'notfound' ? (
            <LoginForm tag={tag} setTag={setTag} busy={busy} submit={submit} notFound={player?.status === 'notfound' ? player.tag : null} />
          ) : (
            <Profile player={player} heroById={heroById} />
          )}
          {error && <p className="pm-error">{error}</p>}
          {player && player.status !== 'notfound' && (
            <div className="pm-actions">
              <button className="link" disabled={busy} onClick={() => run(player.tag)}>
                {busy ? t('讀取中…', 'Loading…') : t('重新讀取', 'Refresh')}
              </button>
              <span className="muted">{t(`${ago(player.fetchedAt)}更新`, `Updated ${ago(player.fetchedAt)}`)}</span>
              <button className="link pm-logout" onClick={logout}>
                {t('登出', 'Sign out')}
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
      <h4>{t('用 BattleTag 登入', 'Sign in with BattleTag')}</h4>
      <p className="pm-hint">
        {t(
          '自動用你競技最常玩的英雄當「常用英雄」，推薦禁用時會參考。不用密碼。',
          'Your most-played Competitive heroes become your “main heroes” for ban picks. No password needed.',
        )}
      </p>
      <div className="pm-row">
        <input
          className="pm-input"
          value={props.tag}
          onChange={(e) => props.setTag(e.target.value)}
          placeholder={t('名字#1234', 'Name#1234')}
          autoFocus
          spellCheck={false}
          autoComplete="off"
        />
        <button className="pm-go" disabled={props.busy || !props.tag.trim()}>
          {props.busy ? t('讀取中…', 'Loading…') : t('讀取', 'Go')}
        </button>
      </div>
      {props.notFound && <NotFoundHelp tag={props.notFound} />}
      <p className="pm-note">
        {isEn ? (
          <>
            Data comes from public career profiles on Blizzard’s site (via{' '}
            <a href="https://github.com/TeKrop/overfast-api" target="_blank" rel="noreferrer">
              OverFast API
            </a>
            ) and is stored only on this device. The career profile must be public.
          </>
        ) : (
          <>
            資料來自暴雪官網的公開生涯資料（透過 <a href="https://github.com/TeKrop/overfast-api" target="_blank" rel="noreferrer">OverFast API</a>），只存在這台裝置。生涯資料要設成公開才讀得到。
          </>
        )}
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
          {isEn ? (
            <>
              <b>Career profile is not public</b> (or has no records yet), so your heroes can’t be read. To make it public:
            </>
          ) : (
            <>
              <b>生涯資料沒有公開</b>（或還沒有任何紀錄），讀不到常玩的英雄。改成公開：
            </>
          )}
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
          <h4>
            {player.source === 'competitive'
              ? t('常用英雄（競技遊玩時間）', 'Main heroes (Competitive time played)')
              : t('常用英雄（所有模式遊玩時間）', 'Main heroes (time played, all modes)')}
          </h4>
          <div className="pm-heroes">
            {player.heroes?.map((id) => {
              const h = heroById.get(id)
              return h ? <img key={id} src={h.portrait} alt={h.name} title={h.name} /> : null
            })}
          </div>
          <p className="pm-note">
            {t(
              '已自動設成「常用英雄」，在禁用推薦頁可以再手動調整（調整後就不會被覆蓋）。',
              'Set as your main heroes automatically. You can adjust them on the Bans page (your changes won’t be overwritten).',
            )}
          </p>
        </>
      )}
    </>
  )
}
