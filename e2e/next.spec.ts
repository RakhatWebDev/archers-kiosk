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

/** The sign is in the cup before the barista touches anything; only the hold accepts the order. */
async function accepted(page: Page) {
  const hold = btn(page, 'Бариста: удерживайте')
  await expect(page.locator('.nx-show.drawn')).toBeVisible({ timeout: 20_000 })
  const sign = (await page.locator('.nx-sign-is b').textContent())!.replaceAll('\u00a0', ' ')
  await hold.click()                                       // a guest's tap accepts nothing
  await expect(page.locator('.nx-show.ok')).toHaveCount(0)
  await hold.hover()
  await page.mouse.down()
  await expect(page.locator('.nx-show.ok')).toBeVisible()
  await page.mouse.up()
  await expect(page.locator('.nx-day')).toBeVisible()
  return sign
}

test('a new guest orders in six taps; tomorrow the sign repeats it in four', async ({ page }) => {
  test.slow()
  await btn(page, 'Коснитесь, чтобы заказать').click()                                          // 1
  const before = await orders(page)
  await page.locator('.nx-pick', { hasText: 'Капучино' }).click()                               // 2
  await btn(page, /^В заказ 1/).click()                                                         // 3
  await page.locator('.nx-tray').click()                                                        // 4
  await page.getByRole('button', { name: 'С собой', exact: true }).click()                      // 5
  await btn(page, /^Заказать/).click()                                                          // 6
  const sign = await accepted(page)
  await expect(page.getByText('Визит 1 из 5')).toBeVisible()
  await expect.poll(async () => (await orders(page)).filter((o) => !before.some((b) => b.id === o.id)).length).toBe(1)

  await btn(page, /наступило завтра/).click()
  await btn(page, /Уже были у нас/).click()                                                     // 1
  await btn(page, sign).click()                                                                 // 2
  await page.locator('.nx-found button', { hasText: 'Капучино' }).filter({ hasText: 'вчера' }).first().click() // 3
  await expect(page.locator('.nx-lines')).toContainText('Капучино')
  await expect(page.getByRole('button', { name: 'С собой', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await btn(page, /^Заказать/).click()                                                          // 4
  expect(await accepted(page)).not.toBe(sign)
  await expect(page.getByText('Визит 2 из 5')).toBeVisible()
})

test('every step has a way back, and nothing is lost on it', async ({ page }) => {
  test.slow()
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

  await btn(page, /^Заказать/).click({ force: true })      // not yet: where to drink it is not picked
  await expect(page.getByText('Выберите: здесь или с собой')).toBeVisible()
  await expect(page.locator('.nx-show')).toHaveCount(0)
  await page.getByRole('button', { name: 'Здесь', exact: true }).click()
  await btn(page, /^Имя для заказа/).click()
  for (const c of 'ОЛЯ') await page.locator(`[data-k="${c}"]`).click()
  await btn(page, 'Готово').click()
  await btn(page, 'Меню').click()
  await page.locator('.nx-tray').click()
  await expect(page.locator('.nx-namebtn')).toContainText('Оля')

  await btn(page, /^Заказать/).click()
  await expect(page.locator('.nx-show.drawn')).toBeVisible({ timeout: 20_000 })
  const no = await page.locator('.nx-thead b').textContent(), sign = await page.locator('.nx-sign-is b').textContent()
  await btn(page, 'Изменить заказ').click()
  await btn(page, /^Заказать/).click()
  await expect(page.locator('.nx-thead b')).toHaveText(no!) // the same number and the same sign after «Изменить заказ»
  await expect(page.locator('.nx-sign-is b')).toHaveText(sign!)
  await accepted(page)
  await expect(page.getByText('Оля, заказ принят')).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('ak.visits.v3'))).not.toContain('Оля')
})

test('the look changes on the spot and keeps the order', async ({ page }) => {
  await btn(page, 'Коснитесь, чтобы заказать').click()
  await page.getByRole('button', { name: 'В заказ: Эспрессо', exact: true }).click()
  for (const [name, id] of [['Стакан', 'stakan'], ['Вечер', 'vecher'], ['Тамғалы', 'tamgaly'], ['Құрақ', 'kurak'], ['Слои', 'sloi'], ['Витрина', 'vitrina'], ['Свет', 'svet']]) {
    await page.getByRole('button', { name, exact: true }).click()
    await expect(page.locator(`.nx.look-${id}`)).toBeVisible()
    await expect(page.locator('.nx-tray')).toContainText('650')
    expect(page.url()).toContain(`look=${id}`)
  }
})

test('the last cup out goes back to the menu', async ({ page }) => {
  await btn(page, 'Коснитесь, чтобы заказать').click()
  await page.getByRole('button', { name: 'В заказ: Эспрессо', exact: true }).click()
  await page.locator('.nx-tray').click()
  await btn(page, 'Меньше: Эспрессо').click()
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
