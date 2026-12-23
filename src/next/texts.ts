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
  order: l('Заказать', 'Тапсырыс беру', 'Order'),
  today: l('Ваш знак сегодня', 'Бүгінгі белгіңіз', 'Your sign today'),
  goal: l('Цель дня', 'Күн мақсаты', 'Goal of the day'),
  visit: l('Визит {n} из 5', '5 келудің {n}-і', 'Visit {n} of 5'),
  tomorrow: l('В следующий раз нажмите «Уже были у нас?» и выберите этот знак: киоск повторит ваш заказ', 'Келесі жолы «Бізде болдыңыз ба?» түймесін басып, осы белгіні таңдаңыз: киоск тапсырысыңызды қайталайды', 'Next time tap “Been here before?” and pick this sign: the kiosk will repeat your order'),
  goldNote: l('Пять визитов подряд. Это редкий знак', 'Қатарынан бес рет келдіңіз. Бұл сирек белгі', 'Five visits in a row. This one is rare'),
  whoWere: l('Кем вы были в прошлый раз?', 'Өткен жолы кім болдыңыз?', 'Who were you last time?'),
  whoHint: l('Нажмите на свой знак', 'Белгіңізді түртіңіз', 'Tap your sign'),
  whichYours: l('Какой заказ ваш?', 'Қайсысы сіздің тапсырысыңыз?', 'Which order is yours?'),
  notFound: l('За эту неделю такого знака не было', 'Осы аптада мұндай белгі болған жоқ', 'No such sign this week'),
  hitQ: l('Попали в цель?', 'Мақсатқа жеттіңіз бе?', 'Did you hit the goal?'),
  hit: l('Попал в точку', 'Дәл тиді', 'Bullseye'),
  miss: l('В этот раз мимо', 'Бұл жолы болмады', 'Missed it this time'),
  hitSaid: l('Есть попадание!', 'Нысанаға тиді!', 'That is a hit!'),
  missSaid: l('Сегодня будет новая цель', 'Бүгін жаңа мақсат болады', 'Today brings a new goal'),
  again: l('Повторить заказ', 'Тапсырысты қайталау', 'Order it again'),
  other: l('Выбрать другое', 'Басқасын таңдау', 'Choose something else'),
  gone: l('Этих напитков сегодня нет', 'Бүгін бұл сусындар жоқ', 'These drinks are out today'),
  yesterday: l('вчера', 'кеше', 'yesterday'),
  todayW: l('сегодня', 'бүгін', 'today'),
  daysAgo: l('{n} дн. назад', '{n} күн бұрын', '{n} days ago'),
  less: l('Меньше', 'Азайту', 'Less'),
  more: l('Больше', 'Көбейту', 'More'),
}
