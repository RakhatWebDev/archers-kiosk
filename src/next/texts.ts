// Texts of the «Чашка дня» kiosk that data.ts UI does not have. Kazakh is a draft: a native speaker must proofread it.
import type { CatId, L } from '../data'
import type { ThemeId } from '../themes'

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

/** The wish of a holiday theme, under «Заказ принят». */
export const HAPPY: Record<ThemeId, L> = {
  newyear: l('С Новым годом!', 'Жаңа жылыңызбен!', 'Happy New Year!'),
  nauryz: l('С праздником Наурыз!', 'Наурыз құтты болсын!', 'Happy Nauryz!'),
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
  // «Ваш заказ» says what to do next (Order.tsx): first UI.pickWhere, then these two
  thenName: l('Напишите имя или сразу нажмите «Заказать»', 'Атыңызды жазыңыз немесе бірден «Тапсырыс беру» түймесін басыңыз', 'Add a name, or just tap “Order”'),
  thenOrder: l('Всё верно? Нажмите «Заказать»', 'Бәрі дұрыс па? «Тапсырыс беру» түймесін басыңыз', 'All good? Tap “Order”'),
  empty: l('Коснитесь напитка, чтобы его открыть', 'Ашу үшін сусынды түртіңіз', 'Tap a drink to open it'),
  allOff: l('Сейчас на все напитки −{p}%', 'Қазір барлық сусынға −{p}%', '−{p}% on all drinks now'),
  included: l('в цене', 'бағаға кіреді', 'included'),
  name: l('Имя для заказа', 'Тапсырысқа есім', 'Name for the order'),
  less: l('Меньше', 'Азайту', 'Less'),
  more: l('Больше', 'Көбейту', 'More'),
}
