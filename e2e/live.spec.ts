// The kiosk as guests get it (route /): the real session, menu read, cache and outbox, against a stand-in for Supabase
// (backend.ts). What the guest sees on the way is next.spec.ts, on made-up data; here is that nothing made up is left.
import { expect, test, type Page } from '@playwright/test'
import { SEED } from '../src/data'
import { DEV_PIN } from '../src/dev/fakeDb'
import { shotOf } from '../src/next/shots'
import { backend, type Backend } from './backend'

const btn = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
const tile = (page: Page, id: string) => page.locator(`.nx-tile[data-id="${id}"]`)
const rpc = async (api: Backend, fn: string, args: Record<string, unknown>) => { const { error } = await api.db.rpc(fn, args); if (error) throw new Error(error.message) }

/** From the splash to the ticket: one cup of a drink, to go. */
async function toTicket(page: Page, id: string) {
  await btn(page, 'Заказать').click()
  await tile(page, id).locator('.nx-pick').click()
  await page.locator('.nx-add').click()
  await page.locator('.nx-tray').click()
  await btn(page, 'С собой').click()
  await btn(page, /^Заказать/).click()
  await expect(btn(page, 'Бариста: удерживайте')).toBeVisible()
}
/** The barista takes the order, and the kiosk is ready for the next guest. */
async function take(page: Page) {
  await btn(page, 'Бариста: удерживайте').hover()
  await page.mouse.down()
  await expect(page.getByText('Заказ принят')).toBeVisible({ timeout: 20_000 })
  await page.mouse.up()
  await btn(page, 'Понятно').click()
  await expect(page.locator('.nx.is-splash')).toBeVisible()
}

/** The logo held on the splash, then the PIN of the database. */
async function openCrew(page: Page) {
  const logo = page.locator('.nx-logo img')
  await logo.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)).then(() => null)) // on its way back to the splash
  await logo.hover()
  await page.mouse.down()
  await expect(page.locator('.nx-crew .pin')).toBeVisible()
  await page.mouse.up()
  for (const d of DEV_PIN) await page.getByRole('button', { name: d, exact: true }).click()
  await page.getByRole('button', { name: 'Войти', exact: true }).click()
  await expect(page.locator('.nx-crew .ord')).toBeVisible()
}

test('the menu, its prices and what is out come from the database', async ({ page, context }) => {
  const api = await backend(context), menu = api.db.rows()
  const size = (id: string) => menu.products.find((p) => p.id === id)!.product_sizes[0]
  await rpc(api, 'set_price', { p_kind: 'size', p_id: String(size('cappuccino').id), p_price: 1777 })
  await rpc(api, 'set_available', { p_kind: 'product', p_id: 'latte', p_available: false })
  await rpc(api, 'set_archived', { p_kind: 'product', p_id: 'flatwhite', p_archived: true })
  await page.goto('/')
  await btn(page, 'Заказать').click()
  await expect(tile(page, 'cappuccino')).toContainText(/1.777/)
  await expect(tile(page, 'latte')).toContainText('Сегодня нет')
  await expect(tile(page, 'espresso')).toBeVisible()
  await expect(tile(page, 'flatwhite')).toHaveCount(0)
})

test('what the preview shows by its address, a guest’s kiosk does not', async ({ page, context }) => {
  await backend(context)
  await page.goto('/?look=tamgaly&looks&roliki')
  await expect(btn(page, 'Заказать')).toBeVisible()
  await expect(page.locator('.nx.look-steklo')).toBeVisible()
  await expect(page.locator('.nx-looks')).toHaveCount(0)
})

test('a kiosk that has never read the menu takes no order, and says where to', async ({ page, context }) => {
  const api = await backend(context), shut = btn(page, /Сейчас заказ только на кассе/)
  api.down = true
  await page.goto('/')
  await expect(shut).toBeVisible()
  await expect(btn(page, 'Заказать')).toHaveCount(0)
  await page.mouse.click(410, 300) // the drink on the stage opens the menu on any other day
  await expect(page.locator('.nx.is-splash')).toBeVisible()
  // supabase-js asks thrice more by itself, the last time after four seconds: let it give up, or the menu comes without a tap
  await expect.poll(async () => {
    const before = api.lost
    await page.clock.fastForward('00:05')
    await page.waitForTimeout(400)
    return api.lost - before
  }, { timeout: 20_000, intervals: [0] }).toBe(0)
  await shut.click() // a tap asks the server again
  api.down = false
  await expect(btn(page, 'Заказать')).toBeVisible()
})

test('the barista takes an order: the database gets it once, for the sum on the ticket', async ({ page, context }) => {
  const api = await backend(context), latte = api.db.rows().products.find((p) => p.id === 'latte')!.product_sizes[0]
  await page.goto('/')
  await toTicket(page, 'latte')
  await expect(page.locator('.nx-pay')).toContainText(latte.price.toLocaleString('ru').replace(/\s/, '\u00a0'))
  expect(api.orders()).toEqual([]) // shown to the barista is not ordered yet
  await take(page)
  await expect.poll(() => api.orders().length).toBe(1)
  expect(api.orders()[0]).toMatchObject({ p_here: false, p_expected_total: latte.price, p_kiosk_no: 1, p_lines: [{ product_id: 'latte', size_id: latte.id, modifier_ids: [], qty: 1 }] })
  await page.clock.fastForward('05:01') // the next look at the server sends nothing again
  await expect.poll(() => api.calls.filter((c) => c.fn === 'heartbeat').length).toBeGreaterThan(1)
  expect(api.orders().length).toBe(1)
})

test('no internet: the kiosk starts with the menu it knows and takes orders, which go out once it is back', async ({ page, context }) => {
  const api = await backend(context)
  await page.goto('/')
  await expect(btn(page, 'Заказать')).toBeVisible()
  api.down = true
  await page.reload()
  await toTicket(page, 'latte')
  await take(page)
  await toTicket(page, 'espresso')
  await expect(page.locator('.nx-ticket')).toContainText('Не отправлено в отчёт: 1') // the barista hears of the queue
  await take(page)
  expect(api.orders()).toEqual([])
  api.down = false
  await page.clock.fastForward('05:01')
  await expect.poll(() => api.orders().map((o) => o.p_kiosk_no)).toEqual([1, 2])
})

test('for a start without internet: once all pictures are here, the worker is told to keep them', async ({ page, context }) => {
  await backend(context)
  await page.addInitScript(() => {
    const told: string[] = []
    Object.assign(window, { told })
    // the dev server has no worker (public/sw.js, sw.test.ts); what the kiosk hands to one is enough here
    Object.defineProperty(navigator, 'serviceWorker', { value: { ready: Promise.resolve({ active: { postMessage: (m: { warm: string[] }) => told.push(...m.warm) } }) } })
    // nor does the page's stand-in for the clock (backend.ts) list what has loaded
    const loaded: PerformanceEntry[] = []
    new PerformanceObserver((l) => loaded.push(...l.getEntries())).observe({ type: 'resource', buffered: true })
    performance.getEntriesByType = () => loaded
  })
  await page.goto('/')
  const told = () => page.evaluate(() => (window as unknown as { told: string[] }).told.map((u) => new URL(u).pathname))
  const pictures = SEED.products.flatMap((p) => ['', '-s'].map((s) => `/src/next/photos/cut/${shotOf(p.id)}${s}.webp`))
  await expect.poll(told, { timeout: 20_000 }).toEqual(expect.arrayContaining(pictures))
})

test('a picture that has not come is asked for again until it does: the kiosk stays on for weeks', async ({ page, context }) => {
  await backend(context)
  const files = /\/photos\/cut\/latte(-s)?\.webp$/
  await context.route(files, (r) => r.abort())
  await page.goto('/')
  await btn(page, 'Заказать').click()
  const picture = tile(page, 'latte').locator('.nx-cut')
  await expect(picture).toHaveClass(/nx-round/) // its old photo stands in
  await context.unroute(files)
  await page.clock.fastForward('00:31')
  await expect(picture).toHaveAttribute('src', /cut\/latte-s/)
})

test('the server ends the kiosk’s sign-in: guests order on, staff are asked to sign in, and what has queued goes out', async ({ page, context }) => {
  const api = await backend(context), notice = page.locator('.nx-out')
  await page.goto('/')
  await expect(btn(page, 'Заказать')).toBeVisible()
  await expect(notice).toHaveCount(0)
  api.refuse = true
  await page.clock.fastForward('01:00:00') // a sign-in is renewed every hour
  await expect(notice).toContainText('Киоск вышел из аккаунта')
  await toTicket(page, 'latte')
  await expect(notice).toHaveCount(0) // for the staff, not over a guest's order
  await take(page)
  await page.clock.fastForward('05:01')
  expect(api.orders()).toEqual([])

  api.refuse = false
  await notice.getByRole('link').click()
  await expect(page.getByRole('link', { name: 'Назад к киоску' })).toBeVisible()
  await page.getByLabel('Почта').fill('kiosk@example.com')
  await page.getByLabel('Пароль').fill('e2e')
  await page.getByRole('button', { name: 'Войти' }).click()
  await expect(btn(page, 'Заказать')).toBeVisible()
  await expect(notice).toHaveCount(0)
  await expect.poll(() => api.orders().length).toBe(1)
})

test('signed in again in another tab: the kiosk sends what has queued at once', async ({ page, context }) => {
  const api = await backend(context)
  await page.goto('/')
  await expect(btn(page, 'Заказать')).toBeVisible()
  api.refuse = true
  await page.clock.fastForward('01:00:00')
  await expect(page.locator('.nx-out')).toBeVisible()
  await toTicket(page, 'latte')
  await take(page)
  api.refuse = false
  const tab = await context.newPage()
  await tab.route(/\/rest\//, (r) => r.abort()) // that tab sends nothing itself
  await tab.goto('/#/login')
  await tab.getByLabel('Почта').fill('kiosk@example.com')
  await tab.getByLabel('Пароль').fill('e2e')
  await tab.getByRole('button', { name: 'Войти' }).click()
  await expect.poll(() => api.orders().length).toBe(1)
})

test('ten minutes after the closing the splash stands still, until somebody touches it', async ({ page, context }) => {
  const api = await backend(context)
  await rpc(api, 'set_override', { p_override: { kind: 'closed', until: null } })
  await page.goto('/')
  await expect(page.locator('.nx-shut')).toContainText('Мы закрыты')
  const drink = () => page.locator('.nx-cup.now img').getAttribute('src')
  const changes = async () => {
    const was = await drink()
    await page.clock.fastForward(6_000) // longer than a drink's turn
    await page.waitForTimeout(300)
    return (await drink()) !== was
  }
  expect(await changes()).toBe(true)
  await page.clock.fastForward('10:00')
  await page.waitForTimeout(300)
  expect(await changes()).toBe(false)
  await page.mouse.click(410, 640)
  expect(await changes()).toBe(true)
})

test('the barista’s PIN, orders and switches are the shop’s own', async ({ page, context }) => {
  const api = await backend(context)
  await page.goto('/')
  await toTicket(page, 'latte')
  api.down = true
  await take(page)
  await openCrew(page)
  await expect(page.locator('.nx-crew')).toContainText('Не отправлено в отчёт: 1')
  api.down = false
  await page.evaluate(() => dispatchEvent(new Event('online')))
  await expect.poll(() => api.orders().length).toBe(1)
  await expect(page.locator('.nx-crew')).not.toContainText('Не отправлено')
  await page.getByRole('button', { name: 'Позиции', exact: true }).click()
  await page.locator('.cr-good', { hasText: 'Латте' }).first().click()
  await expect.poll(() => api.db.rows().products.find((p) => p.id === 'latte')!.available).toBe(false)
  await page.getByRole('button', { name: 'Выйти', exact: true }).click()
  await btn(page, 'Заказать').click()
  await expect(tile(page, 'latte')).toContainText('Сегодня нет')
})

test('the app has not started: the page tries again by itself, and says so all the while', async ({ page, context }) => {
  await backend(context)
  const script = '**/src/main.tsx*'
  await context.route(script, (r) => r.abort())
  await page.goto('/')
  const late = page.getByText('Сейчас заказ только на кассе')
  await expect(late).toBeHidden()
  await page.clock.fastForward('00:31')
  await expect(late).toBeVisible({ timeout: 3_000 }) // at once: it is not the first time
  await context.unroute(script)                      // the Wi-Fi is back, or a build that works is out
  await page.clock.fastForward('00:31')
  await expect(btn(page, 'Заказать')).toBeVisible()
  await expect(late).toHaveCount(0)
})

test('a kiosk that has started is not loaded again', async ({ page, context }) => {
  await backend(context)
  await page.goto('/')
  await expect(btn(page, 'Заказать')).toBeVisible()
  let loads = 0
  page.on('load', () => loads++)
  for (let i = 0; i < 4; i++) { await page.clock.fastForward('00:31'); await page.waitForTimeout(200) }
  expect(loads).toBe(0)
})

test('the app has not started: the page says where to order instead of staying empty', async ({ page }) => {
  await page.route('**/src/main.tsx*', (r) => r.abort())
  await page.goto('/')
  const late = page.getByText('Сейчас заказ только на кассе')
  await expect(late).toBeHidden() // a slow start is not a failure yet
  await page.evaluate(() => document.getAnimations().forEach((a) => a.finish()))
  await expect(late).toBeVisible()
  await expect(page.locator('body')).toContainText('Киоск не загрузился')
})

test('less motion asked for in the iPad’s settings: a slow start still says nothing for ten seconds', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('**/src/main.tsx*', (r) => r.abort())
  await page.goto('/')
  await page.addStyleTag({ url: '/src/index.css?direct' }) // in a build the styles come with the page, not with the script
  const late = page.getByText('Сейчас заказ только на кассе')
  await expect(late).toBeHidden()
  await page.evaluate(() => document.querySelector('#late')!.getAnimations().forEach((a) => (a.currentTime = 10_100)))
  await expect(late).toBeVisible()
})
