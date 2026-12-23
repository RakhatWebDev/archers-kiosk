// Small pieces shared by the kiosk's screens (Kiosk.tsx) and «Мишень вкуса» (Taste.tsx).
import { useState } from 'react'
import { UI, sizePrice, tenge, type Lang, type Product } from './data'
import { photoFiles } from './photos'
import { Drink } from './Drink'

/** The small struck price of «Тихая цена»: .45 opacity, a 1.5 px wine strike. */
export function Was({ n, dot }: { n: number; dot?: boolean }) {
  return (
    <span className="was">
      {dot && <span className="was-dot">·</span>}
      <span className="old">{tenge(n).slice(0, -2)}<i aria-hidden="true" /></span>
    </span>
  )
}

/** Product photo (photoFiles). `big` (the drink sheet) takes the large file over the cached card file, painted under it,
 *  so the morph never shows a blank frame; a missing file falls back to the next one, then to the vector drink. A new
 *  photo from the editor starts over. */
export function Photo({ p, className = '', big }: { p: Product; className?: string; big?: boolean }) {
  const files = photoFiles(p, big)
  const key = files.join()
  const [failed, setFailed] = useState({ key, n: 0 })
  const step = failed.key === key ? failed.n : 0
  if (step >= files.length)
    return (
      <div className={`grid place-items-center bg-sheet ${className}`}>
        <Drink art={p.art} className="h-[82%]" />
      </div>
    )
  return (
    <img
      src={files[step]}
      alt=""
      loading={big ? 'eager' : 'lazy'}
      decoding="async"
      draggable={false}
      onError={() => setFailed({ key, n: step + 1 })}
      className={`object-cover ${className}`}
      style={big ? { backgroundImage: `url("${photoFiles(p)[0]}")`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}
    />
  )
}

/** A chip's or a size tile's two rows: «350 мл · 1 390» (the old price struck) over «1 110 ₸» in wine when discounted. */
export function PriceRows({ p, i, lang, at, big }: { p: Product; i: number; lang: Lang; at: number; big?: boolean }) {
  const s = p.sizes[i]
  const now = sizePrice(p, i, at)
  const disc = now < s.price
  return (
    <>
      {(s.ml || disc) && (
        <span className={big ? 'text-lg font-semibold' : 'text-sm text-muted'}>
          {s.ml ? `${s.ml} ${UI.ml[lang]}` : null}
          {disc && <Was n={s.price} dot={!!s.ml} />}
        </span>
      )}
      <span className={`tabular-nums ${big ? '' : 'font-semibold'} ${disc ? 'is-disc' : ''}`}>{tenge(now)}</span>
    </>
  )
}

/** The one back control: a drawn arrow and the screen it returns to. */
export function Back({ label, onClick, className = '', autoFocus }: { label: string; onClick: () => void; className?: string; autoFocus?: boolean }) {
  return (
    <button autoFocus={autoFocus} onClick={onClick} className={`btn-outline btn-back ${className}`}>
      <svg viewBox="0 0 24 24" className="w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M19 12H5M11 6l-6 6 6 6" />
      </svg>
      {label}
    </button>
  )
}
