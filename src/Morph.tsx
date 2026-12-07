import { useLayoutEffect, useRef, type RefObject } from 'react'
import { finish, morphAll } from './fx/textmorph'

// Every label that changed in one commit morphs together (a language switch: tabs, pill ghosts, «Начать заново», the
// bar): the layout effects leave the NEW text in place (so a parent's layout effect measures the final layout, e.g. the
// m2 pill), and a microtask, still before paint, writes the old texts back and runs one batched morphAll.
let queue: [HTMLElement, string, string][] = []
function flush() {
  const q = queue
  queue = []
  const moves: [HTMLElement, string][] = []
  for (const [el, from, to] of q) {
    if (!el.isConnected || el.textContent !== to) continue // gone, or changed again since
    el.textContent = from
    moves.push([el, to])
  }
  if (moves.length) morphAll(moves)
}

/** The text of a React-empty element; a change morphs letter by letter (fx/textmorph). `morph` false swaps at once. */
export function useMorph(ref: RefObject<HTMLElement | null>, text: string, morph = true) {
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    finish(el) // a running morph jumps to its end first: its letter spans go
    const was = el.textContent ?? ''
    if (was === text) return
    el.textContent = text
    if (!morph || was === '') return
    if (!queue.length) queueMicrotask(flush)
    queue.push([el, was, text])
  }, [ref, text, morph])
  // unmount (a screen change): a running morph ends at once, no frame keeps writing to a detached label
  useLayoutEffect(() => {
    const el = ref.current
    return () => void (el && finish(el))
  }, [ref])
}

/** A label whose text morphs. React renders it empty; the hook owns its text. */
export function Morph({ text, className, morph = true }: { text: string; className?: string; morph?: boolean }) {
  const el = useRef<HTMLSpanElement>(null)
  useMorph(el, text, morph)
  return <span ref={el} className={className} />
}
