// The «Чашка дня» concept (src/next) on the offline kiosk, ?next: a whole order, and the guest coming back tomorrow.
import { expect, test, type Page } from '@playwright/test'

type Row = { id: string; name: string | null }
const orders = (page: Page) => page.evaluate(async () => {
  const r = await (window as unknown as { akDevDb: () => { from: (t: string) => { select: (c: string) => PromiseLike<{ data: unknown }> } } }).akDevDb().from('orders').select('*')
  return r.data as unknown as Row[]
})
const btn = (page: Page, name: string | RegExp) => page.getByRole('button', { name })

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('ak.dev.v1')) localStorage.setItem('ak.dev.v1', JSON.stringify({ off: [], now: '2026-12-22T07:00:00.000Z' }))
  })
  await page.goto('/?next#/dev-kiosk')
})

/** «Оформить» → «С собой» / «Здесь», the name on the kiosk's keyboard → «Заказать» → the barista's hold. */
async function finish(page: Page, where: string, name = '') {
  await btn(page, 'Оформить').click()
  await btn(page, /^Заказать/).click({ force: true })      // not yet: where to drink it is not picked
  await expect(page.locator('.nx-show')).toHaveCount(0)
  await page.getByRole('button', { name: where, exact: true }).click()
  for (const c of name) await page.locator(`[data-k="${c}"]`).click()
  await btn(page, /^Заказать/).click()
  const hold = btn(page, 'Бариста: удерживайте')
  await expect(hold).toBeVisible()
  await hold.click()                                       // a guest's tap accepts nothing
  await expect(page.locator('.nx-done')).toHaveCount(0)
  await hold.hover()
  await page.mouse.down()
  await expect(page.locator('.nx-done')).toBeVisible()
  await page.mouse.up()
  await expect(page.locator('.nx-done.drawn')).toBeVisible({ timeout: 20_000 })
}

test('a whole order with a name; tomorrow the sign brings it back', async ({ page }) => {
  test.slow()
  await btn(page, 'Коснитесь, чтобы заказать').click()
  await page.locator('.nx-pick', { hasText: 'Капучино' }).click()
  await btn(page, /^В заказ 1/).click()
  await page.locator('.nx-tray').click()
  const before = await orders(page)
  await finish(page, 'С собой', 'АНЯ')
  await expect(page.getByText('Аня, заказ принят')).toBeVisible()
  await expect.poll(async () => (await orders(page)).filter((o) => !before.some((b) => b.id === o.id)).map((o) => o.name)).toEqual(['Аня'])
  const sign = (await page.locator('.nx-who h2').textContent())!.replaceAll('\u00a0', ' ')
  expect(await page.evaluate(() => localStorage.getItem('ak.visits.v1'))).not.toContain('Аня')

  await btn(page, /наступило завтра/).click()
  await btn(page, /Уже были у нас/).click()
  await btn(page, sign).click()
  await page.locator('.nx-found button', { hasText: 'Капучино' }).filter({ hasText: 'вчера' }).first().click()
  await btn(page, 'Попал в точку').click()
  await btn(page, /Повторить заказ/).click()
  await expect(page.locator('.nx-lines')).toContainText('Капучино')
  await finish(page, 'Здесь')
  await expect(page.getByText('Визит 2 из 5')).toBeVisible()
  await expect(page.locator('.nx-who h2')).not.toHaveText(sign)
})

test('every step has a way back, and nothing is lost on it', async ({ page }) => {
  await btn(page, 'Коснитесь, чтобы заказать').click()
  await page.locator('.nx-pick', { hasText: 'Эспрессо' }).first().click()
  await page.getByRole('button', { name: '60 мл', exact: true }).click()
  await page.getByRole('button', { name: 'Меню', exact: true }).click()                          // left without adding: the order is still empty
  await expect(page.locator('.nx-tray')).toBeDisabled()

  await page.locator('.nx-pick', { hasText: 'Капучино' }).click()
  await btn(page, /^Овсяное/).click()
  await btn(page, /^Карамель/).click()
  await expect(page.locator('.nx-add')).toContainText(/2.130/)
  await page.locator('.nx-add').click()
  await page.locator('.nx-tray').click()
  await expect(page.locator('.nx-lines')).toContainText('350 мл · Овсяное · Карамель')

  await btn(page, /^Изменить Капучино/).click()            // a line opens its drink as it was ordered
  await expect(btn(page, /^Овсяное/)).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: '450 мл', exact: true }).click()
  await btn(page, /^Сохранить/).click()
  await expect(page.locator('.nx-lines')).toContainText('450 мл · Овсяное · Карамель')

  await btn(page, 'Оформить').click()
  await page.getByRole('button', { name: 'Здесь', exact: true }).click()
  for (const c of 'ОЛЯ') await page.locator(`[data-k="${c}"]`).click()
  await btn(page, 'Назад').click()
  await btn(page, 'Оформить').click()
  await expect(page.locator('[data-field="name"]')).toContainText('Оля')
  await btn(page, /^Заказать/).click()
  const no = await page.locator('.nx-thead b').textContent()
  await btn(page, 'Изменить заказ').click()
  await btn(page, 'Оформить').click()
  await btn(page, /^Заказать/).click()
  await expect(page.locator('.nx-thead b')).toHaveText(no!) // the same number after «Изменить заказ»

  await btn(page, 'Изменить заказ').click()
  await btn(page, 'Меньше: Капучино').click()              // the last cup out goes back to the menu
  await expect(page.locator('.nx-tray')).toBeDisabled()
})

test('nobody at the kiosk: it asks, then goes back to the splash', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })     // no drawing loop: the fake clock would run its every frame
  await page.clock.install()
  await page.reload()
  await btn(page, 'Коснитесь, чтобы заказать').click()
  await page.clock.fastForward(63_000)
  await expect(page.getByRole('alertdialog')).toBeVisible()
  await page.clock.runFor(17_000)
  await expect(btn(page, 'Коснитесь, чтобы заказать')).toBeVisible()
})
