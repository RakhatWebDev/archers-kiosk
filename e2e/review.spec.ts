// The whole-branch review's fixes, in the browser (/?old#/dev-kiosk, the kiosk before «Стекло», and #/dev-admin on the in-memory fake DB):
// - «Закрыть сейчас» on the staff screen: a double tap is not the confirmation (the second tap lands on the same
//   button); a deliberate one closes and the focus stays on the screen
// - editing a cart line of several cups says how many the price is for
// - an add-on's label turns with its fill at the touch, not at the commit (aria-pressed, on lift or 180 ms later)
// - a closed date in the admin is saved at «Добавить»: it is still there after a tab change
// - a tap on the count between a cart line's «−» and «+» does not open the drink screen
import { expect, test, type Locator, type Page } from '@playwright/test'

const NOON = new Date('2026-12-08T12:00:00+05:00')   // a Tuesday the sample hours keep open

/** A deliberate tap: the kiosk ignores one within 350 ms of a screen change (gesture.ts tooFresh). */
async function tap(target: Locator) {
  await target.waitFor()
  await target.page().waitForTimeout(400)
  await target.click()
}
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true })

async function kiosk(page: Page) {
  await page.clock.install({ time: NOON })
  await page.goto('/?old#/dev-kiosk')
  await tap(button(page, 'Русский'))
}

/** Two Латте 350 мл in the cart, the cart open. */
async function twoLattes(page: Page) {
  await kiosk(page)
  const chip = page.getByRole('button', { name: /^Добавить Латте 350 мл/ })
  await tap(chip)
  await tap(chip)
  await tap(button(page, /Оформить/))
}

test('«Закрыть сейчас»: a double tap does not confirm; a deliberate second tap closes', async ({ page }) => {
  await page.clock.install({ time: NOON })
  await page.goto('/?old#/dev-kiosk')
  const logo = page.locator('.hold-target').first()
  await logo.waitFor()
  const box = (await logo.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(1_700)
  await page.mouse.up()
  for (const d of '4321') await tap(button(page, d))
  await tap(button(page, 'Войти'))
  await tap(button(page, 'Режим работы'))
  const close = button(page, 'Закрыть сейчас')
  await close.waitFor()
  await page.waitForTimeout(400)
  // a double tap 120 ms apart: the second lands on the same button, now «Да, закрыть»
  await close.click()
  await page.waitForTimeout(120)
  await button(page, 'Да, закрыть').click()
  // the warning is up and the kiosk still open
  await expect(page.getByRole('alert').filter({ hasText: 'Закрыть?' })).toBeVisible()
  const sure = button(page, 'Да, закрыть')
  await expect(sure).toBeVisible()
  await expect(page.getByText('Сейчас открыто, по графику')).toBeVisible()
  await tap(sure)
  await expect(page.getByText(/закрыто кнопкой/)).toBeVisible()
  // the card went with the focused button: the status line holds the focus, not <body>
  expect(await page.evaluate(() => document.activeElement?.className ?? '')).toContain('stf-now')
})

test('editing a line of two cups shows «2 × unit» next to the total', async ({ page }) => {
  await twoLattes(page)
  await tap(page.getByRole('button', { name: /^Изменить Латте 350/ }))
  const save = button(page, /^Сохранить/)
  await expect(save).toBeVisible()
  await expect(save.locator('[data-cups]')).toHaveText('2 × 1 290 ₸')
  await tap(page.locator('button.tile').filter({ hasText: '1 390' }))
  await expect(save.locator('[data-cups]')).toHaveText('2 × 1 390 ₸')
})

test('a tap on the count between a cart line\'s «−» and «+» opens nothing', async ({ page }) => {
  await twoLattes(page)
  const count = page.locator('.cart-line .stepper').first()
  await count.waitFor()
  const box = (await count.boundingBox())!
  await page.waitForTimeout(400)
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await page.waitForTimeout(500)
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('an add-on\'s label turns with its fill at the touch, before the pick commits', async ({ page }) => {
  await kiosk(page)
  // the colours as set, not halfway through their transition
  await page.addStyleTag({ content: '.opt { transition: none !important; }' })
  await tap(page.getByRole('button', { name: /^Латте/ }).first())
  await tap(page.getByRole('button', { name: /^Молоко/ }))
  const oat = page.locator('.opt[data-mod]').filter({ hasText: 'Овсяное' })
  const regular = page.locator('.opt[data-mod="regular"]')
  await expect(regular).toHaveAttribute('aria-pressed', 'true')
  const color = (l: Locator) => l.evaluate((e) => getComputedStyle(e).color)
  const chosen = await color(regular)
  const unchosen = await color(oat)
  expect(chosen).not.toBe(unchosen)
  await page.waitForTimeout(400)
  const box = (await oat.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()   // held: the pick commits 180 ms later
  await expect(oat).toHaveAttribute('aria-pressed', 'false')
  expect(await color(oat)).toBe(chosen)
  expect(await color(regular)).toBe(unchosen)
  await page.mouse.up()
  await expect(oat).toHaveAttribute('aria-pressed', 'true')
  expect(await color(oat)).toBe(chosen)
})

test('a closed date is saved at «Добавить» and survives a tab change', async ({ page }) => {
  await page.clock.install({ time: NOON })
  await page.goto('/#/dev-admin')
  await page.getByRole('tab', { name: 'Настройки' }).or(page.getByRole('button', { name: 'Настройки', exact: true })).first().click()
  await page.getByLabel('Дата').fill('2026-12-31')
  await page.getByRole('button', { name: 'Добавить', exact: true }).click()
  await expect(page.getByText('Выходной день 31.12.2026, чт сохранён')).toBeVisible()
  await page.getByRole('tab', { name: 'Отчёт' }).or(page.getByRole('button', { name: 'Отчёт', exact: true })).first().click()
  await page.getByRole('tab', { name: 'Настройки' }).or(page.getByRole('button', { name: 'Настройки', exact: true })).first().click()
  await expect(page.getByText('31.12.2026, чт', { exact: true })).toBeVisible()
  // «Убрать» saves too, and keeps the keyboard in the section
  await page.getByRole('button', { name: 'Убрать 31.12.2026, чт' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Убрать 31.12.2026, чт' })).toHaveCount(0)
  expect(await page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.type)).toBe('date')
})
