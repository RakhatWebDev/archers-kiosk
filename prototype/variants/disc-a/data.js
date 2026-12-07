// The prototype's small menu: names, descriptions, sizes, prices and texts copied from the kiosk's src/data.ts (the chrome also in kk/en, see setLang).
// New here: `tint` (the drink's colour, for colour fields — m3) and a syrup/milk `color` (the drop — m5), both from data.ts's art.
// Only milk and syrup groups (the kiosk's «Дополнительно» is left out).

const two = (a, b) => [{ ml: 350, price: a }, { ml: 450, price: b }];
const one = (price, ml) => [{ ml, price }];
const MILKY = ['milk', 'syrup'];

export const CATS = [
  { id: 'coffee', name: 'Кофе' },
  { id: 'hot', name: 'Горячие напитки' },
  { id: 'tea', name: 'Чаи' },
  { id: 'lemonade', name: 'Лимонады' },
  { id: 'cold', name: 'Холодные напитки' },
];

// big: a 1600x2000 photo exists (assets/photos/<id>-big.webp); otherwise the 480x600 card file is used on the sheet too.
// hot / cold: steam or drops on the sheet (fx/anchors.js has the spot for every drink that gets them).
export const PRODUCTS = [
  { id: 'espresso', cat: 'coffee', name: 'Эспрессо', desc: 'Чистый крепкий кофе', sizes: [{ ml: 30, price: 650 }, { ml: 60, price: 750 }], mods: [], tint: '#3B2416', big: true },
  { id: 'americano', cat: 'coffee', name: 'Американо', desc: 'Эспрессо и горячая вода', sizes: two(1190, 1290), mods: ['syrup'], tint: '#4A2A18', big: true },
  { id: 'cappuccino', cat: 'coffee', name: 'Капучино', desc: 'Эспрессо и плотная молочная пена', sizes: two(1290, 1390), mods: MILKY, tint: '#E3CCAE', big: true },
  { id: 'latte', cat: 'coffee', name: 'Латте', desc: 'Эспрессо и много молока', sizes: two(1290, 1390), mods: MILKY, tint: '#D2AE85', big: true },
  { id: 'raf', cat: 'coffee', name: 'Раф', desc: 'Эспрессо, взбитый со сливками и ванильным сахаром', sizes: two(1390, 1590), mods: ['syrup'], badge: 'Хит', tint: '#EEDDC3', big: true },
  { id: 'mocha', cat: 'coffee', name: 'Мокко', desc: 'Эспрессо, шоколад и молоко', sizes: two(1490, 1590), mods: MILKY, tint: '#7A4A2E', big: true },
  { id: 'flatwhite', cat: 'coffee', name: 'Флэт уайт', desc: 'Двойной эспрессо и немного молока, вкус кофе ярче', sizes: one(1150, 200), mods: MILKY, tint: '#B9875A', big: true },
  { id: 'hotchoc', cat: 'hot', name: 'Горячий шоколад', desc: 'Густой шоколад на молоке', sizes: two(1090, 1290), mods: MILKY, tint: '#5A2E1C', big: true },
  { id: 'matchalatte', cat: 'hot', name: 'Латте матча', desc: 'Японский зелёный чай матча с молоком', sizes: two(1190, 1390), mods: MILKY, tint: '#A9C77D', big: true },
  { id: 'tea-orange', cat: 'tea', name: 'Апельсин-малина', desc: 'Чай с апельсином и малиной', sizes: two(990, 1190), mods: [], tint: '#D9642B' },
  { id: 'tea-tashkent', cat: 'tea', name: 'Ташкентский', desc: 'Зелёный чай с лимоном и мятой', sizes: two(990, 1190), mods: [], tint: '#C9B44E' },
  { id: 'tea-kazakh', cat: 'tea', name: 'Казахский', desc: 'Чёрный чай с молоком', sizes: two(990, 1190), mods: [], tint: '#B07A4E' },
  { id: 'red-arrow', cat: 'lemonade', name: 'Красная стрела', desc: 'Фирменный ягодный лимонад', sizes: one(1390, 450), mods: [], badge: 'Хит', tint: '#C8283C' },
  { id: 'lem-kiwi', cat: 'lemonade', name: 'Киви-мята', desc: 'Лимонад с киви и мятой', sizes: one(1390, 450), mods: [], tint: '#9CC94C' },
  { id: 'iced-latte', cat: 'cold', name: 'Айс латте', desc: 'Эспрессо, молоко и лёд', sizes: one(1390), mods: MILKY, badge: 'Хит', tint: '#8A5A3B', big: true },
  { id: 'iced-americano', cat: 'cold', name: 'Айс американо', desc: 'Эспрессо, холодная вода и лёд', sizes: one(1190), mods: ['syrup'], tint: '#3B2416', big: true },
  { id: 'iced-matcha', cat: 'cold', name: 'Айс матча', desc: 'Матча, молоко и лёд', sizes: one(1290), mods: MILKY, tint: '#8DB360', big: true },
];

export const GROUPS = {
  milk: { name: 'Молоко', max: 1 },
  syrup: { name: 'Сироп', max: 2 },
};

// colours: the milk/syrup in the cup (from ../signature/app.js), for the m5 drop
export const MODS = [
  { id: 'm-oat', group: 'milk', name: 'Овсяное', price: 690, color: '#E2CBA0' },
  { id: 'm-coco', group: 'milk', name: 'Кокосовое', price: 690, color: '#FBF7EE' },
  { id: 'm-almond', group: 'milk', name: 'Миндальное', price: 690, color: '#EAD2B4' },
  { id: 'm-lf', group: 'milk', name: 'Безлактозное', price: 690, color: '#F4EAD8' },
  { id: 's-vanilla', group: 'syrup', name: 'Ваниль', price: 150, color: '#EBCF7E' },
  { id: 's-caramel', group: 'syrup', name: 'Карамель', price: 150, color: '#CB832C' },
  { id: 's-salted', group: 'syrup', name: 'Солёная карамель', price: 150, color: '#A9622A' },
  { id: 's-hazel', group: 'syrup', name: 'Лесной орех', price: 150, color: '#8B5630' },
  { id: 's-coco', group: 'syrup', name: 'Кокос', price: 150, color: '#F4EEDC' },
];

export const productById = Object.fromEntries(PRODUCTS.map((p) => [p.id, p]));
export const modById = Object.fromEntries(MODS.map((m) => [m.id, m]));

export const UI = {
  add: 'Добавить', regular: 'Обычное', upToTwo: 'можно два', sizeUp: '{ml} мл всего на {d} дороже', ml: 'мл',
  checkout: 'Оформить', yourOrder: 'Ваш заказ', menu: 'Меню', clear: 'Очистить', whereQ: 'Здесь или с собой?',
  here: 'Здесь', togo: 'С собой', nameQ: 'Как вас зовут?', optional: 'по желанию', namePh: 'Ваше имя', invent: 'Придумать имя',
  total: 'Итого', next: 'Далее', back: 'Назад', confirm: 'Подтвердить заказ', payAtBar: 'Оплата на кассе',
  showBarista: 'Покажите заказ бариста', restart: 'Начать заново', done: 'Готово', choose: 'Выберите язык', accepted: 'Принято',
  remove: 'Убрать', swipeHint: 'Свайпните влево, чтобы убрать', restartAsk: 'Начать заново?', clearAsk: 'Очистить заказ?', yesClear: 'Да, очистить', no: 'Нет',
  pickWhere: 'Выберите: здесь или с собой',
  until: 'до {t}', pctUntil: '−{p}% до {t}', pctToday: '−{p}% сегодня', save: 'Вы экономите {s}', grace: 'Цена со скидкой сохранена до 22:10',
};

// Kazakh and English chrome, from the kiosk's data.ts (UI[k][lang]). Drink names, options and the barista's card stay
// Russian; «Принято» too (the barista's button). shortcut: products are not translated, port data.ts's names when needed.
const RU_UI = { ...UI };
const RU_CATS = CATS.map((c) => c.name);
const LANG = {
  kk: {
    ui: {
      add: 'Қосу', regular: 'Кәдімгі', upToTwo: 'екеуге дейін', sizeUp: '{ml} мл — небәрі +{d}', checkout: 'Рәсімдеу',
      yourOrder: 'Сіздің тапсырысыңыз', menu: 'Мәзір', clear: 'Тазалау', whereQ: 'Осында ма, әлде өзіңізбен бе?', here: 'Осында',
      togo: 'Өзіммен', nameQ: 'Атыңыз кім?', optional: 'міндетті емес', namePh: 'Атыңыз', invent: 'Есім ойлап табу', total: 'Барлығы',
      next: 'Әрі қарай', back: 'Артқа', confirm: 'Тапсырысты растау', payAtBar: 'Төлем кассада', showBarista: 'Тапсырысты баристаға көрсетіңіз',
      restart: 'Қайта бастау', restartAsk: 'Қайта бастайсыз ба?', done: 'Дайын', choose: 'Тілді таңдаңыз', remove: 'Алып тастау', swipeHint: 'Өшіру үшін солға сырғытыңыз',
      clearAsk: 'Тапсырысты тазалайсыз ба?', yesClear: 'Иә, тазалау', no: 'Жоқ', pickWhere: 'Таңдаңыз: осында ма, өзіңізбен бе',
      until: '{t}-ге дейін', pctUntil: '−{p}% · {t}-ге дейін', pctToday: 'Бүгін −{p}%', save: 'Үнемдеуіңіз: {s}', grace: 'Жеңілдікті баға 22:10-ға дейін сақталады',
    },
    cats: ['Кофе', 'Ыстық сусындар', 'Шайлар', 'Лимонадтар', 'Салқын сусындар'],
  },
  en: {
    ui: {
      add: 'Add', regular: 'Regular', upToTwo: 'up to two', sizeUp: '{ml} ml is only {d} more', ml: 'ml', checkout: 'Checkout',
      yourOrder: 'Your order', menu: 'Menu', clear: 'Clear', whereQ: 'For here or to go?', here: 'For here', togo: 'To go',
      nameQ: "What's your name?", optional: 'optional', namePh: 'Your name', invent: 'Make one up', total: 'Total', next: 'Continue',
      back: 'Back', confirm: 'Confirm order', payAtBar: 'You pay at the counter', showBarista: 'Show this order to the barista',
      restart: 'Start over', restartAsk: 'Start over?', done: 'Done', choose: 'Choose language', remove: 'Remove', swipeHint: 'Swipe left to remove',
      clearAsk: 'Clear the order?', yesClear: 'Yes, clear', no: 'No', pickWhere: 'Choose: for here or to go',
      until: 'until {t}', pctUntil: '−{p}% until {t}', pctToday: '−{p}% today', save: 'You save {s}', grace: 'Discounted price kept until 22:10',
    },
    cats: ['Coffee', 'Hot drinks', 'Tea', 'Lemonades', 'Iced drinks'],
  },
};
export let lang = 'ru';
/** The guest's language: UI and CATS names are rewritten in place (everything reads them at render time). */
export function setLang(l) {
  lang = LANG[l] ? l : 'ru';
  Object.assign(UI, RU_UI, LANG[lang]?.ui);
  CATS.forEach((c, i) => (c.name = LANG[lang]?.cats[i] ?? RU_CATS[i]));
}

// ---- pricing (whole tenge), as data.ts ----
export const MAX_QTY = 20;
export const NAME_MAX = 24;
export const lineKey = (pid, size, mods) => [pid, size, ...[...mods].sort()].join('|');
// ---- discounts (variant «Тихая цена»): only the size price is cut, options stay full; per cup, rounded DOWN to 10 ₸ ----
// `evening` rules run while promo.evening is on (the toolbar's «Скидка 20:00», or the clock at 20:00 / 22:00).
const DISCOUNTS = [
  { pct: 20, cats: ['cold', 'lemonade'], evening: true, until: '22:00' },
  { pct: 15, pids: ['raf'] }, // all day
];
export const promo = { evening: false };
// shortcut: the stop-list comes from the URL (?stop=raf); the real kiosk has admin's «Сегодня нет»
export const STOP = new Set(new URLSearchParams(globalThis.location?.search ?? '').getAll('stop'));
const ruleOf = (pid, any) => {
  const p = productById[pid];
  return DISCOUNTS.find((d) => (any || !d.evening || promo.evening) && (d.cats?.includes(p.cat) || d.pids?.includes(pid)));
};
/** The discount that applies to the drink now ({ pct, until? }), or undefined. A stop-listed drink never has one. */
export const discountOf = (pid) => (STOP.has(pid) ? undefined : ruleOf(pid));
/** The evening rule this drink would get (the card reserves its «до 22:00» line, so it never jumps). */
export const timedRule = (pid) => { const d = ruleOf(pid, true); return d?.evening && !STOP.has(pid) ? d : undefined; };
export const cut = (price, pct) => Math.floor((price * (100 - pct)) / 1000) * 10;
/** A cart line's discount: the live one, else the one it kept at switch-off (l.keep, the grace rule). */
export const linePct = (l) => discountOf(l.pid)?.pct ?? l.keep ?? 0;
const modsPrice = (l) => l.mods.reduce((s, id) => s + modById[id].price, 0);
export const fullUnit = (l) => productById[l.pid].sizes[l.size].price + modsPrice(l);
export const unitPrice = (l) => {
  const base = productById[l.pid].sizes[l.size].price;
  const pct = linePct(l);
  return (pct ? cut(base, pct) : base) + modsPrice(l);
};
export const cartTotal = (lines) => lines.reduce((s, l) => s + unitPrice(l) * l.qty, 0);
export const cartFull = (lines) => lines.reduce((s, l) => s + fullUnit(l) * l.qty, 0);
export const cartCount = (lines) => lines.reduce((s, l) => s + l.qty, 0);

export function addLine(lines, pid, size, mods, qty = 1) {
  const key = lineKey(pid, size, mods);
  const hit = lines.find((x) => x.key === key);
  if (hit) return lines.map((x) => (x === hit ? { ...x, qty: Math.min(MAX_QTY, x.qty + qty) } : x));
  return [...lines, { key, pid, size, mods: [...mods], qty: Math.min(MAX_QTY, qty) }];
}

/** A single-choice group swaps, a full group drops its oldest pick. */
export function toggleMod(selected, id) {
  if (selected.includes(id)) return selected.filter((x) => x !== id);
  const g = modById[id].group;
  const same = selected.filter((x) => modById[x].group === g);
  const drop = same.length >= GROUPS[g].max ? same[0] : undefined;
  return [...selected.filter((x) => x !== drop), id];
}

const TICKET_PREFIX = { tea: 'Чай ', lemonade: 'Лимонад ' };
export const ticketName = (p) => (TICKET_PREFIX[p.cat] ?? '') + p.name;
export const ticketMod = (m) => m.name + (m.group === 'milk' ? ' молоко' : '');

// Narrow no-break spaces: a price never wraps.
export const tenge = (n) => n.toLocaleString('ru-RU').replace(/\s/g, ' ') + ' ₸';

export function drinks(n) {
  if (lang === 'kk') return `${n} сусын`;
  if (lang === 'en') return `${n} drink${n === 1 ? '' : 's'}`;
  const m10 = n % 10, m100 = n % 100;
  const w = m10 === 1 && m100 !== 11 ? 'напиток' : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? 'напитка' : 'напитков';
  return `${n} ${w}`;
}

const RU_ADJ = [['Меткий', 'Меткая'], ['Зоркий', 'Зоркая'], ['Тихий', 'Тихая'], ['Быстрый', 'Быстрая'], ['Храбрый', 'Храбрая'], ['Ловкий', 'Ловкая'], ['Степной', 'Степная'], ['Золотой', 'Золотая'], ['Бодрый', 'Бодрая']];
const RU_NOUN = [['Лучник', 0], ['Барсук', 0], ['Сокол', 0], ['Беркут', 0], ['Барс', 0], ['Ёж', 0], ['Филин', 0], ['Тетива', 1], ['Стрела', 1], ['Лиса', 1], ['Сова', 1], ['Куница', 1]];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const KK_ADJ = ['Мерген', 'Жылдам', 'Батыл', 'Зерек', 'Сергек', 'Шапшаң'];
const KK_NOUN = ['Бүркіт', 'Сұңқар', 'Барыс', 'Құлан', 'Қасқыр', 'Тұлпар', 'Кірпі', 'Үкі', 'Тиін'];
const EN_ADJ = ['Swift', 'Silent', 'Keen', 'Bold', 'Lucky', 'Steady', 'Golden', 'Clever'];
const EN_NOUN = ['Archer', 'Falcon', 'Badger', 'Fox', 'Arrow', 'Owl', 'Hedgehog', 'Eagle', 'Hawk'];
export function inventName() {
  if (lang === 'kk') return `${pick(KK_ADJ)} ${pick(KK_NOUN)}`;
  if (lang === 'en') return `${pick(EN_ADJ)} ${pick(EN_NOUN)}`;
  const [noun, g] = pick(RU_NOUN);
  return `${pick(RU_ADJ)[g]} ${noun}`;
}

/** Card photo, and the sheet's big photo (falls back to the card file). */
export const photo = (p, big) => `assets/photos/${p.id}${big && p.big ? '-big' : ''}.webp`;
export const HEROES = ['hero-1', 'hero-3', 'hero-4'];

// ---- self-check of the discount maths (runs once at load; read the console) --------------------------------------
{
  const was = promo.evening;
  const stopped = [...STOP];
  STOP.clear(); // the sums below assume nothing is stop-listed (?stop=… in the URL)
  promo.evening = true;
  const L = (pid, size = 0, mods = []) => ({ pid, size, mods, qty: 1 });
  const want = { 'red-arrow': 1110, 'lem-kiwi': 1110, 'iced-latte': 1110, 'iced-americano': 950, 'iced-matcha': 1030 };
  for (const [pid, v] of Object.entries(want)) console.assert(unitPrice(L(pid)) === v, `disc: ${pid} → ${v}`, unitPrice(L(pid)));
  console.assert(unitPrice(L('raf', 0)) === 1180 && unitPrice(L('raf', 1)) === 1350, 'disc: Раф 1180 / 1350');
  console.assert(unitPrice(L('iced-latte', 0, ['m-oat'])) === 1110 + 690, 'disc: options stay full price');
  console.assert(unitPrice({ ...L('red-arrow'), qty: 3 }) * 3 === 3330, 'disc: per cup, then × qty');
  const cart = [L('red-arrow'), L('iced-latte'), L('raf')];
  console.assert(cartFull(cart) === 4170 && cartTotal(cart) === 3400, 'disc: sample cart 4 170 → 3 400 (−770)', cartFull(cart), cartTotal(cart));
  console.assert(!discountOf('latte') && !discountOf('espresso'), 'disc: no discount on the rest');
  STOP.add('raf');
  console.assert(!discountOf('raf') && unitPrice(L('raf')) === 1390, 'disc: a stop-listed Раф loses its −15%');
  STOP.delete('raf');
  promo.evening = false;
  console.assert(unitPrice(L('red-arrow')) === 1390 && unitPrice({ ...L('red-arrow'), keep: 20 }) === 1110, 'disc: off at 22:00, a kept line keeps it');
  promo.evening = was;
  stopped.forEach((id) => STOP.add(id));
}
