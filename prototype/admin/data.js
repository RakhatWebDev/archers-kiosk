// The admin prototype's menu: copied from ../motion/data.js (itself from the kiosk's src/data.ts). Prices are the demo's starting point;
// the admin's own edits live in localStorage (see admin.js), this file is never written.

const two = (a, b) => [{ ml: 350, price: a }, { ml: 450, price: b }];
const one = (price, ml) => [{ ml, price }];

export const CATS = [
  { id: 'coffee', name: 'Кофе' },
  { id: 'hot', name: 'Горячие напитки' },
  { id: 'tea', name: 'Чаи' },
  { id: 'lemonade', name: 'Лимонады' },
  { id: 'cold', name: 'Холодные напитки' },
];

export const PRODUCTS = [
  { id: 'espresso', cat: 'coffee', name: 'Эспрессо', desc: 'Чистый крепкий кофе', sizes: [{ ml: 30, price: 650 }, { ml: 60, price: 750 }] },
  { id: 'americano', cat: 'coffee', name: 'Американо', desc: 'Эспрессо и горячая вода', sizes: two(1190, 1290) },
  { id: 'cappuccino', cat: 'coffee', name: 'Капучино', desc: 'Эспрессо и плотная молочная пена', sizes: two(1290, 1390) },
  { id: 'latte', cat: 'coffee', name: 'Латте', desc: 'Эспрессо и много молока', sizes: two(1290, 1390) },
  { id: 'raf', cat: 'coffee', name: 'Раф', desc: 'Эспрессо, взбитый со сливками и ванильным сахаром', sizes: two(1390, 1590), badge: 'Хит' },
  { id: 'mocha', cat: 'coffee', name: 'Мокко', desc: 'Эспрессо, шоколад и молоко', sizes: two(1490, 1590) },
  { id: 'flatwhite', cat: 'coffee', name: 'Флэт уайт', desc: 'Двойной эспрессо и немного молока, вкус кофе ярче', sizes: one(1150, 200) },
  { id: 'hotchoc', cat: 'hot', name: 'Горячий шоколад', desc: 'Густой шоколад на молоке', sizes: two(1090, 1290) },
  { id: 'matchalatte', cat: 'hot', name: 'Латте матча', desc: 'Японский зелёный чай матча с молоком', sizes: two(1190, 1390) },
  { id: 'tea-orange', cat: 'tea', name: 'Апельсин-малина', desc: 'Чай с апельсином и малиной', sizes: two(990, 1190) },
  { id: 'tea-tashkent', cat: 'tea', name: 'Ташкентский', desc: 'Зелёный чай с лимоном и мятой', sizes: two(990, 1190) },
  { id: 'tea-kazakh', cat: 'tea', name: 'Казахский', desc: 'Чёрный чай с молоком', sizes: two(990, 1190) },
  { id: 'red-arrow', cat: 'lemonade', name: 'Красная стрела', desc: 'Фирменный ягодный лимонад', sizes: one(1390, 450), badge: 'Хит' },
  { id: 'lem-kiwi', cat: 'lemonade', name: 'Киви-мята', desc: 'Лимонад с киви и мятой', sizes: one(1390, 450) },
  { id: 'iced-latte', cat: 'cold', name: 'Айс латте', desc: 'Эспрессо, молоко и лёд', sizes: one(1390), badge: 'Хит' },
  { id: 'iced-americano', cat: 'cold', name: 'Айс американо', desc: 'Эспрессо, холодная вода и лёд', sizes: one(1190) },
  { id: 'iced-matcha', cat: 'cold', name: 'Айс матча', desc: 'Матча, молоко и лёд', sizes: one(1290) },
];

export const productById = Object.fromEntries(PRODUCTS.map((p) => [p.id, p]));
export const photo = (p) => `photos/${p.id}.webp`;
export const sizeLabel = (s) => (s.ml ? `${s.ml} мл` : 'Цена');
