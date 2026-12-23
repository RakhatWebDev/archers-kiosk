// «Чашка дня»: every order gets a sign drawn in milk foam. The barista calls the drink by it (no name to type), and on
// the next visit the guest finds the order again by it (no phone number). The sign comes with a small goal for the day.
// Pure apart from localStorage. No personal data: a visit keeps the drinks, the sign and the goal only.
import type { CartLine, L } from '../data'

const l = (ru: string, kk: string, en: string): L => ({ ru, kk, en })

/** art: SVG markup in a 200×200 box. White is milk; #000 is coffee showing through (foam.ts, <SignArt>). */
export type Sign = { id: string; name: L; art: string }

const D = 'fill="#000"'
const S = 'fill="none" stroke="#000" stroke-linecap="round" stroke-linejoin="round"'
const eyes = (x: number, y: number, r = 7) => `<circle cx="${100 - x}" cy="${y}" r="${r}" ${D}/><circle cx="${100 + x}" cy="${y}" r="${r}" ${D}/>`
const quills = Array.from({ length: 25 }, (_, i) => {
  const a = Math.PI * (0.92 + (1.16 * i) / 24), r = i % 2 ? 62 : 84
  return `${(100 + r * Math.cos(a)).toFixed(1)} ${(112 + r * Math.sin(a)).toFixed(1)}`
}).join('L')

export const SIGNS: Sign[] = [
  { id: 'fox', name: l('Лиса', 'Түлкі', 'Fox'), art: `<path d="M26 30Q48 38 74 66Q100 58 126 66Q152 38 174 30Q182 78 166 108Q150 142 100 176Q50 142 34 108Q18 78 26 30Z"/><path d="M40 52Q50 58 60 72Q48 80 44 88Q38 70 40 52ZM160 52Q150 58 140 72Q152 80 156 88Q162 70 160 52Z" ${D}/><path d="M34 112Q76 112 92 156M166 112Q124 112 108 156" stroke-width="7" ${S}/>${eyes(30, 100)}<ellipse cx="100" cy="163" rx="11" ry="8" ${D}/>` },
  { id: 'owl', name: l('Сова', 'Үкі', 'Owl'), art: `<path d="M44 30Q70 48 100 46Q130 48 156 30Q166 60 164 104Q160 178 100 180Q40 178 36 104Q34 60 44 30Z"/><circle cx="72" cy="86" r="27" ${D}/><circle cx="128" cy="86" r="27" ${D}/><circle cx="72" cy="86" r="19"/><circle cx="128" cy="86" r="19"/><circle cx="74" cy="87" r="9" ${D}/><circle cx="126" cy="87" r="9" ${D}/><path d="M91 100L109 100L100 118Z" ${D}/><path d="M66 134Q75 144 84 134Q92 144 100 134Q108 144 116 134Q125 144 134 134M75 153Q84 163 92 153Q100 163 108 153Q116 163 125 153" stroke-width="6" ${S}/>` },
  { id: 'cat', name: l('Кошка', 'Мысық', 'Cat'), art: `<path d="M38 26L76 56Q100 50 124 56L162 26Q170 70 168 106Q162 168 100 170Q38 168 32 106Q30 70 38 26Z"/><path d="M48 50L64 64Q54 70 49 80ZM152 50L136 64Q146 70 151 80Z" ${D}/><path d="M58 100Q70 88 82 100M118 100Q130 88 142 100M100 128V138M100 138Q90 150 80 142M100 138Q110 150 120 142M20 114L52 120M18 138L52 134M180 114L148 120M182 138L148 134" stroke-width="6" ${S}/><path d="M90 118H110L100 129Z" ${D}/>` },
  { id: 'bear', name: l('Медведь', 'Аю', 'Bear'), art: `<circle cx="50" cy="56" r="27"/><circle cx="150" cy="56" r="27"/><ellipse cx="100" cy="108" rx="70" ry="66"/><circle cx="50" cy="56" r="12" ${D}/><circle cx="150" cy="56" r="12" ${D}/><ellipse cx="100" cy="132" rx="34" ry="27" stroke-width="6" ${S}/>${eyes(32, 94, 8)}<ellipse cx="100" cy="121" rx="13" ry="9" ${D}/><path d="M100 130V142M88 143Q100 152 112 143" stroke-width="5" ${S}/>` },
  { id: 'hare', name: l('Заяц', 'Қоян', 'Hare'), art: `<ellipse cx="74" cy="60" rx="19" ry="48" transform="rotate(-10 74 60)"/><ellipse cx="126" cy="60" rx="19" ry="48" transform="rotate(10 126 60)"/><ellipse cx="100" cy="132" rx="56" ry="48"/><ellipse cx="74" cy="58" rx="8" ry="32" transform="rotate(-10 74 58)" ${D}/><ellipse cx="126" cy="58" rx="8" ry="32" transform="rotate(10 126 58)" ${D}/>${eyes(26, 122, 8)}<path d="M91 138H109L100 148Z" ${D}/><path d="M100 148V156M100 156Q91 164 83 158M100 156Q109 164 117 158" stroke-width="5" ${S}/>` },
  { id: 'hedgehog', name: l('Ёж', 'Кірпі', 'Hedgehog'), art: `<path d="M${quills}L160 150Q140 172 100 172Q60 172 40 150Z"/><path d="M50 128Q52 92 78 96Q92 98 100 112Q108 98 122 96Q148 92 150 128" stroke-width="7" ${S}/>${eyes(22, 126, 8)}<ellipse cx="100" cy="144" rx="11" ry="9" ${D}/><path d="M88 158Q100 166 112 158" stroke-width="5" ${S}/>` },
  { id: 'swan', name: l('Лебедь', 'Аққу', 'Swan'), art: `<path d="M22 58L52 48Q58 26 80 28Q106 32 100 66Q94 94 86 112Q104 94 140 92Q172 92 184 70Q190 122 162 148Q136 172 96 170Q46 168 46 128Q46 108 66 84Q80 66 72 56Q64 50 54 62Z"/><circle cx="72" cy="44" r="5" ${D}/><path d="M98 134Q132 136 164 112M92 152Q126 156 154 138" stroke-width="7" ${S}/>` },
  { id: 'deer', name: l('Олень', 'Бұғы', 'Deer'), art: `<path d="M78 82Q46 72 38 26M60 66Q36 66 22 48M50 48Q60 38 60 22M122 82Q154 72 162 26M140 66Q164 66 178 48M150 48Q140 38 140 22" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round"/><path d="M70 92Q46 82 30 94Q42 114 66 112Q70 146 84 168Q100 184 116 168Q130 146 134 112Q158 114 170 94Q154 82 130 92Q116 72 100 72Q84 72 70 92Z"/>${eyes(19, 116)}<ellipse cx="100" cy="162" rx="13" ry="9" ${D}/>` },
  { id: 'butterfly', name: l('Бабочка', 'Көбелек', 'Butterfly'), art: `<path d="M94 96Q80 34 36 32Q12 40 22 78Q30 108 94 104ZM106 96Q120 34 164 32Q188 40 178 78Q170 108 106 104ZM94 110Q46 106 38 134Q36 166 62 168Q88 164 94 122ZM106 110Q154 106 162 134Q164 166 138 168Q112 164 106 122Z"/><path d="M98 74Q90 50 78 42M102 74Q110 50 122 42" stroke="#fff" fill="none" stroke-width="5" stroke-linecap="round"/><circle cx="52" cy="66" r="13" ${D}/><circle cx="148" cy="66" r="13" ${D}/><circle cx="64" cy="140" r="9" ${D}/><circle cx="136" cy="140" r="9" ${D}/>` },
  { id: 'eagle', name: l('Беркут', 'Бүркіт', 'Eagle'), art: `<path d="M100 40Q114 40 116 58Q146 34 190 44Q184 58 172 62Q180 66 176 74Q168 80 158 78Q162 86 154 92Q144 96 134 92Q126 112 118 122L132 164Q100 178 68 164L82 122Q74 112 66 92Q56 96 46 92Q38 86 42 78Q32 80 24 74Q20 66 28 62Q16 58 10 44Q54 34 84 58Q86 40 100 40Z"/><circle cx="93" cy="55" r="4" ${D}/><circle cx="107" cy="55" r="4" ${D}/><path d="M94 62H106L100 74Z" ${D}/><path d="M92 92Q100 100 108 92M90 108Q100 118 110 108M88 160L93 140M112 160L107 140" stroke-width="5" ${S}/>` },
  { id: 'leopard', name: l('Барс', 'Барыс', 'Leopard'), art: `<circle cx="52" cy="54" r="22"/><circle cx="148" cy="54" r="22"/><path d="M100 40Q168 42 170 104Q168 172 100 174Q32 172 30 104Q32 42 100 40Z"/><circle cx="52" cy="54" r="9" ${D}/><circle cx="148" cy="54" r="9" ${D}/><path d="M66 102L86 108M134 102L114 108M100 134V144M100 144Q88 154 78 146M100 144Q112 154 122 146" stroke-width="7" ${S}/><path d="M87 120H113L100 135Z" ${D}/><path d="M100 52V66M82 58L86 70M118 58L114 70M48 90L58 94M46 112L56 112M152 90L142 94M154 112L144 112M54 134L62 130M146 134L138 130" stroke-width="7" ${S}/>` },
  { id: 'penguin', name: l('Пингвин', 'Пингвин', 'Penguin'), art: `<path d="M100 22Q146 24 150 78Q152 96 172 128Q176 138 164 138Q156 136 152 130Q150 178 100 180Q50 178 48 130Q44 136 36 138Q24 138 28 128Q48 96 50 78Q54 24 100 22Z"/><path d="M100 60Q112 44 126 54Q136 66 128 84Q140 100 138 126Q134 164 100 166Q66 164 62 126Q60 100 72 84Q64 66 74 54Q88 44 100 60Z" stroke-width="7" ${S}/>${eyes(15, 72, 6)}<path d="M89 84H111L100 98Z" ${D}/>` },
]
/** Every fifth visit in a row draws the archer's own target. */
export const GOLD: Sign = { id: 'gold', name: l('Золотой лучник', 'Алтын мерген', 'Golden Archer'), art: `<circle cx="100" cy="100" r="84"/><circle cx="100" cy="100" r="60" ${D}/><circle cx="100" cy="100" r="42"/><circle cx="100" cy="100" r="20" ${D}/><path d="M100 100L172 28" stroke="#fff" stroke-width="20"/><path d="M100 100L172 28M150 50V28M150 50H172M164 36V14M164 36H186" stroke-width="8" ${S}/>` }
export const signById = (id: string): Sign => (id === GOLD.id ? GOLD : SIGNS.find((s) => s.id === id) ?? SIGNS[0])

export const GOALS: L[] = [
  l('Позвоните тому, кому давно собирались', 'Көптен хабарласпаған адамыңызға қоңырау шалыңыз', 'Call someone you have been meaning to call'),
  l('Пройдите сегодня дорогой, которой ещё не ходили', 'Бүгін бұрын жүрмеген жолмен жүріп көріңіз', 'Take a route you have never taken'),
  l('Скажите сегодня три комплимента', 'Бүгін үш адамға жылы сөз айтыңыз', 'Give three compliments today'),
  l('Закончите одно дело, которое всё откладывали', 'Кейінге қалдырып жүрген бір ісіңізді аяқтаңыз', 'Finish one thing you keep putting off'),
  l('Двадцать минут без телефона', 'Жиырма минут телефонсыз өткізіңіз', 'Twenty minutes without your phone'),
  l('Сфотографируйте что-нибудь красивое по дороге', 'Жолда әдемі бір нәрсені суретке түсіріңіз', 'Photograph something beautiful on your way'),
  l('Спросите коллегу, как у него дела, и дослушайте', 'Әріптесіңізден хал-жағдайын сұрап, соңына дейін тыңдаңыз', 'Ask a colleague how they are and listen to the end'),
  l('Уйдите сегодня с работы вовремя', 'Бүгін жұмыстан уақытында қайтыңыз', 'Leave work on time today'),
  l('Поднимитесь по лестнице вместо лифта', 'Лифттің орнына баспалдақпен көтеріліңіз', 'Take the stairs, not the lift'),
  l('Включите песню, которую не слушали год', 'Бір жыл тыңдамаған әніңізді қосыңыз', 'Play a song you have not heard for a year'),
  l('Поблагодарите того, кто не ждёт', 'Күтпеген адамға алғыс айтыңыз', 'Thank someone who does not expect it'),
  l('Запишите одну идею, пока пьёте', 'Ішіп отырып, бір ойыңызды жазып қойыңыз', 'Write down one idea while you drink'),
]

// ---------- visits ----------
export const VISITS_KEY = 'ak.visits.v1'
export const KEEP_DAYS = 7
export const SERIES = 5
const KEEP_MAX = 1500 // about 200 orders a day for a week

type Cup = Pick<CartLine, 'pid' | 'size' | 'mods' | 'qty'>
/** trail: how the goals before this visit went, oldest first (true = hit); its length + 1 is the visit's place in the series. */
export type Visit = { id: string; day: string; at: number; sign: string; no: number; goal: number; trail: boolean[]; cups: Cup[] }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isCup = (c: unknown): c is Cup => isObj(c) && typeof c.pid === 'string' && Number.isInteger(c.size) && Number.isInteger(c.qty) && (c.qty as number) > 0
  && Array.isArray(c.mods) && c.mods.every((m) => typeof m === 'string')
const isVisit = (v: unknown): v is Visit => isObj(v) && typeof v.id === 'string' && typeof v.day === 'string' && Number.isFinite(v.at) && typeof v.sign === 'string'
  && Number.isInteger(v.no) && Number.isInteger(v.goal) && Array.isArray(v.trail) && v.trail.every((x) => typeof x === 'boolean')
  && Array.isArray(v.cups) && v.cups.length > 0 && v.cups.every(isCup)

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
  mem = next.slice(0, KEEP_MAX)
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

/** The trail a new visit starts with: the last goal's answer joins it, once a day; a finished series starts over. */
export function nextTrail(from: Visit | null, hit: boolean, today: string): boolean[] {
  if (!from) return []
  if (from.day === today) return from.trail
  return from.trail.length + 1 >= SERIES ? [] : [...from.trail, hit]
}

/**
 * The sign and the goal of a new order: a sign few guests have today (the barista calls it aloud, so two alike should
 * not wait side by side) and never the guest's last one; the series' last visit is always the golden one.
 */
export function draw(now: number, today: string, trail: boolean[], from: Visit | null, r: () => number = Math.random): { sign: string; goal: number } {
  const goals = GOALS.map((_, i) => i).filter((i) => i !== from?.goal)
  const goal = goals[Math.floor(r() * goals.length)]
  if (trail.length + 1 >= SERIES) return { sign: GOLD.id, goal }
  const used = new Map<string, number>()
  for (const v of visits(now)) if (v.day === today) used.set(v.sign, (used.get(v.sign) ?? 0) + 1)
  const free = SIGNS.filter((s) => s.id !== from?.sign)
  const least = Math.min(...free.map((s) => used.get(s.id) ?? 0))
  const pool = free.filter((s) => (used.get(s.id) ?? 0) === least)
  return { sign: pool[Math.floor(r() * pool.length)].id, goal }
}
