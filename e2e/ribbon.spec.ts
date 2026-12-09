// «Хиты и сезонное» on the menu (#/dev-kiosk, the in-memory fake DB, touch as on the iPad): the ribbon shows the seed's
// hits then its seasonal drink on the first category only, a tap opens the drink like its grid card, a sideways swipe
// only scrolls the ribbon, and at 820×1180 the tabs and the first grid row stay on screen under it.
import { expect, test, type Locator, type Page } from '@playwright/test'

const NOON = new Date('2026-12-08T12:00:00+05:00')   // a Tuesday the sample hours keep open, whatever the real time

test.use({ hasTouch: true })

/** A deliberate touch tap: the kiosk ignores one within 350 ms of a screen change (gesture.ts tooFresh). */
async function tap(target: Locator) {
  await target.waitFor()
  await target.page().waitForTimeout(400)
  await target.tap()
}

async function menu(page: Page) {
  await page.clock.install({ time: NOON })
  await page.goto('/#/dev-kiosk')
  await tap(page.getByRole('button', { name: 'Русский', exact: true }))
}

const ribbon = (page: Page) => page.getByRole('region', { name: 'Хиты и сезонное' })
const card = (page: Page, name: string) => ribbon(page).getByRole('button', { name: new RegExp(`^${name}, `) })

test('the ribbon shows the hits, then the seasonal drink, on the first category only', async ({ page }) => {
  await menu(page)
  // the sample discount: Раф −15 % always, priced as its grid card's first chip
  await expect(ribbon(page).getByRole('button')).toHaveText([/Раф/, /Красная стрела/, /Айс латте/, /Глинтвейн/])
  await expect(card(page, 'Раф')).toHaveAccessibleName('Раф, Хит, 1 180 ₸')
  await expect(card(page, 'Глинтвейн')).toHaveAccessibleName('Глинтвейн, Сезон, 1 290 ₸')
  await tap(page.getByRole('button', { name: 'Лимонады', exact: true }))
  await expect(page.getByRole('heading', { name: 'Лимонады' })).toBeAttached()
  await expect(ribbon(page)).toHaveCount(0)
  await tap(page.getByRole('button', { name: 'Кофе', exact: true }))
  await expect(ribbon(page)).toBeVisible()
})

test('a tap on a ribbon card opens the drink; one without options goes straight into the cart', async ({ page }) => {
  await menu(page)
  await tap(card(page, 'Раф'))
  await expect(page.getByRole('dialog', { name: 'Раф' })).toBeVisible()
  await tap(page.getByRole('dialog', { name: 'Раф' }).getByRole('button', { name: 'Меню' }))
  await expect(page.getByRole('dialog')).toHaveCount(0)
  // Красная стрела has no options: one cup of its first size, as a tap on its grid card's photo
  await tap(card(page, 'Красная стрела'))
  await expect(page.getByRole('button', { name: /^\+ Красная стрела 450 мл · Отменить/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Оформить/ })).toContainText('1 390 ₸')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('a sideways swipe scrolls the ribbon and opens nothing', async ({ page }) => {
  await menu(page)
  const row = ribbon(page).getByRole('list')
  await expect(card(page, 'Раф')).toBeVisible()
  await page.waitForTimeout(800)   // the entrance is over
  const box = (await card(page, 'Красная стрела').boundingBox())!
  const x = Math.round(box.x + box.width / 2), y = Math.round(box.y + box.height / 2)
  const cdp = await page.context().newCDPSession(page)
  // a real finger drag, starting on a card: the browser takes it as a scroll and cancels the pointer, so no click
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
  for (let i = 1; i <= 10; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - i * 30, y: y + i }] })
    await page.waitForTimeout(16)
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect.poll(() => row.evaluate((el) => el.scrollLeft)).toBeGreaterThan(100)
  await page.waitForTimeout(600)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Оформить/ })).toHaveCount(0)
  // the page itself did not move, and the lifted photo went back down with the cancelled press
  expect(await page.locator('main').evaluate((el) => el.scrollTop)).toBe(0)
  await expect.poll(() => page.locator('.rib-face').nth(1).evaluate((el) => el.style.transform)).toBe('')
})

test('at 820×1180 the tabs and the whole first grid row stay on screen under the ribbon', async ({ page }) => {
  await menu(page)
  await expect(ribbon(page)).toBeVisible()
  const nav = (await page.getByRole('navigation', { name: 'Меню' }).boundingBox())!
  const rib = (await ribbon(page).boundingBox())!
  const first = (await page.locator('main ul.grid > li').first().boundingBox())!
  expect(nav.y).toBeGreaterThanOrEqual(0)
  expect(rib.y).toBeGreaterThanOrEqual(nav.y + nav.height)
  expect(first.y).toBeGreaterThanOrEqual(rib.y + rib.height)
  expect(first.y + first.height).toBeLessThanOrEqual(1180)
})
