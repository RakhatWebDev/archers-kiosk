import { useRef } from 'react'
import { useMorph } from './fx/useMorph'

/** A label whose text morphs. React renders it empty; the hook owns its text. glide false: see useMorph. */
export function Morph({ text, className, morph = true, glide = true }: { text: string; className?: string; morph?: boolean; glide?: boolean }) {
  const el = useRef<HTMLSpanElement>(null)
  useMorph(el, text, morph, glide)
  return <span ref={el} className={className} />
}
