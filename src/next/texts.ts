// Texts of the «Чашка дня» kiosk that data.ts UI does not have. Kazakh is a draft: a native speaker must proofread it.
import type { L } from '../data'

const l = (ru: string, kk: string, en: string): L => ({ ru, kk, en })

export const TX = {
  touch: l('Коснитесь, чтобы заказать', 'Тапсырыс беру үшін түртіңіз', 'Touch to order'),
  wasHere: l('Уже были у нас? Вас помнит ваш знак', 'Бізде болдыңыз ба? Белгіңіз сізді таниды', 'Been here before? Your sign remembers you'),
  add: l('В заказ', 'Қосу', 'Add'),
  empty: l('Коснитесь напитка, чтобы его открыть', 'Ашу үшін сусынды түртіңіз', 'Tap a drink to open it'),
  included: l('в цене', 'бағада', 'included'),
  change: l('Изменить', 'Өзгерту', 'Change'),
  write: l('Написать', 'Жазу', 'Write'),
  order: l('Заказать', 'Тапсырыс беру', 'Order'),
  today: l('Ваш знак сегодня', 'Бүгінгі белгіңіз', 'Your sign today'),
  arrow: l('Стрела {n} из 5', '5 жебенің {n}-і', 'Arrow {n} of 5'),
  arrows: l('Каждый день заказа добавляет стрелу. Пятая даёт редкий знак', 'Тапсырыс берген әр күн бір жебе қосады. Бесіншісі сирек белгі береді', 'Each day you order adds an arrow. The fifth brings a rare sign'),
  goldNote: l('Пять стрел в цели. Это редкий знак', 'Бес жебе нысанада. Бұл сирек белгі', 'Five arrows in the target. This sign is rare'),
  tomorrow: l('В следующий раз нажмите «Уже были у нас?» и выберите этот знак. Киоск повторит ваш заказ', 'Келесі жолы «Бізде болдыңыз ба?» түймесін басып, осы белгіні таңдаңыз. Киоск тапсырысыңызды қайталайды', 'Next time tap “Been here before?” and pick this sign. The kiosk will repeat your order'),
  name: l('Имя для заказа', 'Тапсырысқа есім', 'Name for the order'),
  whoWere: l('Кем вы были в прошлый раз?', 'Өткен жолы кім болдыңыз?', 'Who were you last time?'),
  whoHint: l('Нажмите на свой знак', 'Белгіңізді түртіңіз', 'Tap your sign'),
  whichYours: l('Какой заказ ваш?', 'Қайсысы сіздің тапсырысыңыз?', 'Which order is yours?'),
  notFound: l('За эту неделю такого знака не было', 'Осы аптада мұндай белгі болған жоқ', 'No such sign this week'),
  gone: l('Этих напитков сегодня нет', 'Бүгін бұл сусындар жоқ', 'These drinks are out today'),
  yesterday: l('вчера', 'кеше', 'yesterday'),
  todayW: l('сегодня', 'бүгін', 'today'),
  daysAgo: l('{n} дн. назад', '{n} күн бұрын', '{n} days ago'),
  less: l('Меньше', 'Азайту', 'Less'),
  more: l('Больше', 'Көбейту', 'More'),
}
