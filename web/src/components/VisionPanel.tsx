import { useState } from 'react'
import { ROLE_LABEL, ROLE_ORDER } from '../data/labels.ts'
import type { Hero, Meta, Overpicker } from '../data/stats.ts'
import type { PendingFace, Vision } from '../lib/vision.ts'
import { bannerToPoint, letterToPoint, pointShort } from '../lib/points.ts'
import './VisionPanel.css'
import { t } from '../lib/i18n.ts'

type Props = { vision: Vision; meta: Meta; op: Overpicker; heroById: Map<string, Hero> }

/** 桌面版：按住 Tab 自動辨識的開關、狀態，以及「教它認英雄」 */
export default function VisionPanel({ vision, meta, op, heroById }: Props) {
  const { settings, status, match, pending } = vision
  const [teach, setTeach] = useState(false)

  let state: { text: string; tone: 'ok' | 'warn' | 'idle' }
  if (!settings.enabled) state = { text: t('已關閉（右上角「設定」可以開啟）', 'Off (turn it on in Settings, top right)'), tone: 'idle' }
  else if (!status?.ready) state = { text: t('準備中…', 'Starting…'), tone: 'idle' }
  else if (status.lastError) state = { text: status.lastError, tone: 'warn' }
  else if (match)
    state = {
      text: t(
        `已辨識 ${status.scans} 次　擷取 ${match.captureMs} ms、辨識 ${match.analyzeMs} ms`,
        `Read ${status.scans} times · capture ${match.captureMs} ms, analysis ${match.analyzeMs} ms`,
      ),
      tone: 'ok',
    }
  else
    state = {
      text: settings.testMode
        ? t('測試模式：在任何視窗按 Tab 都會辨識', 'Test mode: pressing Tab in any window triggers detection')
        : t('遊戲中按住 Tab 看計分面板，就會自動辨識', 'Hold Tab in game to view the scoreboard and it will be read automatically'),
      tone: 'idle',
    }

  const me = match?.me != null ? match.ally[match.me]?.hero : null
  const meHero = me ? heroById.get(me) : undefined
  const mapName = match?.map ? meta?.maps.find((m) => m.id === match.map)?.name : undefined
  const pointName = match?.map && match.point ? letterToPoint(match.map, match.point) : null
  const bannerPoint = match?.map ? bannerToPoint(op, match.map, match.sub, match.side) : null

  return (
    <div className="vision">
      <div className="vision-row">
        <span className="vision-title">{t('自動偵測', 'Auto-detect')}</span>
        <span className={`vision-state ${state.tone}`}>{state.text}</span>
        {settings.enabled && (
          <button className="link" onClick={() => void vision.reset()} title={t('清空這場辨識到的英雄、地圖', 'Clear the heroes and map detected this match')}>
            {t('新的一場', 'New match')}
          </button>
        )}
      </div>

      {settings.enabled && (
        <>
          {match && (
            <div className="vision-row vision-found">
              {mapName && <span className="chip">{t('地圖：', 'Map: ')}{mapName}</span>}
              {!match.board && match.myRole && <span className="chip">{t(`預選：你是${ROLE_LABEL[match.myRole]}`, `Queued as ${ROLE_LABEL[match.myRole]}`)}</span>}
              {!match.board && match.prefs.slice(1).some(Boolean) && (
                <span className="chip" title={t('預選畫面隊友的偏好英雄，不一定會選', 'Teammates’ preferred heroes from the pre-match screen; they may pick something else')}>
                  {t('隊友偏好：', 'Teammates prefer: ')}
                  {match.prefs.slice(1).map((id, i) => {
                    const h = id ? heroById.get(id) : undefined
                    return h ? <img key={i} src={h.portrait} alt={h.name} title={h.name} /> : null
                  })}
                </span>
              )}
              {bannerPoint ? (
                <span className="chip" title={t('回合開始時左上角的橫幅', 'The banner at the top left when a round starts')}>
                  {t('回合：', 'Round: ')}{pointShort(bannerPoint)}
                </span>
              ) : (
                match.sub && (
                  <span className="chip warn">
                    {t(`子地圖「${match.sub}」：第一次遇到，請在上方「點位」選一次，之後會記住`, `New sub-map “${match.sub}”: pick it once in “Point” above and it will be remembered`)}
                  </span>
                )
              )}
              {match.point &&
                !bannerPoint &&
                (pointName ? (
                  <span className="chip">
                    {t(`控制點 ${match.point}：`, `Point ${match.point}: `)}{pointShort(pointName)}
                  </span>
                ) : (
                  !match.sub && (
                    <span className="chip warn">
                      {t(
                        `控制點 ${match.point}：第一次遇到，請在上方「點位」選目前的子地圖，之後會記住`,
                        `Point ${match.point} is new: pick the current sub-map in “Point” above and it will be remembered`,
                      )}
                    </span>
                  )
                ))}
              {meHero && (
                <span className="chip">
                  {t('你：', 'You: ')}<img src={meHero.portrait} alt="" />
                  {meHero.name}
                </span>
              )}
              {match.bans.length > 0 && (
                <span className="chip ban">
                  {t('被禁：', 'Banned: ')}
                  {match.bans.map((id) => {
                    const h = heroById.get(id)
                    return h ? <img key={id} src={h.portrait} alt={h.name} title={h.name} /> : null
                  })}
                </span>
              )}
              {[...match.ally, ...match.enemy].some((s) => s.hero && !s.sure) && (
                <span className="muted small">{t('虛線框：還沒學過的頭像，是粗略比對的結果', 'Dashed outline: portrait not learned yet, rough match')}</span>
              )}
            </div>
          )}

          {pending.length > 0 && (
            <div className="vision-teach">
              <button className="link" onClick={() => setTeach(!teach)}>
                {teach ? t('收起', 'Hide') : t(`教它認英雄（${pending.length} 張待確認）`, `Teach heroes (${pending.length} to confirm)`)}
              </button>
              {teach && (
                <>
                  <p className="muted small">
                    {t(
                      '這些頭像還沒學過，目前是粗略猜的。選對英雄按確定，之後就能準確辨識；每隻英雄教一次就夠了。',
                      'These portraits haven’t been learned yet, so they’re rough guesses. Pick the right hero and confirm — once per hero is enough.',
                    )}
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
      <img src={face.src} alt={t('待確認的頭像', 'Portrait to confirm')} />
      <select value={hero} onChange={(e) => setHero(e.target.value)} aria-label={t('這是哪隻英雄', 'Which hero is this')}>
        <option value="">{t('選擇英雄', 'Choose hero')}</option>
        {ROLE_ORDER.map((r) => (
          <optgroup key={r} label={ROLE_LABEL[r]}>
            {meta.heroes
              .filter((h) => h.role === r)
              .sort((a, b) => a.name.localeCompare(b.name, t('zh-Hant', 'en')))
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
          {t('確定', 'Confirm')}
        </button>
        <button className="link" onClick={() => void onDiscard(face.file)}>
          {t('刪除', 'Delete')}
        </button>
      </div>
    </div>
  )
}
