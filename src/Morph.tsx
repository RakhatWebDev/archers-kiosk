import { useRef } from 'react'
import { useMorph } from './fx/useMorph'

/** A label whose text morphs. React renders it empty; the hook owns its text. */
export function Morph({ text, className, morph = true }: { text: string; className?: string; morph?: boolean }) {
  const el = useRef<HTMLSpanElement>(null)
  useMorph(el, text, morph)
  return <span ref={el} className={className} />
}
