// The owner's admin (#/dev-admin) and what the new kiosk makes of it. Both run on one in-memory fake DB, which lives as long as the
// page, so the kiosk is opened by a hash change and never by a reload.
import { expect, test, type Page } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ak.dev.v1', JSON.stringify({ off: [], now: '2026-12-22T07:00:00.000Z' }))) // a Tuesday noon in Almaty
  await page.goto('/#/dev-admin')
})
const section = (page: Page, name: string) => page.getByRole('navigation', { name: 'Разделы' }).getByRole('button', { name, exact: true }).click()
const addons = async (page: Page) => { await section(page, 'Меню'); await page.getByRole('button', { name: 'Добавки', exact: true }).click() }
const toKiosk = (page: Page) => page.evaluate(() => { history.replaceState(null, '', '/#/dev-kiosk'); dispatchEvent(new HashChangeEvent('hashchange')) })

test('the admin opens on the orders of the day, as the barista sees them, with those nobody took', async ({ page }) => {
  const sections = page.getByRole('navigation', { name: 'Разделы' }).getByRole('button')
  await expect(sections).toHaveText(['Заказы', 'Отчёт', 'Меню', 'Заставка', 'Настройки'])
  await expect(sections.first()).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('.cr-sums dd')).toHaveText(['6', '14', '19 590 ₸'])
  await expect(page.getByText('iPad на связи')).toBeVisible()
  const lost = page.getByRole('region', { name: 'Не приняты' })
  await expect(lost.getByRole('heading')).toHaveText('Не приняты: 1 на 1 390 ₸')
  await expect(lost.locator('.cr-row')).toContainText('№ 8')
  await expect(lost.locator('.cr-row')).toContainText('Айс латте')
  const rows = page.getByRole('region', { name: 'Принятые заказы' }).locator('.cr-row')
  await expect(rows).toHaveCount(7)                        // the cancelled one too, though no number above counts it
  await expect(rows.first()).toContainText('№ 7 · Ерлан')
  await expect(rows.first()).toContainText('Американо 350 мл, Латте 350 мл + Карамель, Лимонад Малиновый 450 мл')
  await expect(rows.first()).toContainText('11:39 · с собой')
  await page.getByRole('button', { name: 'Вчера', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Вчера' })).toBeVisible()
  await expect(lost).toHaveCount(0)
  await expect(rows.first()).toBeVisible()
})

test('an order opens as the barista\'s ticket; cancelled with a reason it leaves the numbers, put back it counts again', async ({ page }) => {
  const count = page.locator('.cr-sums dd').first(), row = page.locator('.cr-row', { hasText: '№ 5 · Тимур' }), ticket = page.getByRole('dialog')
  const button = (name: string) => ticket.getByRole('button', { name, exact: true })
  await row.click()
  await expect(ticket.locator('.receipt')).toContainText('2× Капучино 450 мл')
  await expect(ticket.locator('.receipt')).toContainText('+ Кокосовое молоко')
  await expect(ticket.locator('.receipt')).toContainText('без сахара')
  await button('Отменить заказ').click()
  await button('Не отменять').click()
  await button('Отменить заказ').click()
  await button('Закончился напиток').click()
  await expect(button('Вернуть заказ')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(ticket).toHaveCount(0)
  await expect(row).toBeFocused()
  await expect(count).toHaveText('5')
  await expect(row).toContainText('отменён')
  await expect(row).toContainText('закончился напиток')
  await row.click()
  await button('Вернуть заказ').click()
  await expect(button('Отменить заказ')).toBeVisible()
  await button('Закрыть').click()
  await expect(count).toHaveText('6')
})

test('an iPad not heard of while the shop is open is said first of all', async ({ page }) => {
  await page.evaluate(async (fakeDb) => {
    const db = (await import(fakeDb)).devDb(), from = db.from
    const row = { id: 'kiosk-1', last_seen: '2026-12-22T05:20:00.000Z', pending: 2 }   // 10:20
    db.from = (t: string) => (t === 'devices' ? { select: () => ({ order: () => ({ limit: () => Promise.resolve({ data: [row], error: null }) }) }) } : from.call(db, t))
  }, '/src/dev/fakeDb.ts')
  await section(page, 'Меню')
  await section(page, 'Заказы')
  const note = page.getByRole('note').filter({ hasText: 'iPad не на связи с 10:20' })
  await expect(note).toContainText('Не отправлено с iPad: 2')
})

test('the sections stand in the head at every size, whole, and stay in reach down the page', async ({ page }) => {
  for (const [width, height] of [[320, 640], [390, 664], [820, 1180], [1440, 900]]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => scrollTo(0, 0))
    const nav = page.getByRole('navigation', { name: 'Разделы' }), size = `${width} px`
    await expect(page.locator('.cr-row').first()).toBeVisible()
    expect((await nav.boundingBox())!.y, size).toBeLessThan(140)
    expect(await nav.getByRole('button').evaluateAll((all) => all.filter((b) => b.scrollWidth > b.clientWidth).map((b) => b.textContent)), size).toEqual([])
    await page.evaluate(() => scrollTo(0, 500))
    await expect.poll(async () => (await nav.boundingBox())!.y, size).toBeLessThan(20)
    expect((await nav.boundingBox())!.y, size).toBeGreaterThanOrEqual(0)
  }
})

test('a photo of a drink loses its background, and the drink stands in the new kiosk', async ({ page }) => {
  test.slow()   // the network that cuts it out takes seconds, more on a slow machine
  await section(page, 'Меню')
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
  for (const d of ['Айс латте', 'Ягодная мишень', 'Шоколадный', 'Зелёная стрела', 'Пломбир', 'Клубничный', 'Банановый']) await page.getByRole('button', { name: `Убрать с заставки: ${d}` }).click()
  await expect(drinks.locator('.a-name')).toHaveText(['Капучино'])
  await page.getByRole('button', { name: 'Изменить фото: Капучино' }).click()               // the drink's own panel; what was chosen here stays
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Капучино' })).toBeVisible()
  await page.keyboard.press('Escape')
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

test('the owner puts his own video and photo on the splash, and the kiosk shows them as he set them', async ({ page }) => {
  test.slow()
  await section(page, 'Заставка')
  const films = page.locator('.a-sort').nth(1), panel = page.getByRole('dialog')
  const pick = async (file: string) => {
    await page.getByRole('button', { name: 'Добавить видео или фото' }).click()
    await panel.locator('input[type=file]').setInputFiles(file)
  }
  await pick('e2e/own.mp4')
  await expect(panel.locator('.a-shot video')).toBeVisible()
  await expect(panel).toContainText('Длится 2 секунды')
  await panel.getByRole('slider', { name: 'Какая часть видна' }).fill('10')                    // it is higher than the iPad's screen
  await panel.getByLabel('Название').fill('Новый год')
  await panel.getByRole('button', { name: 'Добавить', exact: true }).click()
  await pick('src/next/rolik/kadry/puta.webp')
  await expect(panel.getByLabel('Название')).toHaveValue('Моё фото')
  await panel.getByRole('button', { name: 'Целиком' }).click()
  for (let i = 0; i < 3; i++) await panel.getByRole('button', { name: 'Меньше секунд' }).click()
  await expect(panel).toContainText('3 секунды')
  await panel.getByRole('button', { name: 'Добавить', exact: true }).click()

  await expect(films.locator('.a-name').nth(0)).toContainText('Моё фото')                      // a new one goes first
  await expect(films.locator('.a-name').nth(1)).toContainText('Новый год')
  await expect(films.locator('li').nth(1)).toContainText('Ваше видео · 2 с')
  await expect(films.locator('li')).toHaveCount(13)
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Чаще', exact: true }).click()
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(page.getByText('Заставка сохранена')).toBeVisible()
  await expect(films.locator('.a-name').nth(1)).toContainText('Новый год')
  await page.getByRole('button', { name: 'Журнал' }).click()
  await expect(page.locator('.a-log li').first()).toContainText('добавили видео «Новый год», фото «Моё фото»')
  await page.keyboard.press('Escape')

  await toKiosk(page)
  const on = page.locator('.nx-film.on')
  await expect(on.locator('img')).toHaveCSS('object-fit', 'contain', { timeout: 25_000 })
  await expect(on.locator('video')).toHaveCSS('object-position', '50% 10%', { timeout: 25_000 })
  await expect(on.locator('video')).toHaveCSS('object-fit', 'cover')
})

test('a file the iPad cannot show is refused with a reason, and what was added can be changed and taken away', async ({ page }) => {
  await section(page, 'Заставка')
  const films = page.locator('.a-sort').nth(1), panel = page.getByRole('dialog'), first = films.locator('li').first()
  await page.getByRole('button', { name: 'Добавить видео или фото' }).click()
  await panel.locator('input[type=file]').setInputFiles('README.md')
  await expect(panel.getByRole('alert')).toContainText('Подойдёт видео MP4 или MOV')
  await expect(panel.getByRole('button', { name: 'Добавить', exact: true })).toBeDisabled()
  await panel.locator('input[type=file]').setInputFiles('e2e/own.mp4')
  await expect(panel.locator('.a-shot video')).toBeVisible()
  await expect(panel.getByRole('alert')).toBeHidden()
  await panel.getByRole('button', { name: 'Добавить', exact: true }).click()
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(page.getByText('Заставка сохранена')).toBeVisible()

  await page.getByRole('button', { name: 'Изменить: Моё видео' }).click()
  await panel.getByLabel('Название').fill('Наурыз')
  await panel.locator('input[type=file]').setInputFiles('src/next/rolik/kadry/puta.webp')       // the file goes, its place and name stay
  await expect(panel.locator('.a-shot img')).toBeVisible()
  await panel.getByRole('button', { name: 'Готово', exact: true }).click()
  await expect(first).toContainText('Наурыз')
  await expect(first).toContainText('Ваше фото · 6 с')
  await page.getByRole('region', { name: 'Изменения заставки' }).getByRole('button', { name: 'Отменить' }).click()
  await expect(first).toContainText('Моё видео')

  await page.getByRole('button', { name: 'Изменить: Моё видео' }).click()
  await panel.getByRole('button', { name: 'Удалить' }).click()
  await expect(films.locator('li')).toHaveCount(11)
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(page.getByText('Заставка сохранена')).toBeVisible()
  await expect(films.locator('li')).toHaveCount(11)
})

test('the widest cup is whole in every small picture of it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 })
  // the room beside the drink, in its frame's width: below 0 the edge cuts it off
  const room = async (frame: string) => {
    await expect(page.locator(`${frame} .nx-cut`).first()).toBeVisible()
    return page.locator(frame).evaluateAll((all) => Math.min(...all.map((f) => {
      const a = f.getBoundingClientRect(), b = f.querySelector('.nx-cut')!.getBoundingClientRect()
      return Math.min(b.left - a.left, a.right - b.right) / a.width
    })))
  }
  await section(page, 'Меню')
  expect(await room('.a-row .nx-dot')).toBeGreaterThan(0)   // the barista's round picture: the handle is at its widest
  await page.getByRole('button', { name: 'Изменить: Латте', exact: true }).click()
  expect(await room('.a-photo-tile .nx-pic')).toBeGreaterThan(0.05)
  await page.keyboard.press('Escape')
  await section(page, 'Заставка')
  await page.getByRole('button', { name: 'Выбрать напитки' }).click()
  expect(await room('.a-pick .nx-face')).toBeGreaterThan(0.05)
  await page.getByRole('dialog').getByRole('button', { name: 'Фруктовый', exact: true }).click()
  await page.getByRole('button', { name: 'Готово' }).click()
  expect(await room('.a-strip .nx-face')).toBeGreaterThan(0.05)
})

test('a description longer than the kiosk shows says so', async ({ page }) => {
  await section(page, 'Меню')
  await page.getByRole('button', { name: 'Изменить: Латте', exact: true }).click()
  const text = page.getByLabel('Описание'), warned = page.getByText('Гость увидит только начало')
  await text.fill('а'.repeat(140))
  await expect(warned).toHaveCount(0)
  await text.fill('а'.repeat(141))
  await expect(warned).toContainText('а здесь 141')
  await page.getByRole('button', { name: 'English', exact: true }).click()   // each language is its own text
  await expect(warned).toHaveCount(0)
})

test('the report: a day, a week, and every drink of the menu by what was sold', async ({ page }) => {
  await section(page, 'Отчёт')
  const orders = page.locator('.a-tiles .a-tile').filter({ hasText: 'Заказов' }).locator('.a-tile-val')
  await expect(orders).toHaveText('6')
  await expect(page.locator('.a-tiles .a-tile').first()).toContainText('14 напитковс собой: 3')
  await expect(page.getByText('Не приняты на экране: 1 на 1 390 ₸')).toBeVisible()
  await expect(page.locator('.a-tiles .a-tile').filter({ hasText: 'Ждут бариста' })).toContainText('24 сдольше всего 45 с')
  await expect(page.getByText('Собрали заказ и ушли: 1 на 2 580 ₸')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Добавки' }).getByRole('listitem').first()).toContainText('Кокосовое2 чашки1 380 ₸')
  await page.getByRole('button', { name: '7 дней' }).click()
  await expect(page.getByText('По дням')).toBeVisible()
  await expect.poll(async () => +(await orders.innerText())).toBeGreaterThan(30)
  const drinks = page.getByRole('region', { name: 'Что берут' }).getByRole('listitem')
  await expect(drinks).toHaveCount(5)
  await page.getByRole('button', { name: 'Все напитки' }).click()
  expect(await drinks.count()).toBeGreaterThan(30)
  await expect(drinks.last()).toContainText('ни разу')
})

test('the menu is the barista\'s cards, two in a row on an iPad, and the add-ons stand after the drinks', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 })
  await section(page, 'Меню')
  await expect(page.locator('.a-row').first()).toBeVisible()
  const [a, b, c] = await page.locator('.a-row').evaluateAll((all) => all.slice(0, 3).map((x) => x.getBoundingClientRect().toJSON() as DOMRect))
  expect(b.top).toBe(a.top)
  expect(b.left).toBeGreaterThan(a.right)
  expect(c.top).toBeGreaterThan(a.bottom)
  const milk = page.getByRole('heading', { name: 'Добавки · Молоко' }), where = page.getByRole('navigation', { name: 'Категории' })
  await expect(milk).toBeAttached()
  await expect(milk).not.toBeInViewport()
  await expect(where.getByRole('button', { name: 'Кофе', exact: true })).toHaveAttribute('aria-current', 'true')
  await where.getByRole('button', { name: 'Добавки', exact: true }).click()
  await expect(milk).toBeInViewport()
  await expect(where.locator('[aria-current]')).toHaveText('Добавки')
  await expect.poll(async () => (await milk.boundingBox())!.y - (await where.boundingBox())!.y - (await where.boundingBox())!.height).toBeGreaterThan(0)   // not under the row
})

test('what has run out is found and put back in one place, a drink or an add-on', async ({ page }) => {
  await section(page, 'Меню')
  const drinks = page.locator('.a-row'), mods = page.locator('.a-mrow'), find = page.getByRole('searchbox', { name: 'Найти напиток или добавку' })
  await find.fill('овсян')
  await expect(mods).toHaveCount(1)
  await expect(drinks).toHaveCount(0)
  await page.getByRole('switch', { name: 'Овсяное: в наличии' }).click()
  await expect(mods).toContainText('Сегодня нет')
  await find.fill('')
  await page.getByRole('switch', { name: 'Капучино: в наличии' }).click()
  await expect(drinks.filter({ hasText: 'Капучино' })).toContainText('Сегодня нет')
  await page.getByRole('button', { name: 'Сегодня нет 2', exact: true }).click()
  await expect(drinks).toHaveCount(1)
  await expect(mods).toHaveCount(1)
  await page.getByRole('switch', { name: 'Овсяное: сегодня нет' }).click()
  await expect(mods).toHaveCount(0)
})

test('the drinks stand on the kiosk in the order the owner put them', async ({ page }) => {
  await section(page, 'Меню')
  await page.getByRole('searchbox', { name: 'Найти напиток' }).fill('матча')
  await expect(page.locator('.a-row')).toHaveCount(2)
  await page.getByRole('button', { name: 'Порядок', exact: true }).click()
  await page.getByRole('button', { name: /^Переставить: Эспрессо/ }).first().press('ArrowDown')
  await expect(page.locator('.a-sort').first().locator('.a-name').first()).toHaveText('Американо')
  await toKiosk(page)
  await page.getByRole('button', { name: 'Заказать' }).click()
  await expect(page.locator('.nx-pick').first()).toContainText('Американо')
})

test('an arrow pressed three times in a row moves a drink three places, though each is saved in its turn', async ({ page }) => {
  await section(page, 'Меню')
  await page.getByRole('button', { name: 'Порядок', exact: true }).click()
  await page.getByRole('button', { name: /^Переставить: Эспрессо/ }).first().focus()
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown')
  await expect(page.locator('.a-sort').first().locator('.a-name').nth(3)).toHaveText('Эспрессо')
  await expect(page.getByText('Эспрессо: 4-е место')).toBeVisible()
  await toKiosk(page)
  await page.getByRole('button', { name: 'Заказать' }).click()
  await expect(page.locator('.nx-pick').nth(3)).toContainText('Эспрессо')
})

test('a move the server refused takes back those made on top of it, and the next one goes from there', async ({ page }) => {
  await section(page, 'Меню')
  await page.getByRole('button', { name: 'Порядок', exact: true }).click()
  await page.evaluate(async (fakeDb) => {
    const db = (await import(fakeDb)).devDb(), rpc = db.rpc
    let n = 0
    db.rpc = (fn: string, args: unknown) => (fn === 'move_product' && ++n === 2 ? Promise.resolve({ data: null, error: { code: 'P0001', message: 'boom' } }) : rpc.call(db, fn, args))
  }, '/src/dev/fakeDb.ts')
  const names = page.locator('.a-sort').first().locator('.a-name'), grip = page.getByRole('button', { name: /^Переставить: Эспрессо/ }).first()
  await grip.focus()
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown')
  await expect(names.nth(4)).toHaveText('Эспрессо')
  await expect(page.getByText('Не сохранилось: Ошибка на сервере. Попробуйте ещё раз')).toBeVisible()
  await expect(names.nth(1)).toHaveText('Эспрессо')        // the one place that was saved
  await grip.press('ArrowDown')
  await expect(page.getByText('Эспрессо: 3-е место')).toBeVisible()
  await expect(names.nth(2)).toHaveText('Эспрессо')
})

test('a card or an add-on closed from the keyboard gives the focus back to what opened it', async ({ page }) => {
  await section(page, 'Меню')
  const drink = page.getByRole('button', { name: 'Изменить: Капучино', exact: true })
  await drink.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(drink).toBeFocused()
  await addons(page)
  const milk = page.getByRole('button', { name: 'Изменить: Овсяное', exact: true })
  await milk.press('Enter')
  await page.getByRole('button', { name: 'Отмена', exact: true }).press('Enter')
  await expect(milk).toBeFocused()
})

const saveHours = (page: Page) => page.locator('form', { has: page.locator('.a-hours') }).getByRole('button', { name: 'Сохранить' }).click()
const closeNow = async (page: Page) => {
  await page.getByRole('button', { name: 'Закрыть сейчас', exact: true }).click()
  await page.waitForTimeout(400)                           // the question takes no double tap for a yes
  await page.getByRole('button', { name: 'Да, закрыть', exact: true }).click()
}

test('open round the clock, the kiosk is not said to close by itself; closed by hand, it waits for the owner', async ({ page }) => {
  const status = page.locator('.a-pill-wide'), day = page.getByRole('region', { name: 'Часы работы' }), button = (name: string) => page.getByRole('button', { name, exact: true })
  const monday = page.getByRole('group', { name: 'Понедельник' }), later = page.getByRole('heading', { name: 'Закрыть позже' })
  await section(page, 'Настройки')
  await expect(day).toContainText('закроется сам')
  await expect(later).toBeVisible()
  await monday.getByRole('button', { name: '24 часа' }).click()
  await button('Все дни как понедельник').click()
  await saveHours(page)
  await expect(status).toHaveText('Открыто круглосуточно')
  await expect(day).toContainText('Сам он не закрывается')
  await expect(later).toHaveCount(0)                       // there is nothing later
  await closeNow(page)
  await expect(button('Открыть снова')).toBeVisible()
  // the hours are set only now, and by them it is closed at noon: the hand still holds it, so the way back to them is offered
  await monday.getByRole('button', { name: 'По часам' }).click()
  await expect(page.getByLabel('Понедельник: до').locator('option:checked')).toHaveText('24:00')   // not a field's «00:00», nor its «12:00 AM»
  await page.getByLabel('Понедельник: с').selectOption('13:00')
  await button('Все дни как понедельник').click()
  await saveHours(page)
  await expect(status).toHaveText('Закрыто до отмены')
  await expect(button('Открыть снова')).toHaveCount(0)
  await button('Вернуться к графику').click()
  await expect(status).toHaveText('Закрыто. Откроемся сегодня в 13:00')
  await expect(button('Вернуться к графику')).toHaveCount(0)
})

test('the closing is moved by half hours past the usual one, taken back at one press, and that is undone too', async ({ page }) => {
  const status = page.locator('.a-pill-wide'), button = (name: string) => page.getByRole('button', { name, exact: true })
  const at = page.getByRole('group', { name: 'Во сколько закрыть' }), hour = at.locator('output'), toast = page.locator('.a-toast')
  await section(page, 'Настройки')
  await expect(hour).toHaveText('01:00')                   // an hour past the closing
  await at.getByRole('button', { name: 'На полчаса раньше' }).click()
  await expect(at.getByRole('button', { name: 'На полчаса раньше' })).toBeDisabled()
  await button('Закрыть в 00:30').click()
  await expect(status).toHaveText('Работаем дольше: до 00:30')
  await expect(toast).toContainText('Киоск закроется в 00:30')
  await button('Как обычно, в 24:00').click()
  await expect(status).toHaveText('Открыто до 24:00')
  await toast.getByRole('button', { name: 'Отменить' }).click()
  await expect(status).toHaveText('Работаем дольше: до 00:30')
  await button('Как обычно, в 24:00').click()
  // all day today, a day off tomorrow: what it offers is past the closing too
  await page.getByRole('group', { name: 'Вторник' }).getByRole('button', { name: '24 часа' }).click()
  await page.getByRole('group', { name: 'Среда' }).getByRole('button', { name: 'Выходной' }).click()
  await saveHours(page)
  await expect(status).toHaveText('Открыто до 05:00')
  await expect(hour).toHaveText('05:30')
})

test('before its hours the kiosk opens at one press and then goes by the schedule', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ak.dev.v1', JSON.stringify({ off: [], now: '2026-12-22T02:10:00.000Z' }))) // 07:10
  await page.reload()
  const status = page.locator('.a-pill-wide'), button = (name: string) => page.getByRole('button', { name, exact: true })
  await section(page, 'Настройки')
  await expect(status).toHaveText('Закрыто. Откроемся сегодня в 08:00')
  await expect(page.getByRole('group', { name: 'Во сколько закрыть' })).toHaveCount(0)
  await button('Открыть сейчас').click()
  await expect(status).toHaveText('Открыто до 24:00')
  await closeNow(page)
  await expect(status).toHaveText('Закрыто. Откроемся сегодня в 08:00')
})

test('the old «Пауза» is lifted where the day stands', async ({ page }) => {
  await page.evaluate(async (fakeDb) => { await (await import(fakeDb)).devDb().rpc('set_paused', { p_paused: true }) }, '/src/dev/fakeDb.ts')
  await page.getByRole('button', { name: 'Меню', exact: true }).click()
  await page.getByRole('switch', { name: 'Капучино: в наличии' }).click()   // any change reads everything again
  await section(page, 'Настройки')
  const day = page.getByRole('region', { name: 'Часы работы' })
  await expect(day).toContainText('Киоск на паузе')
  await expect(page.getByRole('button', { name: 'Закрыть сейчас', exact: true })).toHaveCount(0)
  await day.getByRole('button', { name: 'Снять паузу' }).click()
  await expect(day).toContainText('Сейчас открыто')
})

test('«Настройки» say how the shop\'s iPad does: heard of, its build, the orders it still keeps', async ({ page }) => {
  await section(page, 'Настройки')
  const ipad = page.getByRole('region', { name: 'iPad в кофейне' })
  await expect(ipad).toContainText('На связи')
  await expect(ipad).toContainText('Все заказы отправлены')
  await expect(ipad).toContainText('Стоит последняя версия')
  await page.evaluate(async (fakeDb) => {
    const db = (await import(fakeDb)).devDb(), from = db.from
    const row = { id: 'kiosk-1', last_seen: '2026-12-22T05:20:00.000Z', pending: 2, app_version: 'index-old.js' }   // 10:20
    db.from = (t: string) => (t === 'devices' ? { select: () => ({ order: () => ({ limit: () => Promise.resolve({ data: [row], error: null }) }) }) } : from.call(db, t))
  }, '/src/dev/fakeDb.ts')
  await section(page, 'Меню')
  await section(page, 'Настройки')
  await expect(ipad).toContainText('Не на связи с 10:20')
  await expect(ipad).toContainText('Не отправлено заказов: 2')
  await expect(ipad).toContainText('Версия старая')
})

test.describe('a small phone', () => {
  test.use({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true })
  test('no page of the admin runs off its side', async ({ page }) => {
    const wide = () => page.evaluate(() => document.documentElement.scrollWidth)
    for (const s of ['Отчёт', 'Меню', 'Заставка', 'Настройки', 'Заказы']) {
      await section(page, s)
      expect(await wide(), s).toBe(360)
    }
    await addons(page)
    expect(await wide(), 'Добавки').toBe(360)
  })
})

test('«Скидка на все напитки»: the owner picks the time and the per cent, every drink gets it, and one press takes it off', async ({ page }) => {
  await section(page, 'Меню')
  const card = page.getByRole('region', { name: 'Скидка на все напитки' }), panel = page.getByRole('dialog', { name: 'На все напитки' })
  await card.getByRole('button', { name: 'Настроить' }).click()
  await expect(panel.getByLabel('С (время Алматы)')).toHaveValue('20:00')             // the owner's example, not saved yet
  await expect(panel.getByLabel('До (время Алматы)').locator('option:checked')).toHaveText('закрытия')
  await panel.getByRole('button', { name: '25%' }).click()
  await panel.getByLabel('До (время Алматы)').selectOption('21:00')
  await panel.getByLabel('С (время Алматы)').selectOption('21:30')                    // past the end: it goes to the closing
  await expect(panel.getByLabel('До (время Алматы)').locator('option:checked')).toHaveText('закрытия')
  await panel.getByLabel('С (время Алматы)').selectOption('11:00')
  await panel.getByLabel('До (время Алматы)').selectOption('13:00')
  await panel.getByRole('button', { name: 'Сохранить' }).click()
  await expect(card).toContainText('Действует сейчас · до 13:00')
  await expect(card).toContainText('−25% · каждый день 11:00–13:00')
  await expect(page.getByRole('button', { name: /^Скидка идёт сейчас/ })).toHaveText('Скидка идёт сейчас 35')
  await toKiosk(page)
  await page.getByRole('button', { name: 'Заказать' }).click()
  await expect(page.getByText('Сейчас на все напитки −25%')).toBeVisible()
  await expect(page.locator('.nx-tile[data-id=cappuccino] .nx-tprice')).toHaveText('960 ₸1 290 ₸')
  await expect(page.locator('.nx-tile:not(:has(.nx-tprice s))')).toHaveCount(0)
  await page.evaluate(() => { history.replaceState(null, '', '/#/dev-admin'); dispatchEvent(new HashChangeEvent('hashchange')) })
  await section(page, 'Меню')
  await card.getByRole('switch').click()
  await expect(card).toContainText('Выключена')
  await page.getByRole('button', { name: 'Журнал' }).click()
  await expect(page.getByRole('dialog')).toContainText('Скидка на все напитки: без скидки → −25% · каждый день 11:00–13:00')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Отменить', exact: true }).click()
  await expect(card).toContainText('Действует сейчас')
})

test('the owner switches the New Year theme off and changes its days', async ({ page }) => {
  await section(page, 'Заставка')
  const card = page.locator('.a-themes li', { hasText: 'Новый год' }), plain = page.locator('.a-themes li', { hasText: 'Обычная' })
  await expect(card).toContainText('Сейчас на киоске')
  await expect(card).toContainText('с 15 декабря по 14 января')
  await expect(page.locator('.a-themes li', { hasText: 'Наурыз' })).toContainText('Начнётся 14 марта')
  await page.getByRole('button', { name: 'Изменить дни темы «Новый год»' }).click()
  await page.getByLabel('Последний день, число').selectOption('31')
  await page.getByLabel('Последний день, месяц').selectOption('февраля')       // no 31 February
  await expect(page.getByLabel('Последний день, число')).toHaveValue('29')
  await page.getByLabel('Последний день, месяц').selectOption('января')
  await page.getByLabel('Последний день, число').selectOption('7')
  await card.getByRole('button', { name: 'Сохранить' }).click()
  await expect(card).toContainText('с 15 декабря по 7 января')
  await card.getByRole('switch').click()
  await expect(card).toContainText('Выключена')
  await expect(plain).toContainText('Сейчас на киоске')
  await toKiosk(page)
  await expect(page.locator('.nx.is-splash')).toBeVisible()
  await expect(page.locator('.nx.ny')).toHaveCount(0)
})
