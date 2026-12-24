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

test('a new guest orders in six taps; tomorrow the sign repeats it in five', async ({ page }) => {
  test.slow()
  await btn(page, 'Заказать').click()                                          // 1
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
  await btn(page, 'Заказать').click()                                                           // 1
  await btn(page, /Уже были у нас/).click()                                                     // 2
  await btn(page, sign).click()                                                                 // 3
  await page.locator('.nx-found button', { hasText: 'Капучино' }).filter({ hasText: 'вчера' }).first().click() // 4
  await expect(page.locator('.nx-lines')).toContainText('Капучино')
  await expect(page.getByRole('button', { name: 'С собой', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await btn(page, /^Заказать/).click()                                                          // 5
  expect(await accepted(page)).not.toBe(sign)
  await expect(page.getByText('Визит 2 из 5')).toBeVisible()
})

test('every step has a way back, and nothing is lost on it', async ({ page }) => {
  test.slow()
  await btn(page, 'Заказать').click()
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

test('the splash has one button; the menu pulled down by its head goes back to it', async ({ page }) => {
  test.slow()                                              // CI draws the rock without a GPU: every change of screen takes seconds
  await expect(page.locator('.nx-intro button, .nx-head button')).toHaveCount(1)
  const pull = async (by: number) => {
    const at = (await page.locator('.nx-grab').boundingBox())!, x = at.x + at.width / 2, y = at.y + 8
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x, y + by, { steps: 6 })
    await page.waitForTimeout(150)                         // slow enough not to be a flick
    await page.mouse.up()
  }
  const settled = () => page.locator('.nx-sheet').evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
  await btn(page, 'Заказать').click()
  await settled()
  await expect(btn(page, 'Начать заново')).toHaveCount(0)
  await pull(30)                                           // too little: the menu comes back up
  await expect(page.locator('.nx.is-menu')).toBeVisible()
  await settled()
  await pull(260)
  await expect(page.locator('.nx.is-splash')).toBeVisible()

  await btn(page, 'Заказать').click()
  await settled()
  await page.getByRole('button', { name: 'В заказ: Эспрессо', exact: true }).click()
  await pull(260)                                          // cups in the order are not thrown away without a word
  await expect(page.getByRole('alertdialog')).toBeVisible()
  await btn(page, 'Продолжить').click()
  await expect(page.locator('.nx-tray')).toContainText('650')
  await btn(page, 'На заставку').click()                   // a tap on the handle does the same
  await page.getByRole('alertdialog').getByRole('button', { name: 'Начать заново' }).click()
  await expect(page.locator('.nx.is-splash')).toBeVisible()
})

test('the cup never covers the name, in any size', async ({ page }) => {
  await btn(page, 'Заказать').click()
  await page.locator('.nx-pick', { hasText: 'Эспрессо' }).first().click()
  for (const size of ['30 мл', '60 мл']) {
    await page.getByRole('button', { name: size, exact: true }).click()
    await page.waitForTimeout(900)
    const [name, cup] = await page.evaluate(() => ['.nx-namebox', '.nx-cup.now .nx-cut'].map((q) => document.querySelector(q)!.getBoundingClientRect()).map((b) => [b.top, b.bottom]))
    expect(cup[0], size).toBeGreaterThanOrEqual(name[1])
  }
})

test('the last cup out goes back to the menu', async ({ page }) => {
  await btn(page, 'Заказать').click()
  await page.getByRole('button', { name: 'В заказ: Эспрессо', exact: true }).click()
  await page.locator('.nx-tray').click()
  await btn(page, 'Меньше: Эспрессо').click()
  await expect(page.locator('.nx-tray')).toBeDisabled()
})

test('nobody at the kiosk: it asks, then goes back to the splash', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })     // no drawing loop: the fake clock would run its every frame
  await page.clock.install()
  await page.reload()
  await btn(page, 'Заказать').click()
  await page.clock.fastForward(63_000)
  await expect(page.getByRole('alertdialog')).toBeVisible()
  await page.clock.runFor(17_000)
  await expect(btn(page, 'Заказать')).toBeVisible()
})

test('the film cannot play: the splash goes on with the drinks, and the button works', async ({ page }) => {
  await page.route('**/rolik/*.mp4', (r) => r.abort())
  await page.goto('/?next#/dev-kiosk')
  const cup = () => page.locator('.nx-cup.now .nx-cut').getAttribute('src')
  const seen: (string | null)[] = []
  await expect.poll(async () => { const s = await cup(); if (s !== seen.at(-1)) seen.push(s); return seen.length }, { timeout: 25_000, intervals: [300] }).toBeGreaterThanOrEqual(4)
  expect(seen[3]).toBe(seen[0])                            // three drinks, then the first again: no gap where the film would be
  await expect(page.locator('.nx-film.on')).toHaveCount(0)
  await btn(page, 'Заказать').click()
  await expect(page.locator('.nx.is-menu')).toBeVisible()
})

test('a drink goes with the finger, the next one beside it, and neither is ever on stage twice', async ({ page }) => {
  await btn(page, 'Заказать').click()
  await page.locator('.nx-pick', { hasText: 'Эспрессо' }).first().click()
  await expect(page.locator('.nx-cup.side')).toHaveCount(2)
  await expect(page.locator('.nx-cup.out')).toHaveCount(0)
  const settled = () => page.evaluate(() => Promise.all(document.querySelector('.nx-scene')!.getAnimations({ subtree: true }).filter((a) => a.effect!.getComputedTiming().endTime !== Infinity).map((a) => a.finished.catch(() => null))).then(() => null))
  await settled()
  const cups = () => page.evaluate(() => [...document.querySelectorAll('.nx-cup')].map((c) => { const r = c.getBoundingClientRect(); return { id: /cut\/(.*)\.webp/.exec(c.querySelector('img')!.src)![1], x: Math.round(r.left + r.width / 2) } }).sort((a, b) => a.x - b.x))
  const w = page.viewportSize()!.width, [, now, next] = await cups(), box = (await page.locator('.nx-stage').boundingBox())!, x = now.x + 60, y = box.y + box.height * 0.35
  expect(now.id).toBe('espresso')
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 108, y, { steps: 6 })          // the first 8 px are a finger's tremble
  const held = await cups()
  expect(Math.abs(held.find((c) => c.id === 'espresso')!.x - (now.x - 100))).toBeLessThanOrEqual(2)
  expect(Math.abs(held.find((c) => c.id === next.id)!.x - (next.x - 100))).toBeLessThanOrEqual(2)
  await page.mouse.move(x - w * 0.3, y, { steps: 4 })
  await page.mouse.up()
  await expect(page.locator('.nx-cup.now img')).toHaveAttribute('src', new RegExp(`/${next.id}\\.webp`))
  await settled()
  const after = await cups()
  expect(after.filter((c) => c.x > 0 && c.x < w).map((c) => c.id)).toEqual([next.id])
  expect(new Set(after.map((c) => c.id)).size).toBe(after.length)

  await page.mouse.move(x, y)                              // too little and slowly: it comes back
  await page.mouse.down()
  await page.mouse.move(x - 40, y, { steps: 3 })
  await page.waitForTimeout(150)
  await page.mouse.up()
  await settled()
  await expect(page.locator('.nx-cup.now img')).toHaveAttribute('src', new RegExp(`/${next.id}\\.webp`))
})

test('the fifth visit brings a gift: the barista reads it on the ticket, the guest after the hold', async ({ page }) => {
  test.slow()
  await btn(page, 'Заказать').click()
  await page.getByRole('button', { name: 'В заказ: Эспрессо', exact: true }).click()
  await page.locator('.nx-tray').click()
  await page.getByRole('button', { name: 'Здесь', exact: true }).click()
  await btn(page, /^Заказать/).click()
  await expect(page.locator('.nx-give')).toHaveCount(0)
  await accepted(page)
  await expect(page.getByText('На пятый визит сюрприз')).toBeVisible()
  await btn(page, 'Пятый визит').click()                   // the preview's own shortcut
  await expect(page.locator('.nx-give')).toContainText('Подарок гостю')
  expect((await accepted(page))).toBe('Золотой всадник')
  await expect(page.locator('.nx-gift')).toContainText('Это ваш пятый визит')
  await expect(page.getByText('Визит 5 из 5')).toBeVisible()
})

test('an order of three weeks ago is found by its sign and its drink', async ({ page }) => {
  await page.evaluate(() => {
    const now = Date.parse('2026-12-22T07:00:00.000Z'), pids = ['cappuccino', 'latte', 'espresso', 'americano']
    localStorage.setItem('ak.visits.v3', JSON.stringify(Array.from({ length: 24 }, (_, i) => {
      const at = now - (i + 1) * 86_400_000
      return { id: `v${i}`, day: new Date(at).toISOString().slice(0, 10), at, sign: 'deer', no: i + 1, here: true, step: 1, cups: [{ pid: i === 20 ? 'raf' : pids[i % 4], size: 0, mods: [], qty: 1 }] }
    })))
  })
  await btn(page, 'Заказать').click()
  await btn(page, /Уже были у нас/).click()
  await btn(page, 'Олень').click()
  await expect(page.locator('.nx-found li')).toHaveCount(6)
  await page.locator('.nx-had').getByRole('button', { name: 'Раф', exact: true }).click()
  await expect(page.locator('.nx-found li')).toHaveCount(1)
  await page.locator('.nx-found button').click()
  await expect(page.locator('.nx-lines')).toContainText('Раф')
})
