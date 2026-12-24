// Texts of the «Чашка дня» kiosk that data.ts UI does not have. Kazakh is a draft: a native speaker must proofread it.
import type { CatId, L } from '../data'

const l = (ru: string, kk: string, en: string): L => ({ ru, kk, en })

/** Printed on the shop's own sign and cups, so it is never translated. */
export const SLOGAN = 'Мергендік пен кофенің тоғысқан жері'

/** «Казахский» is a tea only under the menu's own heading. Where a drink stands without it, this says what it is. */
export const KIND: Partial<Record<CatId, L>> = {
  tea: l('Чай', 'Шай', 'Tea'),
  lemonade: l('Лимонад', 'Лимонад', 'Lemonade'),
  smoothie: l('Смузи', 'Смузи', 'Smoothie'),
  shake: l('Милкшейк', 'Милкшейк', 'Milkshake'),
}

export const TX = {
  gotIt: l('Понятно', 'Түсінікті', 'Got it'), // not «Готово»: under «Заказ принят» that reads as if the drink were ready
  tasty: l('Очень вкусно!', 'Өте дәмді!', 'So good!'),
  thanks: l('Спасибо!', 'Рақмет!', 'Thank you!'),
  toSplash: l('На заставку', 'Басты экранға', 'To the start'), // the handle of the menu: a pull or a tap
  add: l('В заказ', 'Қосу', 'Add'),
  change: l('Изменить', 'Өзгерту', 'Change'),
  write: l('Написать', 'Жазу', 'Write'),
  order: l('Заказать', 'Тапсырыс беру', 'Order'),
  empty: l('Коснитесь напитка, чтобы его открыть', 'Ашу үшін сусынды түртіңіз', 'Tap a drink to open it'),
  included: l('в цене', 'бағада', 'included'),
  name: l('Имя для заказа', 'Тапсырысқа есім', 'Name for the order'),
  less: l('Меньше', 'Азайту', 'Less'),
  more: l('Больше', 'Көбейту', 'More'),
}
