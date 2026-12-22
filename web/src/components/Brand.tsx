import './Brand.css'

/** 圖示 + BEYONDWATCH 字標（上方列、開場畫面、浮動視窗共用） */
export default function Brand({ className = '', icon = true }: { className?: string; icon?: boolean }) {
  return (
    <span className={`bw-brand ${className}`}>
      {icon && <span className="bw-logo" aria-hidden="true" />}
      <span className="bw-word">
        BEYOND<b>WATCH</b>
      </span>
    </span>
  )
}
