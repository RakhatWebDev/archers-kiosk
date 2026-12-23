import type { Lang } from '../data'
import { signById } from './signs'

const TICKET_MAX = 24 // place_order's limit for a name

/** The sign as the barista reads it: Russian, with the guest's own word when the guest ordered in another language. */
export function calledBy(signId: string, lang: Lang) {
  const n = signById(signId).name
  const both = `${n[lang]} (${n.ru})`
  return n[lang] === n.ru ? n.ru : both.length <= TICKET_MAX ? both : n[lang]
}
