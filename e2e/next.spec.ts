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

async function accept(page: Page) {
  const hold = btn(page, 'Бариста: удерживайте')
  await expect(hold).toBeVisible({ timeout: 20_000 })
  await hold.click()                                       // a guest's tap accepts nothing
  await expect(page.getByText('Заказ принят')).toHaveCount(0)
  await hold.hover()
  await page.mouse.down()
  await expect(page.getByText('Заказ принят')).toBeVisible()
  await page.mouse.up()
}

test('four taps make an order; tomorrow the sign brings it back', async ({ page }) => {
  test.slow()
  await btn(page, 'Коснитесь, чтобы заказать').click()
  await page.locator('.nx-pick', { hasText: 'Капучино' }).click()
  await btn(page, /^В заказ 1/).click()
  await page.locator('.nx-tray').click()
  const before = await orders(page)
  await btn(page, 'С собой').click()
  await accept(page)
  const sign = (await page.locator('.nx-thead span').textContent())!
  await expect.poll(async () => (await orders(page)).filter((o) => !before.some((b) => b.id === o.id)).map((o) => o.name)).toEqual([sign])

  await btn(page, /наступило завтра/).click()
  await btn(page, /Уже были у нас/).click()
  await btn(page, sign).click()
  await page.locator('.nx-found button', { hasText: 'Капучино' }).filter({ hasText: 'вчера' }).first().click()
  await btn(page, 'Попал в точку').click()
  await btn(page, /Повторить заказ/).click()
  await btn(page, 'Здесь').click()
  await expect(page.getByText('Визит 2 из 5')).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('.nx-ticket li')).toContainText('Капучино')
  await expect(page.locator('.nx-thead span')).not.toHaveText(sign)
})

test('milk and syrup change the price on stage and reach the order', async ({ page }) => {
  await btn(page, 'Коснитесь, чтобы заказать').click()
  await page.locator('.nx-pick', { hasText: 'Капучино' }).click()
  await btn(page, 'Молоко и сироп').click()
  await btn(page, /^Овсяное/).click()
  await btn(page, /^Карамель/).click()
  await expect(page.locator('.nx-add')).toContainText(/2.130/)
  await page.locator('.nx-add').click()
  await page.locator('.nx-tray').click()
  await expect(page.locator('.nx-lines')).toContainText('350 мл · Овсяное · Карамель')
  await btn(page, 'Меньше: Капучино').click()              // the last cup out closes the order
  await expect(page.getByRole('dialog')).toHaveCount(0)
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
