// Texts of the «Чашка дня» kiosk that data.ts UI does not have. Kazakh is a draft: a native speaker must proofread it.
import type { L } from '../data'

const l = (ru: string, kk: string, en: string): L => ({ ru, kk, en })

/** Printed on the shop's own sign and cups, so it is never translated. */
export const SLOGAN = 'Мергендік пен кофенің тоғысқан жері'

export const TX = {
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
