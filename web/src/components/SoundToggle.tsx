import { useEffect, useState } from 'react'
import { sound } from '../lib/sound.ts'
import { t } from '../lib/i18n.ts'

export default function SoundToggle({ className }: { className?: string }) {
  const [on, setOn] = useState(sound.enabled)
  useEffect(() => sound.subscribe(setOn), [])
  return (
    <button
      className={`sound-toggle ${className ?? ''}`}
      onClick={() => sound.setEnabled(!on)}
      aria-pressed={on}
      aria-label={on ? t('關閉音效', 'Mute sounds') : t('開啟音效', 'Turn on sounds')}
      title={on ? t('關閉音效', 'Mute sounds') : t('開啟音效', 'Turn on sounds')}
    >
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor" />
        {on ? (
          <>
            <path d="M15.5 8.5a5 5 0 0 1 0 7" />
            <path d="M18.5 5.5a9 9 0 0 1 0 13" />
          </>
        ) : (
          <path d="m16 9 6 6m0-6-6 6" />
        )}
      </svg>
    </button>
  )
}
