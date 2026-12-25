// Dropping a photo onto a drink's photo area in the admin (#/dev-admin on the in-memory fake DB): the drop goes through
// the same read() as «Загрузить фото» — a PNG turns into the preview, a text file gets the same error text — and a file
// dropped elsewhere on the panel does not open in the tab. Synthetic drag events: a DataTransfer made in the page.
import { expect, test, type Page } from '@playwright/test'

const NOON = new Date('2026-12-08T12:00:00+05:00')

async function openDrink(page: Page) {
  await page.clock.install({ time: NOON })
  await page.goto('/#/dev-admin')
  await page.getByRole('button', { name: 'Напитки', exact: true }).click()
  await page.getByRole('button', { name: /^Изменить: / }).first().click()
  await expect(page.getByRole('dialog')).toBeVisible()
}

/** Fires dragenter/dragover/drop (or only the first `upTo`) at `selector` with one file made in the page. */
async function drag(page: Page, selector: string, kind: 'png' | 'txt', upTo: 'enter' | 'drop' = 'drop') {
  return page.evaluate(async ({ selector, kind, upTo }) => {
    let f: File
    if (kind === 'png') {
      const c = document.createElement('canvas')
      c.width = 40; c.height = 60
      c.getContext('2d')!.fillRect(0, 0, 40, 60)
      const blob = await new Promise<Blob>((done) => c.toBlob((b) => done(b!), 'image/png'))
      f = new File([blob], 'cup.png', { type: 'image/png' })
    } else f = new File(['hello'], 'notes.txt', { type: 'text/plain' })
    const dt = new DataTransfer()
    dt.items.add(f)
    const el = document.querySelector(selector)!
    const fire = (type: string) => {
      const e = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt })
      el.dispatchEvent(e)
      return e.defaultPrevented
    }
    const entered = fire('dragenter')
    const over = fire('dragover')
    if (upTo === 'enter') return { entered, over, dropped: false }
    return { entered, over, dropped: fire('drop') }
  }, { selector, kind, upTo })
}

test('a PNG dropped on the photo area becomes the preview, through the same path as «Загрузить фото»', async ({ page }) => {
  await openDrink(page)
  const area = page.locator('.a-photo')
  // over the area: the dashed outline and the hint; a dragenter on a child and a dragleave off it do not drop them
  expect(await drag(page, '.a-photo-big', 'png', 'enter')).toEqual({ entered: true, over: true, dropped: false })
  await expect(area).toHaveClass(/is-over/)
  await expect(page.getByText('Отпустите, чтобы загрузить фото')).toBeVisible()
  await page.evaluate(() => {
    const dt = new DataTransfer()
    dt.items.add(new File(['x'], 'x.png', { type: 'image/png' }))
    document.querySelector('.a-photo')!.dispatchEvent(new DragEvent('dragenter', { bubbles: true, dataTransfer: dt }))
    document.querySelector('.a-photo-big')!.dispatchEvent(new DragEvent('dragleave', { bubbles: true, dataTransfer: dt }))
  })
  await expect(area).toHaveClass(/is-over/)
  expect((await drag(page, '.a-photo-big', 'png')).dropped).toBe(true)
  await expect(area).not.toHaveClass(/is-over/)
  await expect(page.getByText('Отпустите, чтобы загрузить фото')).toHaveCount(0)
  // a black square is no drink: it is tried, kept with its background, and the reason said
  await expect(page.getByRole('button', { name: 'Убрать фото' })).toBeVisible({ timeout: 25_000 })
  await expect(page.locator('.a-photo-big :is(.nx-cut, .nx-round)')).toHaveAttribute('src', /^blob:/)
  await expect(page.locator('.a-photo-flaws')).toBeVisible()
  await expect(page.locator('.a-p-sec').first().locator('.a-err')).toHaveText('')
})

test('a text file dropped on the photo area gets the button\'s error text', async ({ page }) => {
  await openDrink(page)
  await drag(page, '.a-photo', 'txt')
  await expect(page.getByText('Не удалось прочитать фото. Подойдёт JPEG, PNG или WebP до 25 МБ')).toBeVisible()
  await expect(page.locator('.a-photo')).not.toHaveClass(/is-over/)
})

test('a file dropped elsewhere on the panel does not open in the tab; a text drag is left alone', async ({ page }) => {
  await openDrink(page)
  // the browser opens a dropped file unless the drop's default is prevented
  expect((await drag(page, '#a-panel-title', 'png')).dropped).toBe(true)
  expect((await drag(page, '.a-scrim', 'png')).dropped).toBe(true)
  await expect(page.locator('.a-photo-big :is(.nx-cut, .nx-round)')).not.toHaveAttribute('src', /^blob:/)
  const text = await page.evaluate(() => {
    const dt = new DataTransfer()
    dt.setData('text/plain', 'hello')
    const el = document.querySelector('.a-photo')!
    const e = new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: dt })
    el.dispatchEvent(e)
    return e.defaultPrevented
  })
  expect(text).toBe(false)
  await expect(page.locator('.a-photo')).not.toHaveClass(/is-over/)
})
