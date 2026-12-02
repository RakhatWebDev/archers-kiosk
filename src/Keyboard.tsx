import type { Lang } from './data'

// On-screen keyboard for the kiosk: the system keyboard covers half the iPad and lacks easy Kazakh letters.
const ROWS: Record<Lang, string[]> = {
  ru: ['1234567890', 'ЙЦУКЕНГШЩЗХЪ', 'ФЫВАПРОЛДЖЭ', 'ЯЧСМИТЬБЮЁ'],
  kk: ['1234567890', 'ӘІҢҒҮҰҚӨҺ', 'ЙЦУКЕНГШЩЗХЪ', 'ФЫВАПРОЛДЖЭ', 'ЯЧСМИТЬБЮЁ'],
  en: ['1234567890', 'QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'],
}
const LABEL: Record<Lang, string> = { ru: 'РУС', kk: 'ҚАЗ', en: 'ENG' }
const NEXT: Record<Lang, Lang> = { ru: 'kk', kk: 'en', en: 'ru' }

/**
 * Append a typed key. Names capitalise every word and after a hyphen ("Анна-Мария"), notes only the first letter ("Без сахара").
 * No leading space, «-» or «,», no double spaces, and the value never grows past `max`.
 */
export function typeChar(value: string, ch: string, max: number, caps: 'words' | 'sentence'): string {
  if (value.length >= max) return value
  if (value === '' && /^[ ,-]$/.test(ch)) return value
  if (ch === ' ') return value.endsWith(' ') ? value : value + ' '
  const upper = value === '' || (caps === 'words' && /[ -]$/.test(value))
  return value + (upper ? ch.toUpperCase() : ch.toLowerCase())
}

type Props = {
  layout: Lang
  onLayout: (l: Lang) => void
  onChar: (ch: string) => void
  onBackspace: () => void
}

export function Keyboard({ layout, onLayout, onChar, onBackspace }: Props) {
  return (
    <div className="kb" role="group" aria-label="Клавиатура">
      {ROWS[layout].map((row) => (
        <div key={row} className="kb-row">
          {[...row].map((k) => (
            <button key={k} type="button" className="kb-key" onClick={() => onChar(k)}>
              {k}
            </button>
          ))}
        </div>
      ))}
      <div className="kb-row">
        <button type="button" className="kb-key kb-fn" onClick={() => onLayout(NEXT[layout])} aria-label="Сменить раскладку">
          <svg viewBox="0 0 24 24" className="w-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18" />
          </svg>
          {LABEL[layout]}
        </button>
        <button type="button" className="kb-key" onClick={() => onChar(',')}>,</button>
        <button type="button" className="kb-key kb-space" onClick={() => onChar(' ')} aria-label="Пробел">
          <span className="kb-space-mark" />
        </button>
        <button type="button" className="kb-key" onClick={() => onChar('-')}>-</button>
        <button type="button" className="kb-key kb-fn" onClick={onBackspace} aria-label="Стереть">
          <svg viewBox="0 0 24 24" className="w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 5h11v14H9l-6-7z" />
            <path d="M12.5 9.5l5 5M17.5 9.5l-5 5" />
          </svg>
        </button>
      </div>
    </div>
  )
}
