import { useLayoutEffect, type RefObject } from 'react'
import { finish, morphAll } from './textmorph'

// Every label that changed in one commit morphs together (a language switch: tabs, pill ghosts, «Начать заново», the
// bar): the layout effects leave the NEW text in place (so a parent's layout effect measures the final layout, e.g. the
// m2 pill), and a microtask, still before paint, writes the old texts back and runs one batched morphAll.
let queue: [HTMLElement, string, string, boolean][] = []
function flush() {
  const q = queue
  queue = []
  const moves: [HTMLElement, string, boolean][] = []
  for (const [el, from, to, glide] of q) {
    if (!el.isConnected || el.textContent !== to) continue // gone, or changed again since
    el.textContent = from
    moves.push([el, to, glide])
  }
  if (moves.length) morphAll(moves)
}

/**
 * The text of a React-empty element; a change morphs letter by letter (fx/textmorph). `morph` false swaps at once;
 * `glide` false: no letter glides across, the old text fades and the new one rises in place.
 */
export function useMorph(ref: RefObject<HTMLElement | null>, text: string, morph = true, glide = true) {
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    finish(el) // a running morph jumps to its end first: its letter spans go
    const was = el.textContent ?? ''
    if (was === text) return
    el.textContent = text
    if (!morph || was === '') return
    if (!queue.length) queueMicrotask(flush)
    queue.push([el, was, text, glide])
  }, [ref, text, morph, glide])
  // unmount (a screen change): a running morph ends at once, no frame keeps writing to a detached label
  useLayoutEffect(() => {
    const el = ref.current
    return () => void (el && finish(el))
  }, [ref])
}
