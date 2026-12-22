import './Brand.css'

/** 圖示 + BEYONDWATCH 字標（上方列、開場畫面、浮動視窗共用） */
export default function Brand({ className = '', icon = true }: { className?: string; icon?: boolean }) {
  return (
    <span className={`bw-brand ${className}`}>
      {icon && <img src="/favicon.svg" alt="" draggable={false} />}
      <span className="bw-word">
        BEYOND<b>WATCH</b>
      </span>
    </span>
  )
}
