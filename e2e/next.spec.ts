// The «Чашка дня» concept (src/next) on the offline kiosk, ?next: a whole order, from the splash to «Заказ принят».
import { expect, test, type Page } from '@playwright/test'

type Row = { id: string; name: string | null; total: number }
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

/** The owner changes something in the admin, and the kiosk reads the menu again. */
const change = (page: Page, fn: string, args: Record<string, unknown>) => page.evaluate(async ([fn, args]) => {
  const r = await (window as unknown as { akDevDb: () => { rpc: (f: string, a: unknown) => PromiseLike<{ error: unknown }> } }).akDevDb().rpc(fn as string, args)
  if (r.error) throw new Error(JSON.stringify(r.error))
  dispatchEvent(new Event('online'))
}, [fn, args] as const)

/** Only the barista's hold accepts the order, three seconds of it. */
async function accepted(page: Page) {
  const hold = btn(page, 'Бариста: удерживайте')
  await hold.click()                                       // a guest's tap accepts nothing and says whose button it is
  await expect(page.getByText('Эту кнопку нажимает бариста')).toBeVisible()
  await hold.hover()
  const from = Date.now()
  await page.mouse.down()
  await expect(btn(page, 'Бариста: держите ещё')).toBeVisible()
  await expect(page.locator('.nx-show.ok')).toBeVisible({ timeout: 20_000 })
  expect(Date.now() - from).toBeGreaterThan(2_700)
  await page.mouse.up()
  await expect(page.locator('.nx-show.at-hit')).toBeVisible({ timeout: 20_000 }) // the rider hits the mark: the tick
}

test('a guest orders in six taps, and the kiosk is ready for the next one', async ({ page }) => {
  test.slow()
  await btn(page, 'Заказать').click()                                          // 1
  const before = await orders(page)
  await page.locator('.nx-pick', { hasText: 'Капучино' }).click()                               // 2
  await btn(page, /^В заказ 1/).click()                                                         // 3
  await page.locator('.nx-tray').click()                                                        // 4
  await page.getByRole('button', { name: 'С собой', exact: true }).click()                      // 5
  await btn(page, /^Заказать/).click()                                                          // 6
  await expect(page.locator('.nx-served img')).toHaveCount(1)                                   // the guest's own drink
  await accepted(page)
  await expect(page.getByText('Заказ принят')).toBeVisible()
  await expect(page.locator('.nx-day')).toContainText(/1 × Капучино 350 мл.*1.290/)               // the order stays readable
  await expect.poll(async () => (await orders(page)).filter((o) => !before.some((b) => b.id === o.id)).length).toBe(1)
  await btn(page, 'Понятно').click()
  await expect(page.locator('.nx.is-splash')).toBeVisible()
  await btn(page, 'Заказать').click()
  await expect(page.locator('.nx-tray')).toBeDisabled()
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('ak.visits')))).toEqual([]) // nobody is remembered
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
  const no = await page.locator('.nx-thead b').textContent()
  await btn(page, 'Изменить заказ').click()
  await btn(page, /^Заказать/).click()
  await expect(page.locator('.nx-thead b')).toHaveText(no!) // the same number after «Изменить заказ»
  await accepted(page)
  await expect(page.getByText('Оля, заказ принят')).toBeVisible()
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

test('«Ваш заказ» shows what to touch next: where, the name, «Заказать»', async ({ page }) => {
  await btn(page, 'Заказать').click()
  await page.getByRole('button', { name: 'В заказ: Эспрессо', exact: true }).click()
  await page.locator('.nx-tray').click()
  /** The light lies around this, and nothing else. */
  const lit = (q: string) => expect.poll(() => page.evaluate((q) => {
    const [a, b] = ['.nx-light', q].map((x) => document.querySelector(x)!.getBoundingClientRect())
    return Math.max(...(['left', 'top', 'right', 'bottom'] as const).map((k) => Math.abs(a[k] - b[k])))
  }, q)).toBeLessThanOrEqual(1)
  await expect(page.locator('.nx-now')).toHaveText('Выберите: здесь или с собой')
  await lit('.nx-two')
  await page.getByRole('button', { name: 'С собой', exact: true }).click()
  await expect(page.locator('.nx-now')).toContainText('Напишите имя')
  await lit('.nx-namebtn')
  await btn(page, /^Имя для заказа/).click()
  await page.locator('[data-k="А"]').click()
  await page.keyboard.type('san')                          // a computer's own keys, with a button of the screen in focus
  await page.locator('.nk-field').first().click()
  await page.keyboard.press('Enter')
  await expect(page.locator('.nx-namebtn')).toContainText('Аsan')
  await expect(page.locator('.nx-now')).toContainText('Нажмите «Заказать»')
  await lit('.nx-fin .nx-main')
})

test('the menu changes under the guest: no drink, add-on or sum turns into another', async ({ page }) => {
  test.slow()
  await btn(page, 'Заказать').click()
  await page.waitForTimeout(500)                           // so that this is not the second tap of a double one
  await page.locator('.nx-pick', { hasText: 'Гляссе' }).click()
  await change(page, 'set_archived', { p_kind: 'product', p_id: 'glace', p_archived: true })
  await expect(page.locator('.nx-add')).toHaveText('Сегодня нет')
  await expect(page.locator('.nx-name.now')).toHaveText('Гляссе')
  await btn(page, 'Меню').click()

  await page.locator('.nx-pick', { hasText: 'Капучино' }).click()
  await btn(page, /^Ваниль/).click()
  await btn(page, /^Карамель/).click()
  await page.locator('.nx-add').click()
  await page.locator('.nx-tray').click()
  await change(page, 'set_available', { p_kind: 'modifier', p_id: 's-vanilla', p_available: false })
  await expect(page.locator('.nx-lines')).toContainText('Сегодня нет: ваниль')
  await btn(page, /^Изменить Капучино/).click()            // the drink itself is on sale: it opens, and stays without the vanilla
  await btn(page, /^Сохранить/).click()
  await expect(page.locator('.nx-lines')).toContainText('350 мл · Карамель')

  await page.getByRole('button', { name: 'Здесь', exact: true }).click()
  await btn(page, /^Заказать/).click()
  await expect(page.locator('.nx-pay')).toContainText(/1.440/)
  const before = await orders(page)
  await change(page, 'set_price', { p_kind: 'modifier', p_id: 's-caramel', p_price: 400 })
  await accepted(page)
  await expect.poll(async () => (await orders(page)).filter((o) => !before.some((b) => b.id === o.id)).map((o) => o.total)).toEqual([1440]) // what the guest has read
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

test('a drink swiped away and back keeps the size and the add-ons chosen for it', async ({ page }) => {
  await btn(page, 'Заказать').click()
  await page.locator('.nx-pick', { hasText: 'Капучино' }).click()
  await page.getByRole('button', { name: '450 мл', exact: true }).click()
  await btn(page, /^Ваниль/).click()
  const box = (await page.locator('.nx-stage').boundingBox())!, y = box.y + box.height * 0.35, by = box.width * 0.4
  const swipe = async (to: -1 | 1, name: string) => {
    await page.mouse.move(box.width / 2 - to * by / 2, y)
    await page.mouse.down()
    await page.mouse.move(box.width / 2 + to * by / 2, y, { steps: 6 })
    await page.mouse.up()
    await expect(page.locator('.nx-optbody .sr-only')).toHaveText(name)
  }
  await swipe(-1, 'Латте. ')
  await expect(btn(page, /^Ваниль/)).toHaveAttribute('aria-pressed', 'false')
  await swipe(1, 'Капучино. ')
  await expect(btn(page, /^Ваниль/)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: '450 мл', exact: true })).toHaveAttribute('aria-pressed', 'true')
})

test('the button of the splash speaks the three languages in turn and keeps its size', async ({ page }) => {
  const word = page.locator('.nx-cta .on'), size = () => page.locator('.nx-cta').evaluate((e: HTMLElement) => [e.offsetWidth, e.offsetHeight].join())
  const was = await size()
  for (const w of ['Заказать', 'Тапсырыс беру', 'Order']) {
    await expect(word).toHaveText(w, { timeout: 15_000 })
    expect(await size()).toBe(was)
  }
  await page.locator('.nx-cta').click()                    // whatever word was on it, the menu opens in Russian
  await expect(page.locator('.nx-scroll h2').first()).toHaveText('Кофе')
})

test('no dark pane and no lost shadow when the drink changes', async ({ page }) => {
  await btn(page, 'Заказать').click()
  await page.locator('.nx-pick', { hasText: 'Горячий шоколад' }).click()
  await expect(page.locator('.nx-cup.side')).toHaveCount(2)
  await page.waitForTimeout(900)
  const least = page.evaluate(() => new Promise<number>((done) => {
    let min = 1, n = 0
    const look = () => {
      for (const e of document.querySelectorAll('.nx-optbody > *')) min = Math.min(min, +getComputedStyle(e).opacity)
      if (++n < 40) requestAnimationFrame(look)
      else done(min)
    }
    addEventListener('pointerup', look, { once: true })
  }))
  const box = (await page.locator('.nx-stage').boundingBox())!, x = box.x + box.width * 0.7, y = box.y + box.height * 0.35
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - box.width * 0.4, y, { steps: 5 })
  for (const lone of await page.locator('.nx-shadow').all()) await expect(lone).toHaveCSS('opacity', '0') // the long shadow does not wander over the podium
  await page.mouse.up()
  expect(await least).toBe(1)
  await expect(page.locator('.nx-cup.now img')).toHaveAttribute('src', /cocoa/)
  await expect(page.locator('.nx-cup.now .nx-shadow')).toHaveCSS('opacity', '1')
})

test('a double tap does one thing, and the next guest finds the menu at its top', async ({ page }) => {
  await btn(page, 'Заказать').click()
  await page.locator('.nx-tabs button', { hasText: 'Чаи' }).click()
  await page.locator('.nx-pick', { hasText: 'Казахский' }).click()
  await expect(page.locator('.nx.is-drink')).toBeVisible()
  await page.locator('.nx-add').dblclick()                 // the second tap would open what lies under it in the menu
  await expect(page.locator('.nx.is-menu')).toBeVisible()
  await expect(page.locator('.nx-tray')).toContainText('990')
  await btn(page, 'На заставку').click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Начать заново' }).click()
  await btn(page, 'Заказать').click()
  await expect.poll(() => page.locator('.nx-scroll').evaluate((e) => e.scrollTop)).toBe(0)
})
