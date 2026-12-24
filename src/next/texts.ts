// Texts of the «Чашка дня» kiosk that data.ts UI does not have. Kazakh is a draft: a native speaker must proofread it.
import type { L } from '../data'

const l = (ru: string, kk: string, en: string): L => ({ ru, kk, en })

/** Printed on the shop's own sign and cups, so it is never translated. */
export const SLOGAN = 'Мергендік пен кофенің тоғысқан жері'

/** The surprise of the fifth visit, in one place: what the guest reads and what the barista does. null: no gift. */
export const GIFT: { name: L; how: L; barista: string } | null = {
  name: l('Десерт в подарок', 'Десерт сыйға', 'A free dessert'),
  how: l('Бариста даст его вместе с заказом', 'Бариста оны тапсырыспен бірге береді', 'The barista hands it over with your order'),
  barista: 'Подарок гостю: десерт',
}

export const TX = {
  surprise: l('Это ваш пятый визит', 'Бұл сіздің бесінші келуіңіз', 'This is your fifth visit'),
  soon: l('На пятый визит сюрприз', 'Бесінші келуде тосынсый бар', 'A surprise on the fifth visit'),
  tasty: l('Очень вкусно!', 'Өте дәмді!', 'So good!'),
  thanks: l('Спасибо!', 'Рақмет!', 'Thank you!'),
  toSplash: l('На заставку', 'Басты экранға', 'To the start'), // the handle of the menu: a pull or a tap
  wasHere: l('Уже были у нас?', 'Бізде болдыңыз ба?', 'Been here before?'),
  add: l('В заказ', 'Қосу', 'Add'),
  change: l('Изменить', 'Өзгерту', 'Change'),
  write: l('Написать', 'Жазу', 'Write'),
  order: l('Заказать', 'Тапсырыс беру', 'Order'),
  today: l('Ваш знак', 'Сіздің белгіңіз', 'Your sign'),
  empty: l('Коснитесь напитка, чтобы его открыть', 'Ашу үшін сусынды түртіңіз', 'Tap a drink to open it'),
  included: l('в цене', 'бағада', 'included'),
  visit: l('Визит {n} из 5', '5 келудің {n}-і', 'Visit {n} of 5'),
  goldNote: l('Пять визитов. Это редкий знак', 'Бес рет келдіңіз. Бұл сирек белгі', 'Five visits. This sign is rare'),
  tomorrow: l('Выберите этот знак в следующий раз, и киоск повторит заказ', 'Келесі жолы осы белгіні таңдаңыз, киоск тапсырысты қайталайды', 'Pick this sign next time and the kiosk will repeat the order'),
  name: l('Имя для заказа', 'Тапсырысқа есім', 'Name for the order'),
  whoWere: l('Кем вы были в прошлый раз?', 'Өткен жолы кім болдыңыз?', 'Who were you last time?'),
  whoHint: l('Нажмите на свой знак', 'Белгіңізді түртіңіз', 'Tap your sign'),
  whichYours: l('Какой заказ ваш?', 'Қайсысы сіздің тапсырысыңыз?', 'Which order is yours?'),
  notFound: l('За последний месяц такого знака не было', 'Соңғы бір айда мұндай белгі болған жоқ', 'No such sign in the last month'),
  whatHad: l('Не видите свой заказ? Что вы брали?', 'Тапсырысыңыз көрінбей ме? Не алдыңыз?', 'Not on the list? What did you have?'),
  gone: l('Этих напитков сегодня нет', 'Бүгін бұл сусындар жоқ', 'These drinks are out today'),
  yesterday: l('вчера', 'кеше', 'yesterday'),
  todayW: l('сегодня', 'бүгін', 'today'),
  daysAgo: l('{n} дн. назад', '{n} күн бұрын', '{n} days ago'),
  less: l('Меньше', 'Азайту', 'Less'),
  more: l('Больше', 'Көбейту', 'More'),
}
