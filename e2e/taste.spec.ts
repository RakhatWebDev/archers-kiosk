// «Мишень вкуса», the category rail and the cart's «Добавить что-нибудь ещё?» on #/dev-kiosk (the in-memory fake).
import { expect, test, type Locator, type Page } from '@playwright/test'

const NOON = new Date('2026-12-08T12:00:00+05:00')
test.use({ hasTouch: true })

async function tap(target: Locator) {
  await target.waitFor()
  await target.page().waitForTimeout(400)   // the kiosk ignores a tap within 350 ms of a screen change
  await target.tap()
}
async function menu(page: Page) {
  await page.clock.install({ time: NOON })
  await page.goto('/#/dev-kiosk')
  await tap(page.getByRole('button', { name: 'Русский', exact: true }))
}
const entry = (page: Page) => page.getByRole('region', { name: 'Хиты и сезонное' }).getByRole('button', { name: /Мишень вкуса/ })
async function open(page: Page) {
  await menu(page)
  await tap(entry(page))
  await expect(page.getByRole('heading', { name: 'Мишень вкуса' })).toBeVisible()
  await page.waitForTimeout(1500)   // opened, the first arrow has landed
}
const result = (page: Page) => page.locator('.taste-card h3')

test('a finger dragged over the target changes the drink; the release settles on one and it opens and comes back', async ({ page }) => {
  await open(page)
  await expect(result(page)).toHaveText('Раф')
  const f = (await page.locator('.taste-field').boundingBox())!
  const at = (x: number, y: number) => ({ x: Math.round(f.x + f.width * (0.5 + x / 2)), y: Math.round(f.y + f.height * (0.5 + y / 2)) })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at(0, 0)] })
  for (let i = 1; i <= 8; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at(-0.1 * i, -0.02 * i)] })
    await page.waitForTimeout(16)
  }
  await expect(result(page)).toHaveText('Эспрессо')
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect(page.locator('.taste-disc[aria-pressed="true"]')).toHaveAccessibleName('Эспрессо, 650 ₸')
  await expect.poll(() => page.locator('.taste-arrow').evaluate((el) => el.style.opacity)).toBe('1')
  // a neighbour, its drink screen, and back to the target
  await tap(page.locator('.taste-near button').first())
  const name = (await result(page).textContent())!
  expect(name).not.toBe('Эспрессо')
  await tap(page.getByRole('button', { name: /^(Выбрать|Добавить)$/ }))
  const sheet = page.getByRole('dialog', { name })
  await expect(sheet).toBeVisible()
  await tap(sheet.getByRole('button', { name: 'Меню' }))
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(result(page)).toHaveText(name)
  await tap(page.getByRole('button', { name: 'Меню', exact: true }))
  await expect(page.locator('.taste')).toHaveCount(0)
  await expect(page.locator('.cart-bar')).toHaveCount(0)
})

test('a quick drink goes into the cart from the target; its button stays clear of the toast and the bar', async ({ page }) => {
  await open(page)
  // a keyboard's or VoiceOver's click on a photo
  await page.locator('.taste-disc').filter({ visible: true }).and(page.getByRole('button', { name: /^Красная стрела/ })).evaluate((el: HTMLElement) => el.click())
  await expect(result(page)).toHaveText('Красная стрела')
  const add = page.getByRole('button', { name: 'Добавить', exact: true })
  await tap(add)
  await expect(page.locator('.toast')).toBeVisible()
  await page.waitForTimeout(900)
  const a = (await add.boundingBox())!, t = (await page.locator('.toast').boundingBox())!, bar = (await page.locator('.cart-bar').boundingBox())!
  expect(t.y + t.height).toBeLessThanOrEqual(a.y)
  expect(a.y + a.height).toBeLessThanOrEqual(bar.y)
  await tap(add)
  await expect(page.locator('.cart-bar')).toContainText('2 780 ₸')
  // to the cart and back: the menu, not the target
  await tap(page.locator('.cart-bar'))
  await expect(page.getByRole('heading', { name: 'Ваш заказ' })).toBeVisible()
  await tap(page.getByRole('button', { name: 'Меню', exact: true }))
  await expect(page.getByRole('heading', { name: 'Кофе', exact: true })).toBeAttached()
  await expect(page.locator('.taste')).toHaveCount(0)
})

test('a stop-listed drink is not on the target', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ak.dev.v1', '{"off":["raf"]}'))
  await menu(page)
  await expect(page.getByRole('button', { name: 'Раф, Сегодня нет' }).first()).toBeAttached()
  await tap(entry(page))
  await expect(page.locator('.taste-disc').first()).toBeAttached()
  await expect(page.locator('.taste-disc img[src*="/raf."]')).toHaveCount(0)
  await expect(page.locator('.taste-disc img[src*="/latte."]')).toHaveCount(1)
})

test('the cart offers drinks it does not have; one tap adds one', async ({ page }) => {
  await menu(page)
  await tap(page.getByRole('button', { name: /^Добавить Американо 350 мл/ }))
  await tap(page.locator('.cart-bar'))
  const more = page.getByRole('region', { name: 'Добавить что-нибудь ещё?' })
  await expect(more.getByRole('button')).toHaveCount(3)
  await tap(more.getByRole('button', { name: /^Добавить Красная стрела/ }))
  await expect(more.getByRole('button', { name: /Красная стрела/ })).toHaveCount(0)
  await expect(page.locator('footer')).toContainText('2 580 ₸')
})

for (const lang of ['Русский', 'Қазақша', 'English']) {
  test(`820×1180, ${lang}: every category is on one row, no name is cut`, async ({ page }) => {
    await page.clock.install({ time: NOON })
    await page.goto('/#/dev-kiosk')
    await tap(page.getByRole('button', { name: lang, exact: true }))
    const tabs = page.locator('.tabs-row > .tab')
    await expect(tabs).toHaveCount(7)
    const r = await tabs.evaluateAll((els) => els.map((el) => {
      const b = el.getBoundingClientRect()
      return { y: b.top, right: b.right, cut: el.scrollWidth > el.clientWidth }
    }))
    expect(new Set(r.map((x) => x.y)).size).toBe(1)
    expect(Math.max(...r.map((x) => x.right))).toBeLessThanOrEqual(820)
    expect(r.filter((x) => x.cut)).toEqual([])
  })
}
