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
  await section(page, 'Напитки')
  expect(await room('.a-row .nx-face')).toBeGreaterThan(0.05)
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
  await section(page, 'Напитки')
  await page.getByRole('button', { name: 'Изменить: Латте', exact: true }).click()
  const text = page.getByLabel('Описание'), warned = page.getByText('Гость увидит только начало')
  await text.fill('а'.repeat(140))
  await expect(warned).toHaveCount(0)
  await text.fill('а'.repeat(141))
  await expect(warned).toContainText('а здесь 141')
  await page.getByRole('button', { name: 'English', exact: true }).click()   // each language is its own text
  await expect(warned).toHaveCount(0)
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

test('an arrow pressed three times in a row moves a drink three places, though each is saved in its turn', async ({ page }) => {
  await section(page, 'Напитки')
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
  await section(page, 'Напитки')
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
  await section(page, 'Напитки')
  const drink = page.getByRole('button', { name: 'Изменить: Капучино', exact: true })
  await drink.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(drink).toBeFocused()
  await section(page, 'Добавки')
  const milk = page.getByRole('button', { name: 'Изменить: Овсяное', exact: true })
  await milk.press('Enter')
  await page.getByRole('button', { name: 'Отмена', exact: true }).press('Enter')
  await expect(milk).toBeFocused()
})

const saveHours = (page: Page) => page.locator('form', { has: page.locator('.a-hours') }).getByRole('button', { name: 'Сохранить' }).click()
const yes = async (page: Page, name: RegExp) => {
  await page.waitForTimeout(400)                           // the question takes no double tap for a yes
  await page.getByRole('dialog').getByRole('button', { name }).click()
}

test('open round the clock, the kiosk is not said to close by itself; closed by hand, it waits for the owner', async ({ page }) => {
  const status = page.locator('.a-set-status'), button = (name: string) => page.getByRole('button', { name, exact: true })
  const monday = page.getByRole('group', { name: 'Понедельник' })
  await section(page, 'Настройки')
  await expect(page.getByText('киоск закроется сам')).toBeVisible()
  await monday.getByRole('button', { name: 'Круглые сутки' }).click()
  await button('Все дни как понедельник').click()
  await saveHours(page)
  await expect(status).toHaveText('Открыто круглосуточно')
  await expect(page.getByText('киоск закроется сам')).toHaveCount(0)
  await expect(button('Работать дольше')).toHaveCount(0)   // there is nothing longer
  await button('Закрыть сейчас').click()
  await yes(page, /Закрыть/)
  await expect(button('Открыть киоск')).toBeVisible()
  await expect(button('Работать дольше')).toHaveCount(0)
  // the hours are set only now, and by them it is closed at noon: nothing here opens it, so nothing is called so
  await monday.getByRole('button', { name: 'По часам' }).click()
  await page.getByLabel('Понедельник: с').fill('13:00')
  await button('Все дни как понедельник').click()
  await saveHours(page)
  await expect(status).toHaveText('Закрыто до отмены')
  await expect(button('Открыть киоск')).toHaveCount(0)
  await button('Вернуться к графику').click()
  await expect(status).toHaveText('Закрыто. Откроемся сегодня в 13:00')
})

test('«Работать дольше» takes only a time past the closing by the schedule, and the card says how long it really is', async ({ page }) => {
  const status = page.locator('.a-set-status'), button = (name: string) => page.getByRole('button', { name, exact: true })
  const until = page.getByLabel('Сегодня работаем до'), save = page.locator('.a-time-row').getByRole('button', { name: 'Сохранить' })
  await section(page, 'Настройки')
  await button('Работать дольше').click()
  await expect(until).toHaveValue('01:00')                 // an hour past the closing
  await until.fill('23:00')
  await save.click()
  await expect(page.getByText('По графику работаем до 24:00, укажите время позже')).toBeVisible()
  await expect(status).toHaveText('Открыто до 24:00')
  await until.fill('01:00')
  await save.click()
  await expect(status).toHaveText('Работаем дольше: до 01:00')
  await expect(page.locator('.a-toast')).toContainText('Работаем дольше: до 01:00')
  // nine in the morning for nine in the evening, and yes to the question: at nine the schedule keeps it open till midnight
  await button('Работать дольше').click()
  await until.fill('09:00')
  await save.click()
  await yes(page, /^Работать до/)
  await expect(status).toHaveText('Работаем дольше: до ср 24:00')
  await button('Закрыться по графику').click()
  await expect(status).toHaveText('Открыто до 24:00')
  // all day today, a day off tomorrow: what it offers is past the closing too
  await page.getByRole('group', { name: 'Вторник' }).getByRole('button', { name: 'Круглые сутки' }).click()
  await page.getByRole('group', { name: 'Среда' }).getByRole('button', { name: 'Выходной' }).click()
  await saveHours(page)
  await expect(status).toHaveText('Открыто до 05:00')
  await button('Работать дольше').click()
  await expect(until).toHaveValue('05:30')
})

test('before its hours the kiosk opens at one press and then goes by the schedule', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ak.dev.v1', JSON.stringify({ off: [], now: '2026-12-22T02:10:00.000Z' }))) // 07:10
  await page.reload()
  const status = page.locator('.a-set-status'), button = (name: string) => page.getByRole('button', { name, exact: true })
  await section(page, 'Настройки')
  await expect(status).toHaveText('Закрыто. Откроемся сегодня в 08:00')
  await expect(button('Работать дольше')).toHaveCount(0)
  await button('Открыть сейчас').click()
  await expect(status).toHaveText('Открыто до 24:00')
  await expect(page.locator('.a-toast')).toContainText('Открыто до 24:00')
  await button('Закрыться по графику').click()
  await expect(status).toHaveText('Закрыто. Откроемся сегодня в 08:00')
})

test.describe('a small phone', () => {
  test.use({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true })
  test('no page of the admin runs off its side', async ({ page }) => {
    for (const s of ['Отчёт', 'Напитки', 'Добавки', 'Заставка', 'Настройки']) {
      await section(page, s)
      expect(await page.evaluate(() => document.documentElement.scrollWidth), s).toBe(360)
    }
  })
})
