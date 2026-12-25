// «Заказать» on the splash, in the three languages in turn. It has a clock of its own: drinks and films change behind it at
// their own pace. All three words are always in the button, so it never changes its size.
import { useEffect, useState } from 'react'
import type { Lang } from '../data'
import { TX } from './texts'

const TURN_MS = 4000
const WORDS: Lang[] = ['ru', 'kk', 'en']

export function Cta({ onClick }: { onClick: () => void }) {
  const [at, setAt] = useState(0)
  useEffect(() => {
    const iv = setInterval(() => setAt((n) => (n + 1) % WORDS.length), TURN_MS)
    return () => clearInterval(iv)
  }, [])
  return (
    <button type="button" className="nx-cta" aria-label={WORDS.map((l) => TX.order[l]).join(' / ')} onClick={onClick}>
      <span aria-hidden="true">{WORDS.map((l, i) => <b key={l} lang={l} className={i === at ? 'on' : (i + 1) % WORDS.length === at ? 'gone' : ''}>{TX.order[l]}</b>)}</span>
    </button>
  )
}
