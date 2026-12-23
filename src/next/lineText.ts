import { UI, lineSize, modById, type CartLine, type Lang } from '../data'

/** «350 мл · Карамель»: a cup's size and options. */
export const lineText = (l: Pick<CartLine, 'pid' | 'size' | 'sid' | 'mods'>, lang: Lang) =>
  [lineSize(l)?.ml && `${lineSize(l)!.ml} ${UI.ml[lang]}`, ...l.mods.map((m) => modById[m]?.name[lang])].filter(Boolean).join(' · ')
