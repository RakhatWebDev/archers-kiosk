// «Чашка дня»: every accepted order gets a sign drawn in milk foam, and on the next visit the guest finds the order
// again by it (no phone number). Every visit is one more arrow in the guest's target.
// Pure apart from localStorage. No personal data: a visit keeps the drinks and the sign only, never the name.
import type { CartLine, L } from '../data'

const l = (ru: string, kk: string, en: string): L => ({ ru, kk, en })

/** art: SVG markup in a 200×200 box. #fff is milk; #000 is coffee showing through (foam.ts, <SignArt>). */
export type Sign = { id: string; name: L; art: string }

const s = (w: number, d: string, c = '#fff') => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`
const f = (d: string, c = '#fff') => `<path d="${d}" fill="${c}"/>`
const o = (x: number, y: number, r: number, c = '#fff') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`
const around = (n: number, at: (cos: number, sin: number, i: number) => string) => Array.from({ length: n }, (_, i) => at(Math.cos((i / n) * 2 * Math.PI), Math.sin((i / n) * 2 * Math.PI), i)).join('')
const p1 = (v: number) => v.toFixed(1)
const spoked = (x: number, y: number) => s(8, `M${x - 27} ${y}a27 27 0 1 0 54 0a27 27 0 1 0 -54 0`) + s(6, `M${x - 26} ${y}H${x + 26}M${x} ${y - 26}V${y + 26}`)

/** The beasts, the sun and the people of the rock drawings (Tamgaly and its neighbours), one thick line each. */
export const SIGNS: Sign[] = [
  { id: 'argali', name: l('Архар', 'Арқар', 'Argali'), art: f('M42 104C60 88 104 92 130 88L144 104C142 124 120 126 96 122C78 120 66 130 50 126C40 122 36 112 42 104Z') + s(16, 'M134 100L150 76') + s(12, 'M152 78L174 92') + s(10, 'M152 70C142 34 98 30 90 60C86 80 112 88 116 68') + s(8, 'M52 118L46 170M68 118L72 170M120 114L116 170M134 110L142 170') + s(7, 'M42 106L30 98') },
  { id: 'deer', name: l('Олень', 'Бұғы', 'Deer'), art: f('M38 112C56 98 102 102 128 98L142 112C140 130 118 132 94 128C76 126 62 136 46 132C36 128 32 120 38 112Z') + s(14, 'M134 108L154 82') + s(11, 'M155 84L176 97') + s(7, 'M154 78C140 60 112 58 62 34M138 66L146 34M116 58L122 26M94 48L98 20M74 40L74 16M158 76C164 60 162 46 176 30M164 54L186 52') + s(8, 'M48 124L42 176M64 124L70 176M118 122L114 176M132 118L142 176') + s(7, 'M38 114L28 104') },
  { id: 'horse', name: l('Конь', 'Жылқы', 'Horse'), art: f('M40 92C62 78 104 88 124 84C132 70 138 50 150 38L158 28L164 40L188 62L180 74L162 66C158 82 154 100 144 112C124 124 100 116 78 118C60 122 44 118 40 92Z') + s(9, 'M44 88C26 88 20 112 24 142') + s(9, 'M54 112L40 142L46 172M70 114L78 144L70 172M124 112L118 142L126 172M138 108L158 130L148 158') + s(6, 'M142 42L130 46M136 56L124 60M130 70L118 72') },
  { id: 'camel', name: l('Верблюд', 'Түйе', 'Camel'), art: f('M36 118C34 96 46 92 54 74C60 62 72 66 76 88C80 94 86 94 90 88C94 62 108 60 114 76C120 92 128 92 132 104C130 126 112 126 90 122C68 122 44 134 36 118Z') + s(14, 'M128 110C150 118 152 90 154 62') + s(12, 'M154 58L176 66') + s(8, 'M46 122L42 176M62 122L66 176M110 120L106 176M124 118L132 176') + s(7, 'M38 108L26 124') },
  { id: 'bull', name: l('Бык', 'Бұқа', 'Bull'), art: f('M30 100C44 76 84 86 104 72C124 60 144 74 150 92C152 112 138 124 118 124C98 124 84 118 66 124C48 130 28 122 30 100Z') + s(20, 'M142 92L160 104') + s(8, 'M154 90C146 66 158 46 180 44M162 94C164 76 176 66 194 70') + s(10, 'M44 118L40 166M62 118L64 166M116 118L112 166M132 114L138 166') + s(7, 'M32 98C18 104 18 126 22 142') },
  { id: 'wolf', name: l('Волк', 'Бөрі', 'Wolf'), art: f('M44 104C64 92 104 98 126 86L134 62L144 76L152 62L158 80L190 94L184 102L164 102L188 110L180 118L152 112C146 126 126 126 104 122C84 120 62 130 48 126C38 122 36 110 44 104Z') + s(12, 'M44 110C26 110 18 128 12 150') + s(9, 'M54 120L40 146L48 170M70 120L78 170M120 118L114 170M134 114L148 142L142 170') },
  { id: 'leopard', name: l('Барс', 'Барыс', 'Leopard'), art: f('M40 106C66 92 110 96 136 90C142 78 164 74 176 86C186 98 176 112 160 112C150 126 126 128 104 124C82 122 62 132 46 128C34 124 32 112 40 106Z') + s(10, 'M42 110C14 104 14 62 42 56C62 54 64 76 48 76') + s(10, 'M54 122L42 146L50 168M72 122L80 168M124 120L118 168M142 114L158 140L152 166') + s(8, 'M148 84L146 72M166 82L170 70') + [[62, 110], [82, 106], [102, 110], [122, 106], [142, 102]].map(([x, y]) => o(x, y, 5.5, '#000')).join('') },
  { id: 'eagle', name: l('Беркут', 'Бүркіт', 'Eagle'), art: f('M88 54C88 36 108 32 114 44L126 52L113 56C114 64 116 68 118 72C142 58 166 56 192 40C186 66 176 86 156 96L118 110L112 134L132 172L100 160L68 172L88 134L82 110L44 96C24 86 14 66 8 40C34 56 58 58 82 72C86 68 88 62 88 54Z') + s(6, 'M30 66L40 88M50 72L58 94M170 66L160 88M150 72L142 94M100 142V160', '#000') },
  { id: 'crane', name: l('Журавль', 'Тырна', 'Crane'), art: f('M30 96C54 78 92 76 116 90C112 114 84 124 60 116C48 112 38 106 30 96Z') + s(11, 'M110 94C138 96 126 58 146 42') + s(9, 'M146 42L156 42') + s(6, 'M156 42L186 52') + s(7, 'M34 98L10 112M38 104L20 122') + s(7, 'M76 114L82 144L74 180L90 182M94 110L108 138L104 180L120 182') },
  { id: 'sun', name: l('Солнце', 'Күн', 'Sun'), art: s(9, 'M58 100a42 42 0 1 0 84 0a42 42 0 1 0 -84 0') + o(100, 100, 17) + around(16, (c, q, i) => (i % 2 ? o(+p1(100 + 62 * c), +p1(100 + 62 * q), 5.5) : s(8, `M${p1(100 + 58 * c)} ${p1(100 + 58 * q)}L${p1(100 + 86 * c)} ${p1(100 + 86 * q)}`))) },
  { id: 'dancer', name: l('Танцор', 'Биші', 'Dancer'), art: o(100, 38, 15) + s(17, 'M100 64V116') + s(10, 'M98 70L62 84L42 54M102 70L138 60L160 86') + s(11, 'M98 116L74 138L82 176M102 116L132 134L156 166') + s(7, 'M36 46L42 54L34 60M168 84L160 86L166 96') },
  { id: 'chariot', name: l('Колесница', 'Күйме', 'Chariot'), art: spoked(56, 134) + spoked(144, 134) + s(9, 'M56 134H144') + f('M80 112H120V156H80Z') + s(9, 'M100 116V38M64 46H136') + s(12, 'M64 60V32M136 60V32') + s(6, 'M58 26L64 32L70 26M130 26L136 32L142 26') },
]
/** Every fifth visit in a row: the rider himself. */
export const GOLD: Sign = { id: 'gold', name: l('Золотой всадник', 'Алтын салт атты', 'Golden Rider'), art: f('M34 122C54 110 92 116 114 112C122 102 128 88 140 78L146 68L152 78L176 96L168 106L152 100C148 114 144 126 134 134C114 144 92 138 72 140C54 144 38 140 34 122Z') + s(8, 'M38 120C22 118 14 134 12 152') + s(8, 'M48 136L30 160L14 162M64 138L52 170L34 178M118 136L140 160L164 156M130 132L156 146L178 140') + s(15, 'M86 114L90 70') + o(92, 48, 11) + f('M82 44L102 42L98 14Z') + s(8, 'M90 74L124 62M88 114L98 140L88 152') + s(7, 'M122 84C140 74 142 48 126 32') }
export const signById = (id: string): Sign => (id === GOLD.id ? GOLD : SIGNS.find((s) => s.id === id) ?? SIGNS[0])

// ---------- visits ----------
export const VISITS_KEY = 'ak.visits.v3'
export const KEEP_DAYS = 30 // from the guest's last visit: one who comes once a week gets to the fifth
export const SERIES = 5
export const KEEP_MAX = 4000 // 130 orders a day for a month, about 1.3 million characters: the outbox of orders needs its room in the same storage

export type Past = { pid: string; sign: string }
type Cup = Pick<CartLine, 'pid' | 'size' | 'mods' | 'qty'>
/** step: the visit's place in the series, 1…SERIES. here: drunk here or taken away, asked once.
 *  past: the first drink and the sign of every visit of the series, this one last. */
export type Visit = { id: string; day: string; at: number; sign: string; no: number; here: boolean; step: number; cups: Cup[]; past?: Past[] }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isCup = (c: unknown): c is Cup => isObj(c) && typeof c.pid === 'string' && Number.isInteger(c.size) && Number.isInteger(c.qty) && (c.qty as number) > 0
  && Array.isArray(c.mods) && c.mods.every((m) => typeof m === 'string')
const isVisit = (v: unknown): v is Visit => isObj(v) && typeof v.id === 'string' && typeof v.day === 'string' && Number.isFinite(v.at) && typeof v.sign === 'string'
  && Number.isInteger(v.no) && typeof v.here === 'boolean' && Number.isInteger(v.step)
  && Array.isArray(v.cups) && v.cups.length > 0 && v.cups.every(isCup)
  && (v.past === undefined || (Array.isArray(v.past) && v.past.every((x) => isObj(x) && typeof x.pid === 'string' && typeof x.sign === 'string')))

let mem: Visit[] = []
let broken = false // storage blocked or full: `mem` is this session's truth
/** The visits of the last KEEP_DAYS, newest first (a clock stepped back hides none). Never throws. */
export function visits(now: number): Visit[] {
  let all = broken ? mem : []
  try {
    const v: unknown = broken ? null : JSON.parse(localStorage.getItem(VISITS_KEY) ?? 'null')
    if (Array.isArray(v)) all = v.filter(isVisit)
  } catch { /* corrupted: empty; the next write replaces it */ }
  const from = now - KEEP_DAYS * 86_400_000
  return all.filter((v) => v.at >= from).sort((a, b) => b.at - a.at)
}
function save(next: Visit[]) {
  // no room for all: the oldest guests who came once go first, a series that has begun goes last
  const lost = new Set(next.length > KEEP_MAX ? [...next.filter((v) => v.step > 1), ...next.filter((v) => v.step <= 1)].slice(KEEP_MAX) : [])
  mem = lost.size ? next.filter((v) => !lost.has(v)) : next
  try {
    localStorage.setItem(VISITS_KEY, JSON.stringify(mem))
    broken = false
  } catch { broken = true }
}

/** Remembers an accepted order. from: the visit the guest was recognised by; it leaves the list, this one replaces it. */
export function remember(v: Visit, now: number, from?: Visit | null) {
  save([v, ...visits(now).filter((x) => x.id !== from?.id && x.id !== v.id)])
}
export const bySign = (sign: string, now: number) => visits(now).filter((v) => v.sign === sign)

/** The place of a new visit in the series: one arrow a day; after the fifth it starts over. */
export function nextStep(from: Visit | null, today: string): number {
  if (!from) return 1
  if (from.day === today) return from.step
  return from.step >= SERIES ? 1 : from.step + 1
}

/** The surprise of the fifth visit (texts.ts, GIFT). Once: the same guest's second order that day is the fifth visit still,
 *  and brings no second gift. */
export const gifted = (from: Visit | null, step: number, today: string) => step === SERIES && from?.day !== today

/** The series with this visit in it. A visit from before the kiosk kept them is told by its sign and first drink alone. */
export function trail(from: Visit | null, step: number, now: Past): Past[] {
  const old = from && step > 1 ? from.past ?? Array.from({ length: from.step }, () => ({ pid: from.cups[0].pid, sign: from.sign })) : []
  return [...old.slice(0, step - 1), now]
}

/** The sign of a new order: one that few guests have today (so the next visit's list is short) and never the guest's
 *  last one; the series' last visit is always the golden one. */
export function draw(now: number, today: string, step: number, from: Visit | null, r: () => number = Math.random): string {
  if (step >= SERIES) return GOLD.id
  const used = new Map<string, number>()
  for (const v of visits(now)) if (v.day === today) used.set(v.sign, (used.get(v.sign) ?? 0) + 1)
  const free = SIGNS.filter((s) => s.id !== from?.sign)
  const least = Math.min(...free.map((s) => used.get(s.id) ?? 0))
  const pool = free.filter((s) => (used.get(s.id) ?? 0) === least)
  return pool[Math.floor(r() * pool.length)].id
}
