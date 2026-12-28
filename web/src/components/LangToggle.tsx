import { isEn, setLang, t } from '../lib/i18n.ts'

/** 上方列的語言切換：顯示要換成的語言 */
export default function LangToggle() {
  const title = t('Switch to English', '切換成繁體中文')
  return (
    <button className="sound-toggle lang-toggle" onClick={() => setLang(isEn ? 'zh-TW' : 'en')} aria-label={title} title={title}>
      {isEn ? '中' : 'EN'}
    </button>
  )
}
