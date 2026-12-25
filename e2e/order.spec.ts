// One guest order through the kiosk before «Стекло» (src/Kiosk.tsx), end to end, on the dev server's /?old#/dev-kiosk (the in-memory fake DB): splash →
// size chip → cart → «Оформить» → details → «Удерживайте, чтобы заказать» (held) → «Бариста: удерживайте» → thank-you → splash, then the
// fake holds the order once. The offline variant keeps it in the outbox until the browser is back online. Staff cancel
// an accepted order on the kiosk (PIN) and the owner in #/dev-admin's «Заказы», and put it back.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { HOLD_DRAW_MS } from '../src/fx/aim'
import { HOLD_ACCEPT_MS } from '../src/orderFlow'

const OUTBOX = 'ak.outbox.v1'
const NOON = new Date('2026-12-08T12:00:00+05:00')   // a Tuesday the sample hours keep open, whatever the real time
const NAME = 'Ана'

type Row = { id: string; name: string | null; status?: string }
type DevWindow = { akDevDb: () => { from: (t: string) => { select: (c: string) => PromiseLike<{ data: Row[] | null }> } } }

/** The fake DB's orders (src/dev/DevKiosk.tsx puts the fake on window on the dev route). */
const orders = (page: Page) =>
  page.evaluate(async () => ((await (window as unknown as DevWindow).akDevDb().from('orders').select('*')).data ?? [])
    .map((o) => ({ id: o.id, name: o.name })))

/** The place_order jobs still in the kiosk's outbox. */
const queued = (page: Page) =>
  page.evaluate((key) => (JSON.parse(localStorage.getItem(key) ?? '[]') as { fn: string; args: { p_id: string; p_name: string | null } }[])
    .filter((j) => j.fn === 'place_order').map((j) => ({ id: j.args.p_id, name: j.args.p_name })), OUTBOX)

const BARISTA = 'Бариста: удерживайте'

/** The barista's accept: the one place that knows the gesture. One finger holds the button past HOLD_ACCEPT_MS. */
async function acceptAsBarista(page: Page) {
  await page.getByRole('button', { name: BARISTA, exact: true }).hover()   // waits until the printed card has stopped
  await page.mouse.down()
  await page.waitForTimeout(HOLD_ACCEPT_MS + 100)
  await page.mouse.up()
}

/** The guest's hold on «Удерживайте, чтобы заказать»: the bow draws HOLD_DRAW_MS and shoots by itself, before the lift. */
async function holdToOrder(page: Page) {
  const confirm = page.getByRole('button', { name: /^Удерживайте, чтобы заказать · / })
  await confirm.waitFor()
  await page.waitForTimeout(400)   // the quiet window after a screen change, as in tap()
  await confirm.hover()
  await page.mouse.down()
  await page.waitForTimeout(HOLD_DRAW_MS + 300)
  await page.mouse.up()
}

/**
 * A guest's tap. The kiosk ignores a tap within 350 ms of a screen change (gesture.ts tooFresh: the second half of a
 * double tap), so the test waits as long as a person would before tapping on.
 */
async function tap(target: Locator) {
  await target.waitFor()
  await target.page().waitForTimeout(400)
  await target.click()
}

/** From a fresh page to the details, filled in: Russian, one Американо 350 мл, «Здесь», the name typed on the kiosk keyboard. */
async function orderUpToDetails(page: Page, clock = true) {
  if (clock) await page.clock.install({ time: NOON })   // time flows from NOON; the tests jump it past a sync tick
  await page.goto('/?old#/dev-kiosk')
  const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true })
  await tap(button('Русский'))
  await tap(button('Добавить Американо 350 мл, 1 190 ₸'))
  await tap(button(/Оформить/))
  await tap(button('Далее'))
  await tap(button('Здесь'))
  for (const key of NAME.toUpperCase()) await tap(button(key))   // the keycaps carry capitals; the case is CSS
  await expect(button(/^Удерживайте, чтобы заказать · 1 190 ₸/)).toBeVisible()
}

/** ...and on to the Show: the guest holds «Удерживайте, чтобы заказать». */
async function orderUpToShow(page: Page) {
  await orderUpToDetails(page)
  await holdToOrder(page)
  await expect(page.getByRole('heading', { name: `Спасибо, ${NAME}!` })).toBeVisible()
  await expect(page.getByRole('button', { name: BARISTA, exact: true })).toBeVisible()
}

/** After the thank-you the kiosk is back on the splash. */
async function thanksThenSplash(page: Page) {
  await expect(page.getByText(`${NAME}, заказ принят`)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Русский' })).toBeVisible({ timeout: 15_000 })
  // the splash is already there under the thank-you, which closes over it for 520 ms and swallows touches (fx/beans.ts):
  // a press before it is gone lands on it, not on the splash
  await expect(page.locator('.m9-beans')).toHaveCount(0)
}

/** The orders that were not in the fake before. */
const added = async (page: Page, before: Row[]) => (await orders(page)).filter((o) => !before.some((b) => b.id === o.id))

test('an order goes from the splash to the fake DB once', async ({ page }) => {
  await orderUpToShow(page)
  const before = await orders(page)
  await acceptAsBarista(page)
  await thanksThenSplash(page)
  await expect.poll(() => added(page, before)).toEqual([{ id: expect.any(String), name: NAME }])
  expect(await queued(page)).toEqual([])
  await page.clock.fastForward('05:01')   // the next sync tick sends nothing again
  expect(await added(page, before)).toHaveLength(1)
})

/** The staff screen from the splash: hold the logo, PIN 4321 (fakeDb DEV_PIN). It opens on «Последние заказы». */
async function openStaff(page: Page) {
  const logo = page.locator('.hold-target').first()
  await logo.waitFor()
  const box = (await logo.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(1_700)
  await page.mouse.up()
  for (const d of '4321') await tap(page.getByRole('button', { name: d, exact: true }))
  await tap(page.getByRole('button', { name: 'Войти', exact: true }))
}

test('staff cancel an accepted order once the server has it, and put it back', async ({ page, context }) => {
  test.slow()   // the whole order, the thank-you's wait for the splash, the PIN and two round trips: past 30 s on a slow machine
  await orderUpToShow(page)
  const before = await orders(page)
  await context.setOffline(true)
  await acceptAsBarista(page)
  await thanksThenSplash(page)
  await openStaff(page)
  await tap(page.locator('.ord-row').filter({ hasText: NAME }))
  const chip = page.locator('.ord-when .ord-chip')
  await expect(chip).toHaveText('принят')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  // still in the outbox: nothing on the server to cancel
  await tap(button('Отменить заказ'))
  await tap(button('Гость передумал / не оплатил'))
  await expect(page.getByRole('alert')).toHaveText('Заказ ещё не ушёл на сервер — отменить можно, когда у киоска будет сеть')
  await expect(chip).toHaveText('принят')
  await context.setOffline(false)
  await expect.poll(() => added(page, before)).toHaveLength(1)
  const [{ id }] = await added(page, before)
  await tap(button('Гость передумал / не оплатил'))
  await expect(chip).toHaveText('отменён')
  await expect(page.getByText('Заказ отменён — в отчёт и итоги дня не входит.')).toBeVisible()
  const status = () => page.evaluate(async (oid) => ((await (window as unknown as DevWindow).akDevDb().from('orders').select('*')).data ?? [])
    .find((o) => o.id === oid)?.status, id)
  expect(await status()).toBe('cancelled')
  await tap(button('Вернуть заказ'))
  await expect(chip).toHaveText('принят')
  expect(await status()).toBe('unpaid')
  await expect(button('Отменить заказ')).toBeVisible()
})

test('the owner cancels an order in «Заказы»: the report counts it as cancelled, and back', async ({ page }) => {
  await page.clock.install({ time: NOON })
  await page.goto('/#/dev-admin')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const tile = (label: string) => page.locator('.a-tiles .a-tile').filter({ hasText: label })
  const row = page.locator('.cr-row').filter({ hasText: '№ 1 ' })
  await button('Отчёт').click()
  const count = async (label: string) => +(await tile(label).locator('.a-tile-val').innerText())
  const taken = await count('Заказов'), cancelled = await count('Отменено')
  await button('Заказы').click()
  await row.click()
  await button('Отменить заказ').click()
  await button('Гость передумал / не оплатил').click()
  await button('Закрыть').click()
  await expect(row).toContainText('гость передумал')
  await button('Отчёт').click()
  await expect.poll(() => count('Заказов')).toBe(taken - 1)
  expect(await count('Отменено')).toBe(cancelled + 1)
  await button('Заказы').click()
  await row.click()
  await button('Вернуть заказ').click()
  await button('Закрыть').click()
  await button('Отчёт').click()
  await expect.poll(() => count('Заказов')).toBe(taken)
  expect(await count('Отменено')).toBe(cancelled)
})

test('a plain tap on «Бариста: удерживайте» accepts nothing; a hold after it accepts once', async ({ page }) => {
  await orderUpToShow(page)
  const before = await orders(page)
  const button = page.getByRole('button', { name: BARISTA, exact: true })
  await button.click()
  await button.click({ delay: HOLD_ACCEPT_MS / 2 })   // a long tap is not a hold either
  await page.waitForTimeout(HOLD_ACCEPT_MS + 300)
  await expect(page.getByText(`${NAME}, заказ принят`)).toHaveCount(0)
  await expect(button).toBeVisible()
  expect(await queued(page)).toEqual([])
  expect(await added(page, before)).toEqual([])
  await acceptAsBarista(page)
  await thanksThenSplash(page)
  await expect.poll(() => added(page, before)).toEqual([{ id: expect.any(String), name: NAME }])
})

test('a plain tap on «Удерживайте, чтобы заказать» sends nothing and asks for a hold; a hold then shoots', async ({ page }) => {
  await orderUpToDetails(page)
  await tap(page.getByRole('button', { name: /^Удерживайте, чтобы заказать · / }))
  await expect(page.getByRole('button', { name: /^Держите до выстрела · / })).toBeVisible()
  await page.waitForTimeout(HOLD_DRAW_MS + 300)   // no shot comes later either
  await expect(page.getByRole('heading', { name: `Спасибо, ${NAME}!` })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Удерживайте, чтобы заказать · / })).toBeVisible({ timeout: 3000 })   // the words come back
  await holdToOrder(page)
  await expect(page.getByRole('heading', { name: `Спасибо, ${NAME}!` })).toBeVisible()
})

// The number is the kiosk's own (orders.ts nextKioskNo: localStorage, per business day), not the server's: the fake's
// seeded orders do not count, and each test starts with fresh storage, so the first order of the day here is № 1.
test('the Show\'s number reads «№ 1» for the first order of the day, flips in and its flap cards go', async ({ page }) => {
  await orderUpToShow(page)
  const no = page.locator('.rc-no')
  // the cards are up while the card prints (blank) and flips: the number is a split-flap board, not plain text yet
  await expect(no.locator('.flip-card.is-on .flip-h').first()).toBeAttached()
  await expect(no.locator('.flip-card').first()).toHaveAttribute('aria-hidden', 'true')
  await expect(page.getByText('№ 1', { exact: true })).toBeVisible()   // matches once the flip ends (the cards' glyphs are in textContent, aria-hidden to readers)
  await expect(no.locator('.flip-card.is-on')).toHaveCount(0, { timeout: 5000 })   // printed, flipped, settled
  await expect(no).toHaveText('№\u00a01')
  await expect(page.getByText('№ 1', { exact: true })).toBeVisible()
})

/** How much of a hold button's travelling border is drawn (fx/holdBorder.ts): 0 at rest, 1 once the action fired. */
/** No finite animation is running (the comet's endless lap and the Show's countdown aside): nothing moves under the pointer. */
const settled = (page: Page) => expect.poll(() => page.evaluate(() => document.getAnimations().filter((a) =>
  a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity &&
  (a as CSSAnimation).animationName !== 'countdown').length), { timeout: 10_000 }).toBe(0)

const ring = (page: Page, scope: string) =>
  page.locator(`${scope} .hb-p`).evaluate((p) => +(1 - parseFloat(getComputedStyle(p).strokeDashoffset)).toFixed(3))

test('the bow button\'s border follows the draw and retracts after an early lift', async ({ page }) => {
  await orderUpToDetails(page)
  expect(await ring(page, '.details')).toBe(0)
  const confirm = page.getByRole('button', { name: /^Удерживайте, чтобы заказать · / })
  await page.waitForTimeout(400)
  await confirm.hover()
  await page.mouse.down()
  await page.waitForTimeout(250)
  const early = await ring(page, '.details')
  await page.waitForTimeout(250)
  const later = await ring(page, '.details')
  expect(early).toBeGreaterThan(0)
  expect(later).toBeGreaterThan(early)
  expect(later).toBeLessThan(1)
  await page.mouse.up()   // ~500 ms: before full draw, nothing is sent
  await expect.poll(() => ring(page, '.details')).toBe(0)
  await expect(page.getByRole('heading', { name: `Спасибо, ${NAME}!` })).toHaveCount(0)
})

/** Notes (by the page's clock) when the bow button's border first closes; read it with doneAt(). */
const watchDone = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { hbDone: number | null }, svg = document.querySelector('.details .hb')!
  w.hbDone = null
  new MutationObserver(() => { if (w.hbDone === null && svg.hasAttribute('data-done')) w.hbDone = performance.now() })
    .observe(svg, { attributes: true, attributeFilter: ['data-done'] })
})
const doneAt = (page: Page) => page.evaluate(() => (window as unknown as { hbDone: number | null }).hbDone)
const now = (page: Page) => page.evaluate(() => performance.now())

test('the bow button\'s border is never complete before the shot and closes with it', async ({ page }) => {
  await orderUpToDetails(page)
  await watchDone(page)
  const confirm = page.getByRole('button', { name: /^Удерживайте, чтобы заказать · / })
  await page.waitForTimeout(400)
  await confirm.hover()
  const t0 = await now(page)
  await page.mouse.down()
  await page.waitForTimeout(HOLD_DRAW_MS - 100)
  expect(await ring(page, '.details')).toBeLessThan(1)
  expect(await doneAt(page)).toBeNull()
  await page.waitForTimeout(400)
  await page.mouse.up()
  await expect(page.getByRole('heading', { name: `Спасибо, ${NAME}!` })).toBeVisible()
  expect(await doneAt(page)).toBeGreaterThanOrEqual(t0 + HOLD_DRAW_MS)   // closed by the shot, not before it
})

test('a keyboard shot of the bow closes its border too', async ({ page }) => {
  await orderUpToDetails(page)
  await watchDone(page)
  await page.waitForTimeout(400)
  await page.getByRole('button', { name: /^Удерживайте, чтобы заказать · / }).focus()
  await page.keyboard.press('Enter')   // a click with detail 0: the bow draws and shoots by itself
  await expect.poll(() => doneAt(page)).not.toBeNull()
  await expect(page.getByRole('heading', { name: `Спасибо, ${NAME}!` })).toBeVisible()
})

test('a slingshot drag from the bow button hides the idle comet; let down, the comet comes back and nothing closes', async ({ page }) => {
  await orderUpToDetails(page)
  await watchDone(page)
  const comet = () => page.locator('.details .hb-c').evaluate((c) => getComputedStyle(c).display)
  expect(await comet()).not.toBe('none')
  const box = (await page.getByRole('button', { name: /^Удерживайте, чтобы заказать · / }).boundingBox())!
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  await page.waitForTimeout(400)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y - 60, { steps: 6 })   // > 14 px: the finger takes the string
  expect(await comet()).toBe('none')
  await expect.poll(() => ring(page, '.details')).toBe(0)   // the button's own draw is over: it retracts
  expect(await comet()).toBe('none')   // still out of the way while the finger holds the string
  await page.mouse.move(x, y, { steps: 6 })   // back under 40 px: let go, nothing is sent
  await page.mouse.up()
  await expect.poll(comet).not.toBe('none')
  expect(await doneAt(page)).toBeNull()
  await expect(page.getByRole('heading', { name: `Спасибо, ${NAME}!` })).toHaveCount(0)
})

test('the barista button\'s border rises with the hold, retracts after an early lift and closes with the accept', async ({ page }) => {
  await orderUpToShow(page)
  const button = page.getByRole('button', { name: BARISTA, exact: true })
  const accepted = page.getByText(`${NAME}, заказ принят`)
  await settled(page)   // the printed card slides the button down; the bow's shot flies over it
  await button.hover()
  expect(await ring(page, '.receipt')).toBe(0)
  // shortcut: no exact «x % at t ms» checks. The ring is a CSS transition (real time) while the hold's timer runs on
  // the test's page clock, and a busy CI runner stretches fixed waits; rises / retracts / closes is what is checked.
  await page.mouse.down()
  await page.waitForTimeout(300)
  const early = await ring(page, '.receipt')
  expect(early).toBeGreaterThan(0)
  expect(early).toBeLessThan(1)
  await page.mouse.up()   // well short of a second: a nudge, no accept
  await expect.poll(() => ring(page, '.receipt')).toBe(0)
  await expect(accepted).toHaveCount(0)
  await settled(page)   // the nudge
  await page.mouse.down()
  await expect.poll(() => ring(page, '.receipt')).toBeGreaterThan(early)
  await expect(accepted).toBeVisible()   // the hold's own timer, the finger still down
  await page.mouse.up()
  expect(await ring(page, '.receipt')).toBe(1)   // full with the accept
  await thanksThenSplash(page)
})

/** A press lifted at `liftAt` ms while the page is stalled for 1.5 s from `stallAt` ms: the lift is handled only after it. */
async function stalledPress(page: Page, stallAt: number, liftAt: number) {
  const confirm = page.getByRole('button', { name: /^Удерживайте, чтобы заказать · / })
  await page.waitForTimeout(400)
  await confirm.hover()
  await page.mouse.down()
  await page.waitForTimeout(stallAt)
  const busy = page.evaluate(() => { const end = performance.now() + 1500; while (performance.now() < end); })
  await page.waitForTimeout(liftAt - stallAt)
  await page.mouse.up()
  await busy
  await expect(page.getByRole('button', { name: /^Держите до выстрела · / })).toBeVisible()
  await page.waitForTimeout(HOLD_DRAW_MS)
  await expect(page.getByRole('heading', { name: `Спасибо, ${NAME}!` })).toHaveCount(0)
  await expect(confirm).toBeVisible()
}

// the real clock in both: a faked one replays the stalled frames before the lift
// shortcut: skipped. Chromium stamps a lift queued behind a busy page with the time it is handled (mouse and CDP touch alike,
// probed 2026-12-09), so a 300 ms press reads as 1.7 s here; WebKit on the iPad stamps the touch itself. Re-enable if
// Chromium starts keeping the input's own time, or check the stall by hand on the iPad.
test.skip('a short press is timed by its lift, not by when a busy page gets to it', async ({ page }) => {
  await orderUpToDetails(page, false)
  await stalledPress(page, 200, 300)
})

// shortcut: skipped. Chromium stamps a lift queued behind a busy page with the time it is handled (mouse and CDP touch alike,
// probed 2026-12-09), so a 300 ms press reads as 1.7 s here; WebKit on the iPad stamps the touch itself. Re-enable if
// Chromium starts keeping the input's own time, or check the stall by hand on the iPad.
test.skip('a stall late in a hold does not shoot ahead of a lift queued behind it', async ({ page }) => {
  await orderUpToDetails(page, false)
  await stalledPress(page, 780, 900)   // the stalled frame alone would take the draw past full
})

// the real clock: a faked one would run the hold's timer during the stall, ahead of the lift
// shortcut: skipped. Chromium stamps a lift queued behind a busy page with the time it is handled (mouse and CDP touch alike,
// probed 2026-12-09), so a 300 ms press reads as 1.7 s here; WebKit on the iPad stamps the touch itself. Re-enable if
// Chromium starts keeping the input's own time, or check the stall by hand on the iPad.
test.skip('a short press on «Бариста: удерживайте» is timed by its lift, not by when a busy page gets to it', async ({ page }) => {
  await orderUpToDetails(page, false)
  await holdToOrder(page)
  const button = page.getByRole('button', { name: BARISTA, exact: true })
  await button.hover()   // waits until the printed card has stopped
  await page.mouse.down()
  await page.waitForTimeout(200)
  const busy = page.evaluate(() => { const end = performance.now() + 1500; while (performance.now() < end); })
  await page.waitForTimeout(100)
  await page.mouse.up()   // at ~300 ms, queued behind the stall that runs past HOLD_ACCEPT_MS
  await busy
  await page.waitForTimeout(HOLD_ACCEPT_MS)
  await expect(page.getByText(`${NAME}, заказ принят`)).toHaveCount(0)
  await expect(button).toBeVisible()
  expect(await queued(page)).toEqual([])
})

test('offline, the order waits in the outbox and is sent once when the kiosk is back online', async ({ page, context }) => {
  await orderUpToShow(page)
  const before = await orders(page)
  await context.setOffline(true)
  await acceptAsBarista(page)
  await thanksThenSplash(page)
  const [job] = await queued(page)
  expect(await queued(page)).toEqual([{ id: expect.any(String), name: NAME }])
  await page.clock.fastForward('05:01')   // a sync tick while offline keeps it queued
  expect(await queued(page)).toEqual([job])
  expect(await added(page, before)).toEqual([])
  await context.setOffline(false)   // 'online': sync.ts flushes at once
  await expect.poll(() => added(page, before)).toEqual([job])
  expect(await queued(page)).toEqual([])
  await page.clock.fastForward('05:01')
  expect(await added(page, before)).toEqual([job])
})
