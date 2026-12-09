// One guest order through the kiosk, end to end, on the dev server's #/dev-kiosk (the in-memory fake DB): splash →
// size chip → cart → «Оформить» → details → «Показать бариста» → «Бариста: принято» → thank-you → splash, then the
// fake holds the order once. The offline variant keeps it in the outbox until the browser is back online.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { ARM_MS } from '../src/orderFlow'

const OUTBOX = 'ak.outbox.v1'
const NAME = 'Ана'

type Row = { id: string; name: string | null }
type DevWindow = { akDevDb: () => { from: (t: string) => { select: (c: string) => PromiseLike<{ data: Row[] | null }> } } }

/** The fake DB's orders (src/dev/DevKiosk.tsx puts the fake on window on the dev route). */
const orders = (page: Page) =>
  page.evaluate(async () => ((await (window as unknown as DevWindow).akDevDb().from('orders').select('*')).data ?? [])
    .map((o) => ({ id: o.id, name: o.name })))

/** The place_order jobs still in the kiosk's outbox. */
const queued = (page: Page) =>
  page.evaluate((key) => (JSON.parse(localStorage.getItem(key) ?? '[]') as { fn: string; args: { p_id: string; p_name: string | null } }[])
    .filter((j) => j.fn === 'place_order').map((j) => ({ id: j.args.p_id, name: j.args.p_name })), OUTBOX)

/**
 * The barista's accept: the one place that knows the gesture. «Бариста: принято» answers only ARM_MS after the Show
 * opened, so the page clock jumps past that instead of a 15 s wait; then one tap.
 */
async function acceptAsBarista(page: Page) {
  await page.clock.fastForward(ARM_MS + 1_000)
  const button = page.getByRole('button', { name: 'Бариста: принято' })
  await expect(button).toHaveAttribute('aria-disabled', 'false')
  await button.click()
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

/** From a fresh page to the Show: Russian, one Американо 350 мл, «Здесь», the name typed on the kiosk keyboard. */
async function orderUpToShow(page: Page) {
  await page.clock.install()   // time flows as usual; acceptAsBarista jumps it
  await page.goto('/#/dev-kiosk')
  const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true })
  await tap(button('Русский'))
  await tap(button('Добавить Американо 350 мл, 1 190 ₸'))
  await tap(button(/Оформить/))
  await tap(button('Далее'))
  await tap(button('Здесь'))
  for (const key of NAME.toUpperCase()) await tap(button(key))   // the keycaps carry capitals; the case is CSS
  await tap(button(/^Показать бариста · 1 190 ₸/))
  await expect(page.getByRole('heading', { name: `Спасибо, ${NAME}!` })).toBeVisible()
  await expect(button('Бариста: принято')).toBeVisible()
}

/** After the thank-you the kiosk is back on the splash. */
async function thanksThenSplash(page: Page) {
  await expect(page.getByText(`${NAME}, заказ принят`)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Русский' })).toBeVisible({ timeout: 15_000 })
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
