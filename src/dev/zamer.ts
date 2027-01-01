// ?zamer, in the preview only: the page goes the guest's way by itself and says how smooth it was, in numbers that can be read off a
// photo of the iPad. Nothing else can look into its Safari from a Windows computer. It taps and swipes with made-up pointer
// events, so the kiosk does what it does for a finger.
//   ?zamer                 one way through: the menu, drinks, quick swipes, an order, and the menu opened in the middle of a film
//   ?zamer&potom=<address> then the same on another preview, which shows both columns: «было» and «стало»
//   ?zamer&chasti          one way, then the menu and a drink again with a part of the picture taken away each time: what is it that costs
//   ?zamer=dolgo&min=60    the same way again and again for so many minutes: does it slow down, does Safari throw the page out
import { build } from '../build'

/** gap: the longest time without a new picture, ms. lost: the share of pictures that did not come in time, %. first: from the tap to the
 *  first new picture. photo: from the tap till the large photo can be drawn. stall: ms lost in gaps one can see. */
type Row = { gap: number; lost: number; first: number; photo: number; stall: number }
type Rows = Record<string, Row>
type Long = { from: number; till: number; rounds: number; loads: number; own: number; build: string; gaps: number[]; stalls: number[]; errors: number }

const STEPS = ['Открыть меню', 'Прокрутить меню', 'Открыть напиток', 'Быстро листать', 'Добавить в заказ', 'Открыть «Ваш заказ»', 'Заказать', 'Бариста принял', 'Меню посреди ролика'] as const
type Step = (typeof STEPS)[number]
const DRINKS = ['cappuccino', 'red-arrow', 'cocoa', 'bumble'] // stock photos and the shop's own, and all three studios
const SWIPES = 8, SWIPE_EVERY = 340
const KEY = 'ak.zamer'
const query = new URLSearchParams(location.search)

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const frame = () => new Promise<number>((r) => requestAnimationFrame(() => r(performance.now())))
const find = (q: string) => document.querySelector<HTMLElement>(q)
async function until<T>(what: () => T | null | undefined | false, ms: number): Promise<T | null> {
  for (const end = performance.now() + ms; performance.now() < end; await wait(60)) { const v = what(); if (v) return v }
  return null
}

let strip: HTMLElement | null = null
const say = (text: string) => { if (strip) strip.textContent = text }

// ---- the finger ----
const point = (el: Element, type: string, x: number, y: number) =>
  el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: type === 'pointermove' ? -1 : 0 }))
const middle = (el: Element) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] as const }
async function press(el: Element) { const [x, y] = middle(el); point(el, 'pointerdown', x, y); await wait(80); point(el, 'pointerup', x, y) }
async function swipe() {
  const el = find('.nx-stage')!, w = innerWidth, y = innerHeight * 0.42
  point(el, 'pointerdown', w * 0.78, y)
  for (let i = 1; i <= 7; i++) { await frame(); point(el, 'pointermove', w * (0.78 - 0.075 * i), y) }
  point(el, 'pointerup', w * 0.2, y)
}

// ---- the watch ----
let tick = 1000 / 60 // ms between two pictures; 33 when the iPad saves its battery
async function pace() {
  const all: number[] = []
  let last = await frame()
  for (let i = 0; i < 50; i++) { const t = await frame(); all.push(t - last); last = t }
  return all.sort((a, b) => a - b)[25]
}
/** What the large picture needs until it can be drawn. */
const drawn = async (q: string, t0: number) => {
  const img = await until(() => document.querySelector<HTMLImageElement>(q), 1500)
  await img?.decode?.().catch(() => {})
  return performance.now() - t0
}
/** act is the tap itself. Watched for ms after it. */
async function watch(act: () => unknown, ms: number, photo?: string): Promise<Row> {
  const times: number[] = []
  let on = true
  const loop = () => { times.push(performance.now()); if (on) requestAnimationFrame(loop) }
  await frame()
  const t0 = performance.now()
  requestAnimationFrame(loop)
  const acted = act()
  const pic = photo ? drawn(photo, t0) : Promise.resolve(0)
  await Promise.all([acted, wait(ms)])
  on = false
  const gaps = times.map((t, i) => t - (i ? times[i - 1] : t0)), due = (times[times.length - 1] - t0) / tick
  return {
    gap: Math.round(Math.max(...gaps)), first: Math.round((times[1] ?? times[0]) - t0), photo: Math.round(await pic),
    lost: Math.max(0, Math.round((1 - times.length / due) * 100)), stall: Math.round(gaps.reduce((n, g) => n + (g > tick * 2.5 ? g - tick : 0), 0)),
  }
}
const worst = (a: Row | undefined, b: Row): Row => (a ? { gap: Math.max(a.gap, b.gap), first: Math.max(a.first, b.first), photo: Math.max(a.photo, b.photo), lost: Math.max(a.lost, b.lost), stall: a.stall + b.stall } : b)

// ---- the guest's way ----
const on = (phase: string) => until(() => find(`.nx.is-${phase}`), 4000)
async function way(film: boolean): Promise<Rows> {
  const rows: Rows = {}
  const step = async (name: Step, el: () => Element | null, ms: number, photo?: string, act?: (el: HTMLElement) => unknown) => {
    say(`Проверка идёт сама, экран не трогайте. ${STEPS.indexOf(name) + 1} из ${STEPS.length}: ${name}`)
    await wait(250)
    const to = (await until(el, 4000)) as HTMLElement | null
    if (!to) throw new Error(name)
    if (!act) await press(to)
    rows[name] = worst(rows[name], await watch(() => (act ? act(to) : to.click()), ms, photo))
  }
  await until(() => find('.nx.is-splash') && !find('.nx-film.on'), 40_000)
  await step('Открыть меню', () => find('.nx-cta'), 1600, '.nx-tile .nx-cut')
  await on('menu')
  await step('Прокрутить меню', () => find('.nx-scroll'), 1500, undefined, async (el) => { for (let i = 0; i < 80; i++) { await frame(); el.scrollTop += i < 60 ? 32 : 10 } })
  for (const id of DRINKS) {
    const tile = () => find(`.nx-tile[data-id="${id}"] .nx-pick`)
    tile()?.scrollIntoView({ block: 'center' })
    await wait(700)
    await step('Открыть напиток', tile, 1300, '.nx-cup.now img.nx-cut')
    await on('drink')
    if (id !== DRINKS[DRINKS.length - 1]) { await wait(300); find('.nx-back')?.click(); await on('menu') }
  }
  await wait(1500) // the drink has come to rest
  await step('Быстро листать', () => find('.nx-stage'), SWIPES * SWIPE_EVERY + 900, undefined, async () => { for (let i = 0; i < SWIPES; i++) { const t = wait(SWIPE_EVERY); await swipe(); await t } })
  await wait(500)
  await step('Добавить в заказ', () => find('.nx-add:not(:disabled)'), 1700)
  await on('menu')
  await step('Открыть «Ваш заказ»', () => find('.nx-tray.full'), 1300)
  ;(await until(() => find('.nx-way'), 3000))?.click()
  await wait(700)
  await step('Заказать', () => find('.nx-main:not(:disabled)'), 1500)
  await wait(600)
  const hold = await until(() => find('.nx-hold'), 3000)
  if (!hold) throw new Error('Бариста')
  const [x, y] = middle(hold)
  point(hold, 'pointerdown', x, y)
  await wait(1400)
  await step('Бариста принял', () => hold, 2600, undefined, () => {})
  point(hold, 'pointerup', x, y)
  await on('done')
  ;(await until(() => find('.nx-ticket .nx-btn'), 3000))?.click()
  await on('splash')
  if (film) {
    say('Проверка идёт сама, экран не трогайте. Жду ролик на заставке, до минуты')
    if (await until(() => find('.nx-film.on'), 75_000)) {
      await wait(2500)
      await step('Меню посреди ролика', () => find('.nx-cta'), 1600, '.nx-tile .nx-cut')
      await on('menu')
      await wait(400)
      find('.nx-grab')?.click()
      await on('splash')
    }
  }
  return rows
}

// ---- what it says ----
const pack = (r: Rows) => STEPS.map((s) => (r[s] ? [r[s].gap, r[s].lost, r[s].first, r[s].photo, r[s].stall].join('.') : '')).join('_')
const unpack = (t: string): Rows => Object.fromEntries(t.split('_').flatMap((v, i) => { const [gap, lost, first, photo, stall] = v.split('.').map(Number); return v && STEPS[i] && Number.isFinite(stall) ? [[STEPS[i], { gap, lost, first, photo, stall }]] : [] }))
const stalls = (r: Rows) => Object.values(r).reduce((n, v) => n + v.stall, 0)
const where = () => `${innerWidth}×${innerHeight} · ${/Version\/[\d.]+/.exec(navigator.userAgent)?.[0].replace('Version/', 'Safari ') ?? 'не Safari'} · ${Math.round(1000 / tick)} к/с · ${build()}`

/** What is taken away, one at a time, to see what it costs this iPad. The page is loaded anew for each: only a first time is a first time. */
const PARTS: [name: string, css: string, theme?: string][] = [
  ['Как есть', ''],
  ['Без стекла', '* { -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }'],
  ['Без огоньков, солнца', '.ny-lit, .ny-ring, .ny-tree img + img, .nz-sun { display: none !important; }'],
  ['Без веток, лент', '.ny-branches, .ny-tree, .nx-edge, .ny-frost, .nz-hangings, .nz-hem { display: none !important; }'],
  ['Без пола и стен', '.nx-ground { display: none !important; }'],
  ['Без темы', '', 'none'],
]
/** Each part as menu-drink-swipes, each of them gap.stall. */
async function part(css: string) {
  const el = document.createElement('style')
  el.textContent = css
  document.head.append(el)
  await ready()
  await until(() => find('.nx.is-splash') && !find('.nx-film.on'), 40_000)
  await wait(1500) // the menu lies under the stage by then
  const out: string[] = [], step = async (act: () => unknown, ms: number) => { await wait(250); const r = await watch(act, ms); out.push(`${r.gap}.${r.stall}`) }
  await step(() => find('.nx-cta')?.click(), 1600)
  await on('menu')
  await step(() => find('.nx-tile[data-id="cappuccino"] .nx-pick')?.click(), 1500)
  await on('drink')
  await wait(1500)
  await step(async () => { for (let i = 0; i < 6; i++) { const t = wait(SWIPE_EVERY); await swipe(); await t } }, 6 * SWIPE_EVERY + 900)
  return out.join('-')
}
async function parts() {
  const done = (query.get('chasti') ?? '').split('_').filter(Boolean), i = done.length
  say(`Проверка идёт сама, экран не трогайте. Часть ${i + 1} из ${PARTS.length}`)
  done.push(await part(PARTS[i][1]))
  const u = new URL(location.href)
  u.searchParams.set('chasti', done.join('_'))
  const theme = PARTS[i + 1]?.[2] ?? query.get('tema')
  if (theme) u.searchParams.set('theme', theme)
  else u.searchParams.delete('theme')
  if (done.length < PARTS.length) return void (location.href = u.href)
  await pace()
  report(unpack(query.get('stalo') ?? ''), query.get('do') ? unpack(query.get('do')!) : null, done.map((d, n) => [PARTS[n][0], ...d.split('-').map((v) => v.replace('.', ' / '))]))
}

function panel(title: string, head: string[], lines: (string | number)[][], foot: string[], more?: (string | number)[][]) {
  strip?.remove()
  const el = document.createElement('div')
  el.id = 'zamer'
  el.style.cssText = 'position:fixed;inset:0;z-index:999;overflow:auto;background:#fff;color:#111;padding:28px 24px;font:20px/1.35 system-ui'
  const add = (to: HTMLElement, tag: string, text: string, css = '') => { const e = document.createElement(tag); e.textContent = text; e.style.cssText = css; to.append(e); return e }
  add(el, 'h1', title, 'font:700 32px/1.2 system-ui;margin:0 0 14px')
  let table: HTMLElement
  const begin = () => (table = add(el, 'table', '', 'width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums'))
  const row = (cells: (string | number)[], tag: string) => { const tr = add(table, 'tr', ''); cells.forEach((c, i) => add(tr, tag, String(c), `padding:7px 6px;border-bottom:1px solid #ccc;text-align:${i ? 'right' : 'left'};font-weight:${tag === 'th' ? 700 : 400};font-size:${tag === 'th' ? 17 : 20}px`)) }
  begin()
  row(head, 'th')
  lines.forEach((l) => row(l, 'td'))
  if (more) { add(el, 'p', 'Что из этого тяжело. Самая длинная заминка / всего заминок, мс', 'margin:22px 0 4px;font-weight:700'); begin(); row(['', 'Меню', 'Напиток', 'Листать'], 'th'); more.forEach((l) => row(l, 'td')) }
  foot.forEach((t) => add(el, 'p', t, 'margin:14px 0 0;font-size:18px'))
  document.body.append(el)
}

function report(now: Rows, before: Rows | null, more?: (string | number)[][]) {
  const v = (r: Row | undefined, k: keyof Row) => (r ? r[k] : '—'), two = (s: Step, k: keyof Row) => (before ? `${v(before[s], k)} → ${v(now[s], k)}` : v(now[s], k))
  panel(before ? 'Плавность: было → стало' : 'Плавность киоска', ['Шаг', 'Самая длинная заминка, мс', 'Потеряно кадров, %', 'Фото готово, мс'],
    STEPS.map((s) => [s, two(s, 'gap'), two(s, 'lost'), ['Открыть меню', 'Открыть напиток', 'Меню посреди ролика'].includes(s) ? two(s, 'photo') : '']),
    [`Заминок всего: ${before ? `${stalls(before)} → ` : ''}${stalls(now)} мс. Меньше 50 мс глаз не замечает.`, where(), 'Сфотографируйте этот экран и пришлите в чат. Потом закройте страницу и откройте киоск с иконки «Домой».'], more)
}

async function ready() {
  say('Проверка идёт сама, экран не трогайте. Загружаю картинки и ролик, до минуты')
  await until(() => find('.nx-cta'), 20_000)
  let n = -1, still = 0
  for (let i = 0; i < 45 && still < 4; i++) { const m = performance.getEntriesByType('resource').length; still = m === n ? still + 1 : 0; n = m; await wait(1000) }
  const t = await pace()
  tick = t > 28 ? 1000 / 30 : t > 12 ? 1000 / 60 : 1000 / 120 // a screen has one of these; a busy page only looks slower
}

async function once() {
  await ready()
  const rows = await way(true), next = query.get('potom'), had = query.get('do')
  // on to the other preview of this project, and nowhere else
  if (next && /^https:\/\/archers-kiosk-[a-z0-9-]+\.vercel\.app$/.test(next)) {
    const u = new URL(next)
    for (const [k, v] of query) if (k !== 'potom') u.searchParams.set(k, v)
    u.searchParams.set('do', pack(rows))
    location.href = u.href
    return
  }
  if (!query.has('chasti')) return report(rows, had ? unpack(had) : null)
  const u = new URL(location.href)
  for (const [k, v] of [['zamer', 'chasti'], ['stalo', pack(rows)], ['chasti', ''], ['tema', query.get('theme') ?? '']]) u.searchParams.set(k, v)
  location.href = u.href
}

/** The way again and again. It is kept in the storage, so a page that Safari threw out and loaded again goes on and counts it. */
async function long() {
  const had = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Long | null, mine = build(), mins = Math.min(600, Number(query.get('min')) || 30)
  const s: Long = had && had.till > Date.now() ? had : { from: Date.now(), till: Date.now() + mins * 60_000, rounds: 0, loads: -1, own: 0, build: mine, gaps: [], stalls: [], errors: 0 }
  if (s.build === mine) s.loads++
  else { s.own++; s.build = mine } // the kiosk took a new build by itself: not Safari's doing
  const keep = () => localStorage.setItem(KEY, JSON.stringify(s))
  addEventListener('error', () => { s.errors++; keep() })
  keep()
  await ready()
  while (Date.now() < s.till) {
    try {
      const r = await way(s.rounds % 3 === 0)
      s.rounds++
      s.gaps.push(Math.max(...Object.values(r).map((v) => v.gap)))
      s.stalls.push(stalls(r))
    } catch { s.errors++; location.reload(); s.own++; keep(); return }
    keep()
    await wait(s.rounds % 5 === 0 ? 45_000 : 1500) // now and then nobody comes, and the films go
  }
  localStorage.removeItem(KEY)
  const mean = (a: number[]) => (a.length ? Math.round(a.reduce((n, v) => n + v, 0) / a.length) : 0), few = Math.max(1, Math.min(5, Math.floor(s.stalls.length / 2)))
  panel('Проверка на прочность', ['', 'В начале', 'В конце'], [
    ['Заминок за один заказ, мс', mean(s.stalls.slice(0, few)), mean(s.stalls.slice(-few))],
    ['Самая длинная заминка, мс', mean(s.gaps.slice(0, few)), mean(s.gaps.slice(-few))],
  ], [`Минут: ${Math.round((Date.now() - s.from) / 60_000)}, заказов: ${s.rounds}`, `Safari сам перезагрузил страницу: ${s.loads} раз, ошибок: ${s.errors}`, where(), 'Сфотографируйте этот экран и пришлите в чат.'])
}

let begun = false
export function zamer() {
  if (begun) return
  begun = true
  // a made-up finger cannot be captured
  const real = Element.prototype.setPointerCapture
  Element.prototype.setPointerCapture = function (id) { try { real.call(this, id) } catch { /* not a real one */ } }
  strip = document.createElement('p')
  strip.style.cssText = 'position:fixed;z-index:99;left:0;right:0;bottom:0;margin:0;padding:8px 12px;background:#000;color:#fff;font:16px/1.3 system-ui;pointer-events:none;text-align:center'
  document.body.append(strip)
  void navigator.wakeLock?.request('screen').catch(() => {})
  ;(query.get('zamer') === 'dolgo' ? long() : query.get('zamer') === 'chasti' ? parts() : once()).catch((e: unknown) => panel('Проверка остановилась', ['Где', ''], [[e instanceof Error ? e.message : String(e), '']], [where(), 'Сфотографируйте этот экран и пришлите в чат.']))
}
