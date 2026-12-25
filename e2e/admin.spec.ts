// The owner's admin (#/dev-admin) and what the new kiosk makes of it. Both run on one in-memory fake DB, which lives as long as the
// page, so the kiosk is opened by a hash change and never by a reload.
import { expect, test, type Page } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ak.dev.v1', JSON.stringify({ off: [], now: '2026-12-22T07:00:00.000Z' }))) // a Tuesday noon in Almaty
  await page.goto('/#/dev-admin')
})
const section = (page: Page, name: string) => page.getByRole('navigation', { name: 'Разделы' }).getByRole('button', { name, exact: true }).click()
const toKiosk = (page: Page) => page.evaluate(() => { history.replaceState(null, '', '/?next#/dev-kiosk'); dispatchEvent(new HashChangeEvent('hashchange')) })

test('a photo of a drink loses its background, and the drink stands in the new kiosk', async ({ page }) => {
  test.slow()   // the network that cuts it out takes seconds, more on a slow machine
  await section(page, 'Напитки')
  await page.getByRole('button', { name: 'Изменить: Айс латте', exact: true }).click()
  const picture = page.locator('.a-photo-big .nx-cut')
  // a shot like the owner's: the glass in front of a plain wall
  const shot = await picture.evaluate(async (img: HTMLImageElement) => {
    await img.decode()
    const c = document.createElement('canvas'), g = c.getContext('2d')!, h = 800, w = (h * img.naturalWidth) / img.naturalHeight
    c.width = 900; c.height = 1200
    const wall = g.createLinearGradient(0, 0, 0, 1200)
    wall.addColorStop(0, '#e3e6e8'); wall.addColorStop(1, '#c6cacd')
    g.fillStyle = wall
    g.fillRect(0, 0, 900, 1200)
    g.drawImage(img, (900 - w) / 2, 250, w, h)
    return c.toDataURL('image/jpeg', 0.9).split(',')[1]
  })
  await page.locator('.a-photo input[type=file]').setInputFiles({ name: 'IMG_0001.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(shot, 'base64') })
  await expect(page.getByLabel('Размер в киоске')).toBeVisible({ timeout: 40_000 })   // only a cut-out drink can be sized
  await expect(picture).toHaveAttribute('src', /^blob:/)
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await toKiosk(page)
  await page.getByRole('button', { name: 'Заказать' }).click()
  const tile = page.locator('.nx-pick', { hasText: 'Айс латте' })
  await expect(tile.locator('img')).toHaveAttribute('src', /^blob:/)
  await expect(tile.locator('.nx-round')).toHaveCount(0)   // not a photo in a frame
})

test('the splash shows the drinks and films the owner chose, in that order', async ({ page }) => {
  await section(page, 'Заставка')
  const drinks = page.locator('.a-sort').nth(0), films = page.locator('.a-sort').nth(1)
  await page.getByRole('button', { name: 'Выбрать напитки' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Капучино', exact: true }).click()
  await page.getByRole('button', { name: 'Готово' }).click()
  for (const d of ['Айс латте', 'Ягодная мишень', 'Шоколадный']) await page.getByRole('button', { name: `Убрать с заставки: ${d}` }).click()
  await expect(drinks.locator('.a-name')).toHaveText(['Капучино'])
  const third = await films.locator('.a-name').nth(2).textContent()
  await films.locator('.a-grip').nth(2).press('ArrowUp')
  await films.locator('.a-grip').nth(1).press('ArrowUp')
  await expect(films.locator('.a-name').first()).toHaveText(third!)
  await page.getByRole('button', { name: 'Чаще', exact: true }).click()
  await page.getByRole('button', { name: 'Чаще', exact: true }).click()
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(page.getByText('Заставка сохранена')).toBeVisible()
  const film = page.waitForRequest(/\/rolik\/[^/]+\.mp4/)   // the kiosk loads one film ahead: the first of the queue
  await toKiosk(page)
  await expect(page.locator('.nx.is-splash img[src*="cappuccino"]').first()).toBeVisible()
  expect((await film).url()).toContain('pervyy-sneg')
})

test('the report: a day, a week, and the drinks in the order the owner put them', async ({ page }) => {
  const orders = page.locator('.a-tiles .a-tile').filter({ hasText: 'Заказов' }).locator('.a-tile-val')
  await expect(orders).toHaveText('3')
  await expect(page.locator('.a-orders li')).toHaveCount(3)
  await page.getByRole('button', { name: '7 дней' }).click()
  await expect(page.getByText('По дням')).toBeVisible()
  await expect.poll(async () => +(await orders.innerText())).toBeGreaterThan(30)

  await section(page, 'Напитки')
  await page.getByRole('searchbox', { name: 'Найти напиток' }).fill('матча')
  await expect(page.locator('.a-row')).toHaveCount(2)
  await page.getByRole('button', { name: 'Порядок', exact: true }).click()
  await page.getByRole('button', { name: /^Переставить: Эспрессо/ }).first().press('ArrowDown')
  await expect(page.locator('.a-sort').first().locator('.a-name').first()).toHaveText('Американо')
  await toKiosk(page)
  await page.getByRole('button', { name: 'Заказать' }).click()
  await expect(page.locator('.nx-pick').first()).toContainText('Американо')
})
