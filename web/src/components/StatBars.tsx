/** 英雄數據頁和英雄個別頁共用：切換按鈕、勝率／選用率長條 */
export function Seg({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: Record<string, string>
  onChange: (v: string) => void
}) {
  return (
    <div className="field">
      <span id={`seg-${label}`}>{label}</span>
      <div className="seg" role="radiogroup" aria-labelledby={`seg-${label}`}>
        {Object.entries(options).map(([k, v]) => (
          <button key={k} role="radio" aria-checked={value === k} onClick={() => onChange(k)}>
            {v}
          </button>
        ))}
      </div>
    </div>
  )
}

const fmt = (v: number | null) => (v == null ? '—' : `${v.toFixed(1)}%`)

/** 勝率：以 50% 為中心往左（低）或往右（高）長，±8% 畫滿 */
export function WinBar({ v }: { v: number | null }) {
  const diff = v == null ? 0 : v - 50
  const w = Math.min(Math.abs(diff) / 8, 1) * 50
  const tone = v == null ? '' : diff >= 2 ? 'good' : diff <= -2 ? 'bad' : 'even'
  return (
    <div className={`metric win ${tone}`}>
      <span className="val">{fmt(v)}</span>
      <span className="track diverge">
        <i className={diff < 0 ? 'neg' : undefined} style={{ left: diff >= 0 ? '50%' : `${50 - w}%`, width: `${w}%` }} />
      </span>
    </div>
  )
}

export function Bar({ v, max, kind }: { v: number | null; max: number; kind: string }) {
  return (
    <div className={`metric ${kind}`}>
      <span className="val">{fmt(v)}</span>
      <span className="track">
        <i style={{ width: `${((v ?? 0) / max) * 100}%` }} />
      </span>
    </div>
  )
}
