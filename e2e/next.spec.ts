// The guest's way through the kiosk (src/next) on #/dev-kiosk (the in-memory fake DB): a whole order, from the splash to
// «Заказ принят», and the barista's screen. The route guests get, with its session and outbox, is live.spec.ts.
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import type { Db } from '../src/admin/ui'
import { shotOf } from '../src/next/shots'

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
  await page.goto('/#/dev-kiosk')
})

/** The owner changes something in the admin, and the kiosk reads the menu again. */
const change = (page: Page, fn: string, args: Record<string, unknown>) => page.evaluate(async ([fn, args]) => {
  const r = await (window as unknown as { akDevDb: () => { rpc: (f: string, a: unknown) => PromiseLike<{ error: unknown }> } }).akDevDb().rpc(fn as string, args)
  if (r.error) throw new Error(JSON.stringify(r.error))
  dispatchEvent(new Event('online'))
}, [fn, args] as const)

/** What the owner's report has of this kind, the newest last. */
const noted = (page: Page, kind: string) => page.evaluate(async (kind) => {
  const db = (window as unknown as { akDevDb: () => { from: (t: string) => { select: (c: string) => { eq: (c: string, v: string) => PromiseLike<{ data: { detail: Record<string, unknown> }[] }> } } } }).akDevDb()
  return (await db.from('kiosk_events').select('detail').eq('kind', kind)).data.map((e) => e.detail)
}, kind)

/** Only the barista's hold accepts the order, a second and a half of it. */
async function accepted(page: Page) {
  const hold = btn(page, 'Бариста: удерживайте')
  await expect(hold).toHaveText('Бариста: удерживайте')     // no seconds: the green shows how long
  await hold.click()                                       // a guest's tap accepts nothing and says whose button it is
  await expect(page.getByText('Эту кнопку нажимает бариста')).toBeVisible()
  await hold.hover()
  const from = Date.now()
  await page.mouse.down()
  await expect(btn(page, 'Бариста: держите ещё')).toBeVisible()
  await expect(page.locator('.nx-show.ok')).toBeVisible({ timeout: 20_000 })
  expect(Date.now() - from).toBeGreaterThan(1_400)
  await page.mouse.up()
  await expect(page.locator('.nx-show.at-hit')).toBeVisible({ timeout: 20_000 }) // the rider hits the mark: the tick
}

// Safari before 26 (the shop's iPad has iPadOS 18) starts a button's contents at its edge: in its own style sheet a button
// has align-items: flex-start, which Chromium has not. A picture with no text in it was 0 wide there, and the menu had no
// drinks. Here that rule is the lowest layer of the page, under all the styles of the kiosk, as the browser's own is.
test("the drinks are seen in the menu of the shop's Safari", async ({ page }) => {
  await page.addInitScript(() => new MutationObserver((_, seen) => {
    if (!document.head) return
    seen.disconnect()
    const own = document.createElement('style')
    own.textContent = '@layer safari { button { align-items: flex-start } }'
    document.head.prepend(own)
  }).observe(document, { childList: true, subtree: true }))
  await page.reload()
  await btn(page, 'Заказать').click()
  const tile = page.locator('.nx-tile').first()
  await expect(tile).toBeInViewport()
  const wide = await tile.evaluate((el) => [el.clientWidth, el.querySelector('.nx-pic')!.clientWidth])
  expect(wide[1]).toBeGreaterThan(wide[0] * 0.9)
  await expect(tile.locator('.nx-cut')).toBeVisible()
})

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
  const said = await btn(page, 'Бариста: удерживайте').evaluate(async (e) => {                   // let go too early
    const key = (type: string) => e.dispatchEvent(new KeyboardEvent(type, { key: ' ', bubbles: true })), seen = new Set<string>()
    key('keydown')
    for (const from = performance.now(); performance.now() - from < 800;) { await new Promise((ok) => setTimeout(ok, 50)); seen.add(e.textContent!) }
    key('keyup')
    return [...seen]
  })
  expect(said).toEqual(['Бариста: держите ещё'])
  await page.waitForTimeout(800)
  await expect(page.locator('.nx-show.ok')).toHaveCount(0)
  await expect(page.locator('.nx-served .ny-gift')).toBeVisible()  // 22 December: the drinks wait in a gift
  await accepted(page)
  await expect(page.getByText('Заказ принят')).toBeVisible()
  await expect(page.locator('.nx-day')).toContainText(/1 × Капучино 350 мл.*1.290/)               // the order stays readable
  await expect.poll(async () => (await orders(page)).filter((o) => !before.some((b) => b.id === o.id)).length).toBe(1)
  await expect.poll(async () => (await noted(page, 'accepted')).at(-1)?.shown_s).toBeGreaterThanOrEqual(3)   // how long the barista was waited for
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
  await btn(page, /^60 мл/).click()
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
  await btn(page, /^450 мл/).click()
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
    await btn(page, new RegExp(`^${size}`)).click()
    await page.waitForTimeout(900)
    const [name, cup] = await page.evaluate(() => ['.nx-name.now .nx-sub', '.nx-cup.now .nx-cut'].map((q) => document.querySelector(q)!.getBoundingClientRect()).map((b) => [b.top, b.bottom]))
    expect(cup[0], size).toBeGreaterThanOrEqual(name[1])
  }
})

/** The drink on the screen: its picture's lower edge, how large the studio is, and where what lies under the drink begins. */
const stood = (page: Page) => page.evaluate(() => {
  const box = (q: string) => document.querySelector(q)!.getBoundingClientRect(), pane = document.querySelector<HTMLElement>('.nx-optbox:not(.none)')
  return { low: Math.round(box('.nx-cup.now .nx-cut').bottom), scale: +(box('.nx-cup.now').width).toFixed(1), under: Math.round((pane ?? document.querySelector<HTMLElement>('.nx-add')!).getBoundingClientRect().top) }
})
async function openDrink(page: Page, id: string) {
  await page.locator(`.nx-tile[data-id="${id}"] .nx-pick`).click()
  await expect(page.locator(`.nx-cup.now img[src*="/${shotOf(id)}.webp"]`)).toBeVisible()
  await page.evaluate(() => Promise.all(document.querySelector('.nx-world')!.getAnimations({ subtree: true }).filter((a) => a.effect!.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => null))).then(() => null))
}
const back = async (page: Page) => { await page.locator('.nx-back').click(); await expect(page.locator('.nx.is-menu')).toBeVisible() }

test('all the drinks stand on one line and in one size, in the menu and on their own screens', async ({ page }) => {
  test.slow()
  await btn(page, 'Заказать').click()
  await page.waitForTimeout(900)
  const lines = await page.locator('.nx-pic').evaluateAll((all) => all.map((e) => { const p = e.getBoundingClientRect(); return (p.bottom - e.querySelector('.nx-cut')!.getBoundingClientRect().bottom) / p.height }))
  expect(lines.length).toBeGreaterThan(30)
  expect(Math.max(...lines) - Math.min(...lines)).toBeLessThan(0.005)
  // with add-ons and without: photos taken from three heights, cups on a saucer and on a leg, sets of their own
  for (const like of [['espresso', 'cappuccino', 'mocha', 'iced-latte', 'glace'], ['tea-tashkent', 'tea-orange', 'lem-cherry', 'lem-raspberry', 'shake-choc']]) {
    const seen: Awaited<ReturnType<typeof stood>>[] = []
    for (const id of like) {
      await openDrink(page, id)
      seen.push(await stood(page))
      expect(seen.at(-1)!.under - seen.at(-1)!.low, id).toBeGreaterThan(60) // the podium is seen under it
      await back(page)
    }
    expect(new Set(seen.map((s) => `${s.low} ${s.scale}`)).size, JSON.stringify(seen)).toBe(1)
  }
  await openDrink(page, 'shake-choc')                       // nothing to choose: no empty pane
  expect((await page.locator('.nx-optbox').boundingBox())!.height).toBe(0)
})

test('a tall phone: the widest drinks stay on the screen, each on one line and in one size with its like', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await btn(page, 'Заказать').click()
  for (const like of [['tea-fruit', 'iced-urbech', 'tea-orange', 'shake-choc'], ['cappuccino', 'latte', 'cocoa']]) {
    const seen: Awaited<ReturnType<typeof stood>>[] = []
    for (const id of like) {
      await openDrink(page, id)
      const [left, right] = await page.locator('.nx-cup.now img').evaluate((e: HTMLImageElement) => {
        const b = e.getBoundingClientRect(), mid = (b.left + b.right) / 2, half = (b.height * e.naturalWidth) / e.naturalHeight / 2 // the picture in its box
        return [mid - half, innerWidth - mid - half]
      })
      expect(left, id).toBeGreaterThan(3)
      expect(right, id).toBeGreaterThan(3)
      seen.push(await stood(page))
      await back(page)
    }
    expect(new Set(seen.map((s) => `${s.low} ${s.scale}`)).size, JSON.stringify(seen)).toBe(1)
  }
})

test('the owner adds syrups and a drink with no photo: rows of add-ons, a drawn cup on the same line', async ({ page }) => {
  const name = (v: string) => ({ ru: v, kk: v, en: v })
  await expect(btn(page, 'Заказать')).toBeVisible()
  for (const n of ['Ирландский крем', 'Фундук', 'Малина', 'Мята']) await change(page, 'save_modifier', { m: { group_id: 'syrup', name: name(n), price: 150, color: '#C88', available: true } })
  await change(page, 'save_product', { p: { id: null, category_id: 'shake', name: name('Новинка'), description: name('Очень длинный рассказ о напитке. '.repeat(6).trim()), badge: null, photo: null, sizes: [{ id: null, ml: 350, price: 900 }], groups: ['milk', 'syrup'] } })
  await btn(page, 'Заказать').click()
  const tile = page.locator('.nx-tile', { hasText: 'Новинка' })
  await expect(tile.locator('.nx-drawn')).toBeVisible()
  await openDrink(page, 'cappuccino')
  const syrups = page.getByRole('group', { name: 'Сироп' }).getByRole('button')
  await expect(syrups).toHaveCount(9)
  const [pane, tops] = [(await page.locator('.nx-optbody').boundingBox())!, await syrups.evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().top)))]
  expect(new Set(tops).size).toBe(2)
  for (const s of await syrups.all()) { const b = (await s.boundingBox())!; expect(b.x + b.width).toBeLessThanOrEqual(pane.x + pane.width) }
  const cup = await stood(page)
  expect(cup.under).toBeGreaterThan(cup.low)
  await back(page)
  await tile.locator('.nx-pick').click()
  await expect(page.locator('.nx-cup.now .nx-drawn')).toBeVisible()
  await expect(page.locator('.nx-cup.now .steam')).toBeHidden()
  await expect.poll(async () => (await stood(page)).low).toBe(cup.low)
  const said = page.locator('.nx-name.now .nx-sub')          // however much is written about it, the tall cup does not cover it
  await expect(said).toContainText('350 мл · Очень длинный')
  const [text, tall] = [(await said.boundingBox())!, (await page.locator('.nx-cup.now .nx-cut').boundingBox())!]
  expect(text.y + text.height).toBeLessThanOrEqual(tall.y + 2)
})

test('an order of six drinks is read whole on the ticket, before the barista takes it and after', async ({ page }) => {
  test.slow()
  await page.goto('/?theme=none#/dev-kiosk')               // at the New Year they are in a gift until then
  await btn(page, 'Заказать').click()
  for (const d of ['Эспрессо', 'Мокко', 'Раф', 'Американо', 'Капучино', 'Латте']) await page.getByRole('button', { name: `В заказ: ${d}`, exact: true }).click()
  await page.locator('.nx-tray').click()
  await page.getByRole('button', { name: 'С собой', exact: true }).click()
  await btn(page, /^Заказать/).click()
  await expect(page.locator('.nx-served img')).toHaveCount(4) // no more of them in the picture
  const places = () => page.evaluate(() => {
    const b = (e: Element) => { const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)] }, list = b(document.querySelector('.nx-ticket .nx-list')!)
    return {
      seen: [...document.querySelectorAll('.nx-ticket li')].filter((e) => { const [t, l] = b(e); return t >= list[0] && l <= list[1] }).length,
      lines: new Set([...document.querySelectorAll('.nx-served img')].map((e) => b(e)[1])).size, // the drinks above it stand on one
    }
  })
  await expect.poll(places).toEqual({ seen: 6, lines: 1 })
  await accepted(page)
  await expect.poll(places).toEqual({ seen: 6, lines: 1 })
  await page.waitForTimeout(1000)                          // and it stays so
  expect(await places()).toEqual({ seen: 6, lines: 1 })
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
  await expect(page.locator('.nx-name.now .nx-line')).toHaveText('Гляссе')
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
  const before = await noted(page, 'left')
  await page.clock.fastForward(63_000)
  await expect(page.getByRole('alertdialog')).toBeVisible()
  await page.clock.runFor(17_000)
  await expect(btn(page, 'Заказать')).toBeVisible()
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  expect(await noted(page, 'left')).toEqual(before)        // nothing was chosen
  await btn(page, 'Заказать').click()
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'В заказ: Капучино', exact: true }).click()
  await expect(page.locator('.nx-tray')).toContainText(/2.580/)
  await page.clock.fastForward(63_000)
  await expect(page.getByRole('alertdialog')).toBeVisible()
  await page.clock.runFor(17_000)
  await expect(page.locator('.nx.is-splash')).toBeVisible()
  await expect.poll(() => noted(page, 'left')).toEqual([...before, { cups: 2, total: 2580 }])   // the owner's report has them
})

// What made the taps wait on the shop's iPad: a menu drawn only when it is asked for, and a large photo that is not unpacked yet.
test('the closed menu lies drawn under the stage and takes no taps, and a drink is there at once by its small photo', async ({ page }) => {
  const sheet = page.locator('.nx-sheet'), tile = page.locator('.nx-tile', { hasText: 'Капучино' })
  await expect(sheet).toHaveClass(/under/)
  expect((await sheet.boundingBox())!.y).toBeLessThan(400)              // in its place, not below the screen
  await page.mouse.click(410, 620)                                      // on the cup, over a drink of the menu: the menu opens, no drink
  await expect(page.locator('.nx.is-menu')).toBeVisible()
  await expect(sheet).not.toHaveClass(/under/)
  // the large photo takes its time
  await page.evaluate(() => { const slow = HTMLImageElement.prototype.decode; HTMLImageElement.prototype.decode = async function () { await new Promise((r) => setTimeout(r, 1200)); return slow.call(this) } })
  await page.waitForTimeout(700)
  await tile.locator('.nx-pick').click()
  const cup = page.locator('.nx-cup.now img.nx-cut')
  await expect(cup).toHaveAttribute('src', /-s\.webp/)
  await expect(cup).not.toHaveAttribute('src', /-s\.webp/)
  await expect(sheet).toHaveClass(/under/)
  await btn(page, 'Меню').click()
  await expect(tile).toBeInViewport()
})

test('the film cannot play: the splash goes on with the drinks, and the button works', async ({ page }) => {
  await page.route('**/rolik/*.mp4', (r) => r.abort())
  await page.goto('/#/dev-kiosk')
  const cup = () => page.locator('.nx-cup.now .nx-cut').getAttribute('src')
  const seen: (string | null)[] = []
  await expect.poll(async () => { const s = await cup(); if (s !== seen.at(-1)) seen.push(s); return seen.length }, { timeout: 25_000, intervals: [300] }).toBeGreaterThanOrEqual(4)
  expect(new Set(seen.slice(0, 4)).size).toBe(4)           // three drinks, then the next one: no gap where the film would be
  await expect(page.locator('.nx-film.on')).toHaveCount(0)
  await btn(page, 'Заказать').click()
  await expect(page.locator('.nx.is-menu')).toBeVisible()
})

test('a film covers the whole screen of the iPad, and ends with the cup above the button', async ({ page }) => {
  const film = page.locator('.nx-film video')
  for (const [width, height] of [[810, 1080], [810, 992], [820, 1180]]) { // «На экран Домой», Safari with its address bar, a taller iPad
    await page.setViewportSize({ width, height })
    await expect(btn(page, 'Заказать')).toBeVisible()
    const box = (await film.boundingBox())!, button = (await btn(page, 'Заказать').boundingBox())!
    expect([box.x, box.width]).toEqual([0, width])
    expect(box.y).toBeLessThanOrEqual(0)
    expect(box.y + box.height).toBeGreaterThanOrEqual(height)
    expect(box.y + box.height * 0.07).toBeGreaterThan(0)                // the sign and the cup in the last picture of every film (films.ts)
    expect(box.y + box.height * 0.84).toBeLessThan(button.y)
  }
})

test('the owner\'s own film and photo take their turns on the splash: over the whole screen, or whole above the button', async ({ page }) => {
  test.slow()
  await expect(btn(page, 'Заказать')).toBeVisible()
  await page.evaluate(async (film) => {
    const db = (window as unknown as { akDevDb: () => Db }).akDevDb(), files = db.storage.from('splash')
    const canvas = Object.assign(document.createElement('canvas'), { width: 400, height: 300 }), g = canvas.getContext('2d')!
    g.fillStyle = '#2E7D32'
    g.fillRect(0, 0, 400, 300)
    await files.upload('own-f.mp4', new Blob([Uint8Array.from(atob(film), (c) => c.charCodeAt(0))], { type: 'video/mp4' }))
    await files.upload('own-p.webp', await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/webp')) as Blob)
    const url = (name: string) => files.getPublicUrl(name).data.publicUrl, own = [
      { id: 'own-f', kind: 'video', name: 'Ф', src: url('own-f.mp4'), pic: url('own-p.webp'), secs: 2, at: [50, 10] },
      { id: 'own-p', kind: 'photo', name: 'П', src: url('own-p.webp'), pic: url('own-p.webp'), secs: 3, at: null },
    ]
    const { error } = await db.rpc('set_splash', { p_splash: { drinks: ['raf'], films: ['own-f', 'own-p'], off: [], every: 1, own } })
    if (error) throw new Error(error.message)
    dispatchEvent(new Event('online'))
  }, readFileSync(new URL('own.mp4', import.meta.url)).toString('base64'))
  const on = page.locator('.nx-film.on'), film = on.locator('video'), photo = on.locator('img'), screen = page.viewportSize()!
  await expect(photo).toBeHidden()
  await expect(film).toBeVisible({ timeout: 25_000 })
  expect(await film.evaluate((v: HTMLVideoElement) => v.videoHeight)).toBe(320)
  expect(await film.boundingBox()).toEqual({ x: 0, y: 0, width: screen.width, height: screen.height })
  await expect(film).toHaveCSS('object-fit', 'cover')
  await expect(film).toHaveCSS('object-position', '50% 10%')
  await expect(page.locator('.nx:has(.nx-film.on) .ny-frost')).toHaveCSS('opacity', '0')        // no frost of the New Year over it
  await expect(photo).toBeVisible({ timeout: 25_000 })
  await expect(film).toBeHidden()                                                               // its last picture would stand around the photo
  await expect(photo).toHaveCSS('object-fit', 'contain')
  const box = (await photo.boundingBox())!, button = (await btn(page, 'Заказать').boundingBox())!
  expect([box.x, box.y, box.width]).toEqual([0, 0, screen.width])
  expect(box.y + box.height).toBeLessThan(button.y)
  await expect(on).toHaveCount(0, { timeout: 8_000 })                                           // its three seconds are over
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
  const cups = () => page.evaluate(() => [...document.querySelectorAll('.nx-cup')].map((c) => { const r = c.getBoundingClientRect(); return { id: /cut\/(.*?)(-s)?\.webp/.exec(c.querySelector('img')!.src)![1], x: Math.round(r.left + r.width / 2) } }).sort((a, b) => a.x - b.x))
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
  await btn(page, /^450 мл/).click()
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
  await expect(btn(page, /^450 мл/)).toHaveAttribute('aria-pressed', 'true')
})

// The bumble and the matcha used to change to a photo from above on a tap, and it read as a swapped picture.
test('a tap on the cup of a drink changes nothing on it', async ({ page }) => {
  await btn(page, 'Заказать').click()
  await page.locator('.nx-pick', { hasText: 'Бамбл кофе' }).click()
  const cup = page.locator('.nx-cup.now'), img = cup.locator('.nx-cut')
  await expect(img).toBeVisible()
  await expect(page.locator('.nx-cup.side .nx-cut')).toHaveCount(2)   // the menu is down, the stage takes taps
  const steady = async () => {   // one sharp picture, for as long as the change took to come
    for (let i = 0; i < 12; i++) {
      expect(await cup.evaluate((c) => [...c.querySelectorAll('.nx-size img, .nx-size canvas')].map((x) => `${x.tagName} ${getComputedStyle(x).visibility}`))).toEqual(['IMG visible'])
      await page.waitForTimeout(150)
    }
  }
  await steady()
  const box = (await page.locator('.nx-stage').boundingBox())!
  await page.mouse.click(box.width / 2, box.y + box.height * 0.5)
  await steady()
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

/** The logo held on the splash, then the PIN of the fake database. */
async function openCrew(page: Page) {
  const logo = page.locator('.nx-logo img')
  // on the way back to the splash the logo still travels: press it where it stops
  await logo.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)).then(() => null))
  const at = (await logo.boundingBox())!
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
  await page.mouse.down()
  await expect(page.locator('.nx-crew .pin')).toBeVisible()
  await page.mouse.up()
  for (const d of '4321') await page.getByRole('button', { name: d, exact: true }).click()
  await page.getByRole('button', { name: 'Войти', exact: true }).click()
  await expect(page.locator('.nx-crew .ord')).toBeVisible()
}

test('the barista finds an order its guest closed, and takes it', async ({ page }) => {
  test.slow()
  await btn(page, 'Заказать').click()
  const before = await orders(page)
  await page.getByRole('button', { name: 'В заказ: Эспрессо', exact: true }).click()
  await page.locator('.nx-tray').click()
  await page.getByRole('button', { name: 'Здесь', exact: true }).click()
  await btn(page, /^Заказать/).click()
  await btn(page, 'Новый заказ').click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Начать заново' }).click()
  await expect(page.locator('.nx.is-splash')).toBeVisible()

  await openCrew(page)
  await page.locator('.cr-wait .cr-row', { hasText: 'Эспрессо' }).click()
  await page.getByRole('button', { name: 'Принять', exact: true }).click()
  await expect(page.locator('.ord-when')).toContainText('принят')
  await expect.poll(async () => (await orders(page)).length).toBe(before.length + 1)
  await btn(page, 'Все заказы').click()
  await expect(page.locator('.cr-wait')).toHaveCount(0)
  await expect(page.locator('.cr-sums')).toContainText('650')

  // sold out: the guest cannot order it any more
  await page.getByRole('button', { name: 'Позиции', exact: true }).click()
  const espresso = page.locator('.cr-good', { hasText: 'Эспрессо' }).first()
  await expect(espresso.locator('.cr-sold')).toHaveText('1')
  await espresso.click()
  await expect(espresso).toHaveAttribute('aria-checked', 'false')
  await page.getByRole('button', { name: 'Выйти', exact: true }).click()
  await btn(page, 'Заказать').click()
  await expect(page.getByRole('button', { name: 'В заказ: Эспрессо', exact: true })).toHaveCount(0)
})

test('an order the owner cancels in the admin leaves the sums of the barista\'s screen, and comes back when it is put back', async ({ page }) => {
  await page.goto('/?day#/dev-kiosk')
  await openCrew(page)
  const sums = page.locator('.cr-sums'), row = page.locator('.cr-row', { hasText: 'Оля' })
  await expect(row).toContainText('принят')
  const was = await sums.innerText()
  await page.getByRole('button', { name: 'Выйти', exact: true }).click()
  const id = (await orders(page)).find((o) => o.name === 'Оля')!.id
  await change(page, 'cancel_order', { p_id: id, p_cancel: true, p_reason: 'mistake' })
  await openCrew(page)
  await expect(row).toContainText('отменён')
  await expect(sums).not.toHaveText(was)
  await change(page, 'cancel_order', { p_id: id, p_cancel: false }) // while the screen is open
  await expect(row).toContainText('принят')
  expect(await sums.innerText()).toBe(was)
})

test('every drink stands whole in the round pictures of the barista\'s screen', async ({ page }) => {
  await openCrew(page)
  await page.getByRole('button', { name: 'Позиции', exact: true }).click()
  await expect(page.locator('.cr-good .nx-cut').first()).toBeVisible()
  const out = await page.locator('.cr-good').evaluateAll((rows) => rows.flatMap((row) => {
    const dot = row.querySelector('.nx-dot')?.getBoundingClientRect(), cup = row.querySelector('.nx-cut')?.getBoundingClientRect()
    if (!dot || !cup) return []
    return cup.left < dot.left || cup.right > dot.right || cup.top < dot.top || cup.bottom > dot.bottom ? [row.querySelector('b')!.textContent] : []
  }))
  expect(out).toEqual([])
})

test('a tap on the logo opens the menu like the rest of the splash, never the PIN', async ({ page }) => {
  await page.locator('.nx-logo img').click()
  await expect(page.locator('.nx.is-menu')).toBeVisible()
  await page.locator('.nx-logo img').click({ delay: 400 })
  await expect(page.locator('.nx-crew')).toHaveCount(0)
})

test('the barista closes the kiosk: the splash says so and takes no order', async ({ page }) => {
  await openCrew(page)
  await page.getByRole('button', { name: 'Режим работы', exact: true }).click()
  await page.getByRole('button', { name: 'Закрыть сейчас', exact: true }).click()
  await page.waitForTimeout(400)                           // a double tap is not a «yes»
  await page.getByRole('button', { name: 'Да, закрыть', exact: true }).click()
  await expect(page.locator('.sh-now')).toHaveText('Сейчас закрыто')
  await expect(page.locator('.sh-now')).toBeFocused()      // the button pressed is gone: what it led to is read out
  await page.getByRole('button', { name: 'Выйти', exact: true }).click()
  await expect(page.locator('.nx-shut')).toContainText('Мы закрыты')
  await page.locator('.nx-shut').click()
  await expect(page.locator('.nx.is-splash')).toBeVisible()
})

test('the barista sees today’s hours, closes later, and puts the usual closing back', async ({ page }) => {
  await openCrew(page)
  await page.getByRole('button', { name: 'Режим работы', exact: true }).click()
  const day = page.locator('.sh-line'), sooner = page.getByRole('button', { name: 'На полчаса раньше', exact: true })
  await expect(day).toContainText(/08:00.*сейчас 12:0\d.*24:00/)
  await expect(page.getByRole('button', { name: 'Закрыть в 01:00', exact: true })).toBeVisible()
  await expect(page.locator('.sh-how')).toContainText('Удерживайте кнопку 1,5 секунды')
  await sooner.click()
  await expect(sooner).toBeDisabled()                      // nothing to choose before the usual closing: it would do nothing
  await page.getByRole('button', { name: 'Закрыть в 00:30', exact: true }).click()
  await expect(day).toContainText(/08:00.*00:30/)
  await page.getByRole('button', { name: 'Как обычно, в 24:00', exact: true }).click()
  await expect(day).toContainText(/08:00.*24:00/)
})

test('a kiosk with no hours set yet: the barista closes it, and it waits for them; a slow save says so', async ({ page }) => {
  await expect(btn(page, 'Заказать')).toBeVisible()        // the kiosk is up, and its database with it
  await page.evaluate(async () => {
    const db = (window as unknown as { akDevDb: () => { rpc: (...a: unknown[]) => PromiseLike<unknown> } }).akDevDb(), rpc = db.rpc
    await rpc.call(db, 'set_hours', { p_hours: { days: Array(7).fill({ mode: '24h', from: 0, to: 0 }) } })
    db.rpc = (...a) => new Promise((ok) => setTimeout(ok, 1500)).then(() => rpc.apply(db, a))
    dispatchEvent(new Event('online'))                     // read the menu again
  })
  await openCrew(page)
  await page.getByRole('button', { name: 'Режим работы', exact: true }).click()
  await expect(page.getByText('Открыт круглосуточно')).toBeVisible()
  await page.getByRole('button', { name: 'Закрыть сейчас', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveText('Киоск будет закрыт, пока вы сами его не откроете. Закрыть?')
  await page.waitForTimeout(400)
  await page.getByRole('button', { name: 'Да, закрыть', exact: true }).click()
  await expect(page.locator('.stf-msg')).toHaveText('Сохраняю…')
  await expect(page.locator('.stf-msg')).toHaveText('Киоск закрыт')
  await expect(page.getByText('Закрыт, пока вы не откроете')).toBeVisible()
  await page.getByRole('button', { name: 'Открыть снова', exact: true }).click()
  await expect(page.locator('.sh-now')).toHaveText('Сейчас открыто')
})

test('the barista walked away: their screen closes by itself', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })     // no drawing loop: the fake clock would run its every frame
  await page.clock.install()
  await page.reload()
  await openCrew(page)
  await page.clock.fastForward(63_000)
  await expect(page.getByRole('alertdialog')).toContainText('экран бариста закроется')
  await page.clock.runFor(17_000)
  await expect(page.locator('.nx-crew')).toHaveCount(0)
  await expect(btn(page, 'Заказать')).toBeVisible()
})

/** The shop's clock goes on to this moment in Almaty, and the kiosk looks at it. */
const clock = (page: Page, hm: string) => page.evaluate((hm) => {
  localStorage.setItem('ak.dev.v1', JSON.stringify({ off: [], now: new Date(`2026-12-22T${hm}:00+05:00`).toISOString() }))
  dispatchEvent(new Event('online'))
}, hm)
const EVENING = { on: true, pct: 20, mode: 'schedule', days: [0, 1, 2, 3, 4, 5, 6], from: 1200, to: 1320 }
const cappuccino = (page: Page) => page.locator('.nx-tile[data-id=cappuccino]')

test('the evening discount begins while the guest is choosing: their cups get cheaper, and the barista reads both prices', async ({ page }) => {
  test.slow()
  await clock(page, '19:58')
  await page.reload()
  await expect(btn(page, 'Заказать')).toBeVisible()
  await change(page, 'set_shop_discount', { p_rule: EVENING })
  await btn(page, 'Заказать').click()
  await expect(cappuccino(page).locator('.nx-tprice')).toHaveText('1 290 ₸')
  await expect(page.locator('.nx-sale')).toHaveCount(0)
  await cappuccino(page).locator('.nx-plus').click()
  await expect(page.locator('.nx-tray')).toContainText('1 290 ₸')
  await clock(page, '20:01')
  await expect(page.locator('.nx-tray')).toContainText('1 030 ₸')
  await page.locator('.nx-tray').click()
  await expect(page.locator('.nx-sum')).toHaveText('1 030 ₸1 290 ₸')
  await expect(btn(page, /^Заказать/)).toContainText('Вы экономите 260 ₸')
  await page.getByRole('button', { name: 'С собой', exact: true }).click()
  await btn(page, /^Заказать/).click()
  await expect(page.locator('.nx-list')).toContainText('1 290 → 1 030 ₸ · скидка 20%')   // what the barista types into the till
  await expect(page.locator('.nx-pay b')).toHaveText('1 290 ₸1 030 ₸')
  await accepted(page)
  await expect.poll(async () => (await orders(page)).map((o) => o.total)).toContain(1030)
  expect(await noted(page, 'price_changed')).toEqual([])                                 // the database counts the same
})

test('the discount ends while the guest is choosing: the prices they came to hold for them, not for the next guest', async ({ page }) => {
  test.slow()
  await clock(page, '21:58')
  await page.reload()
  await expect(btn(page, 'Заказать')).toBeVisible()
  await change(page, 'set_shop_discount', { p_rule: EVENING })
  await btn(page, 'Заказать').click()
  await expect(page.locator('.nx-sale')).toHaveText('Сейчас на все напитки −20%')
  await clock(page, '22:03')
  await cappuccino(page).locator('.nx-pick').click()
  await expect(page.locator('.nx-add')).toHaveText('В заказ1 290 ₸1 030 ₸')
  await page.locator('.nx-add').click()
  await page.locator('.nx-tray').click()
  await page.getByRole('button', { name: 'Здесь', exact: true }).click()
  await btn(page, /^Заказать/).click()
  await accepted(page)
  await expect.poll(async () => (await orders(page)).map((o) => o.total)).toContain(1030)
  expect(await noted(page, 'price_changed')).toEqual([])
  await btn(page, 'Понятно').click()
  await btn(page, 'Заказать').click()
  await expect(cappuccino(page).locator('.nx-tprice')).toHaveText('1 290 ₸')
  await expect(page.locator('.nx-sale')).toHaveCount(0)
})

test('the New Year theme goes with the owner\'s switch, never in the middle of an order', async ({ page }) => {
  const kiosk = page.locator('.nx'), rule = { on: false, from: '12-15', to: '01-14' }
  await expect(kiosk).toHaveClass(/ ny /)                                      // 22 December
  await btn(page, 'Заказать').click()
  await page.locator('.nx-pick', { hasText: 'Капучино' }).click()
  await btn(page, /^В заказ 1/).click()
  await expect(page.locator('.nx-tray b')).toHaveText(/1\s290/)                // the order has it while the gift still flies
  await expect(page.locator('.nx-wrap')).toHaveCount(0)
  await change(page, 'set_theme', { p_theme: 'newyear', p_rule: rule })
  await page.locator('.nx-tray').click()
  await expect(page.locator('.nx-page.is-order, .nx-lines')).toBeVisible()
  await expect(kiosk).toHaveClass(/ ny /)                                      // this guest keeps the tree
  await btn(page, 'Меню').click()
  await page.locator('.nx-grab').click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Начать заново' }).click()
  await expect(kiosk).toHaveClass(/is-splash/)
  await expect(kiosk).not.toHaveClass(/ ny /)
  expect(await page.locator('[class*="ny-"]').count()).toBe(0)                 // nothing of it is left in the ordinary look
  await change(page, 'set_theme', { p_theme: 'newyear', p_rule: { ...rule, on: true } })
  await expect(kiosk).toHaveClass(/ ny /)
})

test('the New Year studio is one for all the drinks: a swipe brings no picture of it anew, and the podium is the next drink\'s', async ({ page }) => {
  const seen = () => page.locator('.ny-studio').evaluateAll((all) => all.filter((e) => getComputedStyle(e).opacity === '1').map((e) => (e as HTMLElement).dataset.pose))
  const swipe = async () => {
    await page.mouse.move(640, 400)
    await page.mouse.down()
    await page.mouse.move(200, 400, { steps: 6 })
    await page.mouse.up()
  }
  await btn(page, 'Заказать').click()
  await page.locator('.nx-pick', { hasText: 'Эспрессо' }).first().click()
  await expect.poll(seen).toEqual(['high'])
  await expect(page.locator('.ny-ring.high svg')).toBeAttached()
  await expect(page.locator('.nx-cup.side')).toHaveCount(2)                    // the menu has gone down, and a finger meets the drink
  await page.locator('.ny-studio').evaluateAll((all) => all.forEach((e) => e.setAttribute('data-first', '')))
  await swipe()
  await expect(page.locator('.nx-name.now')).toContainText('Американо')
  await expect.poll(seen).toEqual(['mid'])
  await page.waitForTimeout(600)
  await swipe()
  await expect(page.locator('.nx-name.now')).toContainText('Капучино')
  await expect.poll(seen).toEqual(['mid'])
  await expect(page.locator('.ny-studio[data-first]')).toHaveCount(3)
  await expect(page.locator('.nx-set img')).toHaveCount(0)
})

test('Nauryz: in its days the kiosk stands in a yurt, one for all the drinks, and the order waits in a chest', async ({ page }) => {
  const kiosk = page.locator('.nx'), seen = () => page.locator('.nz-yurt').evaluateAll((all) => all.filter((e) => getComputedStyle(e).opacity === '1').map((e) => (e as HTMLElement).dataset.pose))
  await page.evaluate(() => localStorage.setItem('ak.dev.v1', JSON.stringify({ off: [], now: '2027-03-21T07:00:00.000Z' })))
  await page.reload()
  await expect(kiosk).toHaveClass(/ nz /)
  await expect(page.locator('.nz-hangings img')).toHaveCount(2)
  await btn(page, 'Заказать').click()
  await expect(page.locator('.nz-edge')).toBeVisible()
  await page.locator('.nx-pick', { hasText: 'Эспрессо' }).first().click()
  await expect.poll(seen).toEqual(['high'])
  await expect(page.locator('.nx-cup.side')).toHaveCount(2)
  await page.mouse.move(640, 400)
  await page.mouse.down()
  await page.mouse.move(200, 400, { steps: 6 })
  await page.mouse.up()
  await expect(page.locator('.nx-name.now')).toContainText('Американо')
  await expect.poll(seen).toEqual(['mid'])
  await expect(page.locator('.nx-set')).toHaveCount(0)                         // nothing is drawn under the yurt
  await btn(page, /^В заказ 1/).click()
  await expect(page.locator('.nx-wrap img[src*="chest-lid"]')).toBeAttached()
  await expect(page.locator('.nx-wrap')).toHaveCount(0)
  await page.locator('.nx-tray').click()
  await btn(page, 'Здесь').click()
  await btn(page, /^Заказать/).click()
  await expect(page.locator('.nx-served .nz-chest')).toBeVisible()
  await accepted(page)
  await expect(page.locator('.nx-wish')).toHaveText('С праздником Наурыз!')
  expect(await page.locator('[class*="ny-"]').count()).toBe(0)                 // nothing of the New Year
})

test('a drink with no photo goes into the gift too', async ({ page }) => {
  const name = (v: string) => ({ ru: v, kk: v, en: v }), errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await expect(btn(page, 'Заказать')).toBeVisible()
  await change(page, 'save_product', { p: { id: null, category_id: 'coffee', name: name('Новинка'), description: name('Новый'), badge: null, photo: null, sizes: [{ id: null, ml: 350, price: 900 }], groups: [] } })
  await btn(page, 'Заказать').click()
  await btn(page, /: Новинка$/).click()
  await expect(page.locator('.nx-wrap svg.cup')).toBeAttached()                // a drawing, in the box
  await expect(page.locator('.nx-tray b')).toHaveText(/900/)
  await expect(page.locator('.nx-wrap')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('fewer movements asked for: the New Year look stands still, and the drinks are not hidden in the gift', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await btn(page, 'Заказать').click()
  await btn(page, /: Капучино$/).click()
  await expect(page.locator('.nx-wrap')).toHaveCount(0)
  await page.locator('.nx-tray').click()
  await btn(page, 'Здесь').click()
  await btn(page, /^Заказать/).click()
  await expect(page.locator('.nx-served img').first()).toBeVisible()
  await expect(page.locator('.ny-gift')).toBeHidden()
})
