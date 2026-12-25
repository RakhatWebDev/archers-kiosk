// Menu, modifiers, UI texts and pure pricing. Prices are from the paper menu (2026-11-30).
// Kazakh texts and drink descriptions are drafts: a native speaker and the owner must proofread them.
import { discounted, pctOf, type Rule } from './discount.ts'

export type Lang = 'kk' | 'ru' | 'en'
export type L = Record<Lang, string>
export type CatId = 'coffee' | 'hot' | 'tea' | 'lemonade' | 'cold' | 'smoothie' | 'shake'
export type GroupId = 'milk' | 'syrup' | 'extra'

export type Art = {
  v: 'cup' | 'espresso' | 'mug' | 'glass' | 'tall'
  c?: string[] // liquid layers, bottom to top
  foam?: string // drink surface for cups
  art?: boolean // latte art
  ice?: boolean
  top?: boolean // whipped cream / ice cream on top
  g?: 'lemon' | 'orange' | 'berry' | 'cherry' | 'kiwi' | 'pineapple'
}
export type Size = { ml?: number; price: number; id?: number } // id: product_sizes.id, server menu only
export type Product = {
  id: string
  cat: CatId
  name: L
  desc: L
  sizes: Size[]
  mods?: GroupId[]
  badge?: 'hit' | 'season'
  art: Art
  off?: boolean // stop-list
  disc?: Rule // its discount (product_discounts), for all sizes; absent = none
  shop?: Rule // «Скидка на все напитки» (settings.shop_discount), the same on every drink; the larger of the two holds
  photo?: string // products.photo: a menu-photos Storage URL or a bundled photo's name; absent = photos/<id>.webp
  ticket?: string // products.ticket_name: the barista's name for it; absent = ticketName's default
}
export type Mod = { id: string; group: GroupId; name: L; price: number; off?: boolean }
export type Menu = { cats: { id: CatId; name: L }[]; groups: Record<GroupId, { name: L; max: number }>; mods: Mod[]; products: Product[] }

const l = (ru: string, kk: string, en: string): L => ({ ru, kk, en })
const two = (a: number, b: number): Size[] => [{ ml: 350, price: a }, { ml: 450, price: b }]
const one = (price: number, ml?: number): Size[] => [{ ml, price }]

const MILKY: GroupId[] = ['milk', 'syrup']

/** The prototype menu: the demo, the tests and the database seed start from it. */
export const SEED: Menu = {
  cats: [
    { id: 'coffee', name: l('Кофе', 'Кофе', 'Coffee') },
    { id: 'hot', name: l('Горячие напитки', 'Ыстық сусындар', 'Hot drinks') },
    { id: 'tea', name: l('Чаи', 'Шайлар', 'Tea') },
    { id: 'lemonade', name: l('Лимонады', 'Лимонадтар', 'Lemonades') },
    { id: 'cold', name: l('Холодные напитки', 'Салқын сусындар', 'Iced drinks') },
    { id: 'smoothie', name: l('Смузи', 'Смузи', 'Smoothies') },
    { id: 'shake', name: l('Милкшейки', 'Милкшейктер', 'Milkshakes') },
  ],

  groups: {
    milk: { name: l('Молоко', 'Сүт', 'Milk'), max: 1 },
    syrup: { name: l('Сироп', 'Сироп', 'Syrup'), max: 2 },
    extra: { name: l('Дополнительно', 'Қосымша', 'Extras'), max: 2 },
  },

  // Syrup flavours and milk types are placeholders until the owner sends the real list.
  mods: [
    { id: 'm-oat', group: 'milk', name: l('Овсяное', 'Сұлы сүті', 'Oat'), price: 690 },
    { id: 'm-coco', group: 'milk', name: l('Кокосовое', 'Кокос сүті', 'Coconut'), price: 690 },
    { id: 'm-almond', group: 'milk', name: l('Миндальное', 'Бадам сүті', 'Almond'), price: 690 },
    { id: 'm-lf', group: 'milk', name: l('Безлактозное', 'Лактозасыз сүт', 'Lactose-free'), price: 690 },
    { id: 's-vanilla', group: 'syrup', name: l('Ваниль', 'Ваниль', 'Vanilla'), price: 150 },
    { id: 's-caramel', group: 'syrup', name: l('Карамель', 'Карамель', 'Caramel'), price: 150 },
    { id: 's-salted', group: 'syrup', name: l('Солёная карамель', 'Тұзды карамель', 'Salted caramel'), price: 150 },
    { id: 's-hazel', group: 'syrup', name: l('Лесной орех', 'Орман жаңғағы', 'Hazelnut'), price: 150 },
    { id: 's-coco', group: 'syrup', name: l('Кокос', 'Кокос', 'Coconut'), price: 150 },
    { id: 'e-milk', group: 'extra', name: l('Молоко', 'Сүт', 'Milk'), price: 200 },
    { id: 'e-lemon', group: 'extra', name: l('Лимон', 'Лимон', 'Lemon'), price: 200 },
  ],

  products: [
    // Кофе
    { id: 'espresso', cat: 'coffee', name: l('Эспрессо', 'Эспрессо', 'Espresso'), desc: l('Чистый крепкий кофе', 'Таза қою кофе', 'Pure, strong coffee'), sizes: [{ ml: 30, price: 650 }, { ml: 60, price: 750 }], mods: ['extra'], art: { v: 'espresso' } },
    { id: 'americano', cat: 'coffee', name: l('Американо', 'Американо', 'Americano'), desc: l('Эспрессо и горячая вода', 'Эспрессо және ыстық су', 'Espresso topped up with hot water'), sizes: two(1190, 1290), mods: ['syrup', 'extra'], art: { v: 'cup', foam: '#4A2A18' } },
    { id: 'cappuccino', cat: 'coffee', name: l('Капучино', 'Капучино', 'Cappuccino'), desc: l('Эспрессо и плотная молочная пена', 'Эспрессо және қою сүт көбігі', 'Espresso with dense milk foam'), sizes: two(1290, 1390), mods: MILKY, art: { v: 'cup', foam: '#E3CCAE', art: true } },
    { id: 'latte', cat: 'coffee', name: l('Латте', 'Латте', 'Latte'), desc: l('Эспрессо и много молока', 'Эспрессо және көп сүт', 'Espresso with plenty of steamed milk'), sizes: two(1290, 1390), mods: MILKY, art: { v: 'cup', foam: '#D2AE85', art: true } },
    { id: 'raf', cat: 'coffee', name: l('Раф', 'Раф', 'Raf'), desc: l('Эспрессо, взбитый со сливками и ванильным сахаром', 'Кілегей мен ванильді қантпен көпіртілген эспрессо', 'Espresso whipped with cream and vanilla sugar'), sizes: two(1390, 1590), mods: ['syrup'], badge: 'hit', art: { v: 'cup', foam: '#EEDDC3' } },
    { id: 'mocha', cat: 'coffee', name: l('Мокко', 'Мокко', 'Mocha'), desc: l('Эспрессо, шоколад и молоко', 'Эспрессо, шоколад және сүт', 'Espresso, chocolate and milk'), sizes: two(1490, 1590), mods: MILKY, art: { v: 'cup', foam: '#7A4A2E', art: true } },
    { id: 'flatwhite', cat: 'coffee', name: l('Флэт уайт', 'Флэт уайт', 'Flat white'), desc: l('Двойной эспрессо и немного молока, вкус кофе ярче', 'Қос эспрессо және аз сүт, кофе дәмі айқынырақ', 'Double espresso, less milk, bolder taste'), sizes: one(1150, 200), mods: MILKY, art: { v: 'cup', foam: '#B9875A', art: true } },
    // Горячие напитки
    { id: 'hotchoc', cat: 'hot', name: l('Горячий шоколад', 'Ыстық шоколад', 'Hot chocolate'), desc: l('Густой шоколад на молоке', 'Сүтке дайындалған қою шоколад', 'Thick chocolate made with milk'), sizes: two(1090, 1290), mods: MILKY, art: { v: 'cup', foam: '#5A2E1C' } },
    { id: 'cocoa', cat: 'hot', name: l('Какао', 'Какао', 'Cocoa'), desc: l('Какао на молоке', 'Сүтке дайындалған какао', 'Cocoa made with milk'), sizes: two(1290, 1490), mods: MILKY, art: { v: 'cup', foam: '#8B5A3C' } },
    { id: 'gluhwein', cat: 'hot', name: l('Глинтвейн', 'Глинтвейн', 'Mulled wine'), desc: l('Горячий напиток с пряностями и фруктами', 'Дәмдеуіштер мен жемістер қосылған ыстық сусын', 'Hot spiced drink with fruit'), sizes: two(1290, 1490), badge: 'season', art: { v: 'mug', c: ['#7A1426'], g: 'orange' } },
    { id: 'matchalatte', cat: 'hot', name: l('Латте матча', 'Матча латте', 'Matcha latte'), desc: l('Японский зелёный чай матча с молоком', 'Сүт қосылған жапон матча шайы', 'Japanese matcha green tea with milk'), sizes: two(1190, 1390), mods: MILKY, art: { v: 'cup', foam: '#A9C77D', art: true } },
    // Чаи
    { id: 'tea-orange', cat: 'tea', name: l('Апельсин-малина', 'Апельсин-таңқурай', 'Orange & raspberry'), desc: l('Чай с апельсином и малиной', 'Апельсин мен таңқурай қосылған шай', 'Tea with orange and raspberry'), sizes: two(990, 1190), art: { v: 'mug', c: ['#D9642B'], g: 'berry' } },
    { id: 'tea-pineapple', cat: 'tea', name: l('Ананасовый', 'Ананас шайы', 'Pineapple tea'), desc: l('Чай с кусочками ананаса', 'Ананас қосылған шай', 'Tea with pineapple pieces'), sizes: two(990, 1190), art: { v: 'mug', c: ['#E3A832'], g: 'pineapple' } },
    { id: 'tea-tashkent', cat: 'tea', name: l('Ташкентский', 'Ташкент шайы', 'Tashkent tea'), desc: l('Зелёный чай с лимоном и мятой', 'Лимон мен жалбыз қосылған көк шай', 'Green tea with lemon and mint'), sizes: two(990, 1190), art: { v: 'mug', c: ['#C9B44E'], g: 'lemon' } },
    { id: 'tea-kazakh', cat: 'tea', name: l('Казахский', 'Қазақ шайы', 'Kazakh tea'), desc: l('Чёрный чай с молоком', 'Сүт қосылған қара шай', 'Black tea with milk'), sizes: two(990, 1190), art: { v: 'mug', c: ['#B07A4E'] } },
    { id: 'tea-fruit', cat: 'tea', name: l('Фруктовый', 'Жеміс шайы', 'Fruit tea'), desc: l('Чай с фруктами и ягодами', 'Жемістер мен жидектер қосылған шай', 'Tea with fruit and berries'), sizes: two(990, 1190), art: { v: 'mug', c: ['#B8322F'], g: 'berry' } },
    // Лимонады
    { id: 'red-arrow', cat: 'lemonade', name: l('Красная стрела', 'Қызыл жебе', 'Red Arrow'), desc: l('Фирменный ягодный лимонад', 'Фирмалық жидек лимонады', 'Our signature berry lemonade'), sizes: one(1390, 450), badge: 'hit', art: { v: 'glass', c: ['#C8283C'], ice: true, g: 'berry' } },
    { id: 'tropic-archer', cat: 'lemonade', name: l('Тропический лучник', 'Тропикалық мерген', 'Tropical Archer'), desc: l('Фирменный лимонад с тропическими фруктами', 'Тропикалық жемістер қосылған фирмалық лимонад', 'Our signature tropical fruit lemonade'), sizes: one(1390, 450), art: { v: 'glass', c: ['#F09A2E', '#F6C85F'], ice: true, g: 'pineapple' } },
    { id: 'lem-raspberry', cat: 'lemonade', name: l('Малиновый', 'Таңқурай', 'Raspberry'), desc: l('Лимонад с малиной', 'Таңқурай қосылған лимонад', 'Lemonade with raspberry'), sizes: one(1390, 450), art: { v: 'glass', c: ['#D6336C'], ice: true, g: 'berry' } },
    { id: 'lem-cherry', cat: 'lemonade', name: l('Вишнёвый', 'Шие', 'Cherry'), desc: l('Лимонад с вишней', 'Шие қосылған лимонад', 'Lemonade with cherry'), sizes: one(1390, 450), art: { v: 'glass', c: ['#8E1B2E'], ice: true, g: 'cherry' } },
    { id: 'lem-kiwi', cat: 'lemonade', name: l('Киви-мята', 'Киви-жалбыз', 'Kiwi & mint'), desc: l('Лимонад с киви и мятой', 'Киви мен жалбыз қосылған лимонад', 'Lemonade with kiwi and mint'), sizes: one(1390, 450), art: { v: 'glass', c: ['#9CC94C'], ice: true, g: 'kiwi' } },
    // Холодные напитки (объём в меню не указан)
    { id: 'iced-latte', cat: 'cold', name: l('Айс латте', 'Айс латте', 'Iced latte'), desc: l('Эспрессо, молоко и лёд', 'Эспрессо, сүт және мұз', 'Espresso, milk and ice'), sizes: one(1390), mods: MILKY, badge: 'hit', art: { v: 'glass', c: ['#EADBC8', '#8A5A3B'], ice: true } },
    { id: 'iced-americano', cat: 'cold', name: l('Айс американо', 'Айс американо', 'Iced americano'), desc: l('Эспрессо, холодная вода и лёд', 'Эспрессо, суық су және мұз', 'Espresso, cold water and ice'), sizes: one(1190), mods: ['syrup', 'extra'], art: { v: 'glass', c: ['#3B2416'], ice: true } },
    { id: 'bumble', cat: 'cold', name: l('Бамбл кофе', 'Бамбл кофе', 'Bumble coffee'), desc: l('Эспрессо, апельсиновый сок и карамель со льдом', 'Эспрессо, апельсин шырыны және карамель, мұзбен', 'Espresso, orange juice and caramel over ice'), sizes: one(1590), art: { v: 'glass', c: ['#F0A23A', '#5A3420'], ice: true, g: 'orange' } },
    { id: 'iced-urbech', cat: 'cold', name: l('Айс урбеч', 'Айс урбеч', 'Iced urbech'), desc: l('Холодный напиток с урбечем, пастой из орехов и семян', 'Урбеч (жаңғақ пен дән пастасы) қосылған салқын сусын', 'Iced drink with urbech, a nut and seed paste'), sizes: one(1990), art: { v: 'glass', c: ['#C9A27A'], ice: true } },
    { id: 'espresso-tonic', cat: 'cold', name: l('Эспрессо тоник', 'Эспрессо тоник', 'Espresso tonic'), desc: l('Эспрессо и тоник со льдом', 'Эспрессо мен тоник, мұзбен', 'Espresso and tonic over ice'), sizes: one(1490), art: { v: 'glass', c: ['#E6E0CC', '#6E4128'], ice: true, g: 'lemon' } },
    { id: 'iced-matcha', cat: 'cold', name: l('Айс матча', 'Айс матча', 'Iced matcha'), desc: l('Матча, молоко и лёд', 'Матча, сүт және мұз', 'Matcha, milk and ice'), sizes: one(1290), mods: MILKY, art: { v: 'glass', c: ['#EADBC8', '#8DB360'], ice: true } },
    { id: 'frappe', cat: 'cold', name: l('Фраппе', 'Фраппе', 'Frappé'), desc: l('Кофе, взбитый со льдом', 'Мұзбен көпіртілген кофе', 'Coffee blended with ice'), sizes: one(1890), mods: MILKY, art: { v: 'tall', c: ['#B08463'], top: true } },
    { id: 'glace', cat: 'cold', name: l('Гляссе', 'Гляссе', 'Coffee glacé'), desc: l('Кофе с шариком мороженого', 'Балмұздақ қосылған кофе', 'Coffee with a scoop of ice cream'), sizes: one(1890), mods: ['syrup'], art: { v: 'tall', c: ['#5A3420'], top: true } },
    // Смузи
    { id: 'green-arrow', cat: 'smoothie', name: l('Зелёная стрела', 'Жасыл жебе', 'Green Arrow'), desc: l('Фирменный зелёный смузи', 'Фирмалық жасыл смузи', 'Our signature green smoothie'), sizes: one(1690, 450), art: { v: 'tall', c: ['#7FAF3B'], g: 'kiwi' } },
    { id: 'berry-target', cat: 'smoothie', name: l('Ягодная мишень', 'Жидек нысанасы', 'Berry Target'), desc: l('Фирменный ягодный смузи', 'Фирмалық жидекті смузи', 'Our signature berry smoothie'), sizes: one(1690, 450), art: { v: 'tall', c: ['#9B2747'], g: 'berry' } },
    // Милкшейки
    { id: 'shake-plombir', cat: 'shake', name: l('Пломбир', 'Пломбир', 'Ice cream'), desc: l('Молочный коктейль с пломбиром', 'Пломбир қосылған сүт коктейлі', 'Milkshake with vanilla ice cream'), sizes: one(1590, 450), art: { v: 'tall', c: ['#F3E9D8'], top: true } },
    { id: 'shake-choc', cat: 'shake', name: l('Шоколадный', 'Шоколадты', 'Chocolate'), desc: l('Шоколадный молочный коктейль', 'Шоколадты сүт коктейлі', 'Chocolate milkshake'), sizes: one(1590, 450), art: { v: 'tall', c: ['#6B3F2A'], top: true } },
    { id: 'shake-straw', cat: 'shake', name: l('Клубничный', 'Құлпынай', 'Strawberry'), desc: l('Клубничный молочный коктейль', 'Құлпынайлы сүт коктейлі', 'Strawberry milkshake'), sizes: one(1590, 450), art: { v: 'tall', c: ['#F08FA0'], top: true, g: 'berry' } },
    { id: 'shake-banana', cat: 'shake', name: l('Банановый', 'Банан', 'Banana'), desc: l('Банановый молочный коктейль', 'Бананды сүт коктейлі', 'Banana milkshake'), sizes: one(1590, 450), art: { v: 'tall', c: ['#F3DE8A'], top: true } },
  ],
}

// The live menu. setMenu() reassigns these bindings, so every importer and price function reads the new menu.
export let CATS: Menu['cats'], GROUPS: Menu['groups'], MODS: Mod[], PRODUCTS: Product[]
export let productById: Record<string, Product> = {}, modById: Record<string, Mod> = {}
// Sizes (by product_sizes.id) that left the menu while this kiosk ran: an open cart line still names and prices its cup.
let goneSizes: Record<number, Size> = {}
/**
 * A drink, size or option archived while the kiosk runs stays in productById / modById (not in PRODUCTS / MODS),
 * marked off: a guest's open cart line turns «Сегодня нет» like a stop-listed one instead of vanishing mid-order.
 */
export function setMenu(m: Menu) {
  const live = new Set(m.products.flatMap((p) => p.sizes.map((s) => s.id)))
  for (const p of Object.values(productById)) for (const s of p.sizes) if (s.id !== undefined && !live.has(s.id)) goneSizes[s.id] = s
  for (const id of live) if (id !== undefined) delete goneSizes[id]
  const ghosts = <T extends { id: string }>(was: Record<string, T>, now: T[]) => {
    const ids = new Set(now.map((x) => x.id))
    return Object.values(was).filter((x) => !ids.has(x.id)).map((x): [string, T] => [x.id, { ...x, off: true }])
  }
  CATS = m.cats
  GROUPS = m.groups
  MODS = m.mods
  PRODUCTS = m.products
  productById = Object.fromEntries([...ghosts(productById, PRODUCTS), ...PRODUCTS.map((p): [string, Product] => [p.id, p])])
  modById = Object.fromEntries([...ghosts(modById, MODS), ...MODS.map((x): [string, Mod] => [x.id, x])])
}
setMenu(SEED)

/** Drinks without options go to the cart in one tap. */
export const isQuick = (p: Product) => !p.mods?.length

// ---------- server clock ----------
// sync.ts sets the offset from rpc('server_now'), so a discount window opens and closes on the server's clock, not the iPad's.
export let clockOffset = 0
export const serverNow = () => Date.now() + clockOffset
export function setClockOffset(ms: number) {
  clockOffset = ms
}

// ---------- pricing (whole tenge) ----------
// at: server ms when the line was added. A line keeps that moment's price (the grace rule): a discount in the cart
// stays after its window ends, and place_order prices the line at the same moment (p_lines[].priced_at).
// pct, base: the size's discount % and list price at `at`, so an admin edit (a rule switched off, a new price) never
// raises an open cart. sid: the size's product_sizes.id (server menu only); the editor may move a size's index.
// Lines saved before the snapshot have none of the three and are priced from the menu as before.
export type CartLine = { key: string; pid: string; size: number; mods: string[]; qty: number; at: number; pct?: number; base?: number; sid?: number }
// The same limits as place_order: past them the server refuses the whole order.
export const MAX_QTY = 20
export const MAX_LINES = 30
export const NAME_MAX = 16 // the keyboard stops here; place_order still allows 24 (old clients)
export const NOTE_MAX = 80

export const lineKey = (pid: string, size: number, mods: string[]) => [pid, size, ...[...mods].sort()].join('|')

/** The drink's discount % at a moment, its own or the shop's; a stop-listed drink never shows one. */
export const pctAt = (p: Product, at: number) => (p.off ? 0 : Math.max(pctOf(p.disc, at), pctOf(p.shop, at)))

// A guest who opened the menu at 21:58 and taps «В заказ» at 22:01 gets the price they came to: their visit began while the
// discount was on. So a drink is priced at the beginning of the visit when its discount was larger then, and else at this
// moment. The line keeps that moment (`at`), and place_order prices it by the same one.
let visit: number | null = null
export const startVisit = (at = serverNow()) => { visit = at }
export const endVisit = () => { visit = null }
/** The moment this drink is priced at for the guest at the kiosk now. */
export function priceMoment(p: Product | undefined): number {
  const now = serverNow()
  return visit !== null && p && pctAt(p, visit) > pctAt(p, now) ? visit : now
}
/** The drink's discount % for that guest. */
export const pctNow = (p: Product) => pctAt(p, priceMoment(p))
/** «Скидка на все напитки» for that guest, in %; 0 = none now. */
export const shopPct = () => { const r = PRODUCTS[0]?.shop; return Math.max(pctOf(r, serverNow()), visit === null ? 0 : pctOf(r, visit)) }

/** One cup of a size at a moment, without modifiers: only the size price is discounted. */
export const sizePrice = (p: Product, i: number, at = priceMoment(p)) => discounted(p.sizes[i].price, pctAt(p, at))

type Priced = Pick<CartLine, 'pid' | 'size' | 'mods'> & Partial<Pick<CartLine, 'at' | 'pct' | 'base'>>
const modsPrice = (mods: string[]) => mods.reduce((s, id) => s + modById[id].price, 0)
/** The line's discount % and list price: its snapshot, or the menu's at its moment (now when it has none). */
export const linePct = (l: Priced) => l.pct ?? pctAt(productById[l.pid], l.at ?? priceMoment(productById[l.pid]))
export const lineBase = (l: Priced) => l.base ?? productById[l.pid].sizes[l.size].price
/** One cup: the size price discounted, the modifiers at today's full price. */
export const unitPrice = (l: Priced) => discounted(lineBase(l), linePct(l)) + modsPrice(l.mods)
/** One cup without any discount: the struck-through price. */
export const listPrice = (l: Priced) => lineBase(l) + modsPrice(l.mods)
export const cartTotal = (lines: CartLine[]) => lines.reduce((s, l) => s + unitPrice(l) * l.qty, 0)
export const cartCount = (lines: CartLine[]) => lines.reduce((s, l) => s + l.qty, 0)
/** «Вы экономите N ₸»: list minus discounted, over every line. */
export const cartSaving = (lines: CartLine[]) => lines.reduce((s, l) => s + (listPrice(l) - unitPrice(l)) * l.qty, 0)

/**
 * The cart bar, «Итого» and «Вы экономите»: count, total and saving over the lines the guest can still order. A
 * stop-listed line shows no price, so it counts in none of them (the bar and the cart always agree).
 */
export function cartSums(lines: CartLine[]) {
  const ok = lines.filter((l) => !lineOff(l))
  return { count: cartCount(ok), total: cartTotal(ok), saving: cartSaving(ok), anyOff: ok.length !== lines.length }
}

/** Which drinks are discounted at this moment: a changed signature means a window opened or closed (one re-render). */
export const pctSignature = (at?: number) => PRODUCTS.map((p) => pctAt(p, at ?? priceMoment(p))).join()

/** What addLine stamps on a new line of this drink at `at`. */
function snap(pid: string, size: number, at: number): Pick<CartLine, 'pct' | 'base' | 'sid'> {
  const p = productById[pid], s = p?.sizes?.[size]
  return s ? { pct: pctAt(p, at), base: s.price, sid: s.id } : {}
}
const samePrice = (l: CartLine, at: number) => {
  const s = snap(l.pid, l.size, at)
  return s.base === undefined || (linePct(l) === s.pct && lineBase(l) === s.base)
}

/**
 * The line a cup of this drink added at `at` joins: the same drink, size and options AND the same discount % and
 * list price now as that line's own snapshot. A drink added after its window ended (or before it opened), or after
 * the admin changed its price, gets a line of its own.
 */
export function mergeTarget(lines: CartLine[], pid: string, size: number, mods: string[], at = priceMoment(productById[pid])): CartLine | undefined {
  const key = lineKey(pid, size, mods)
  return lines.find((x) => x.key.split('@')[0] === key && samePrice(x, at))
}

const freeKey = (lines: CartLine[], base: string, at: number) => {
  let key = base
  for (let n = at; lines.some((x) => x.key === key); n++) key = `${base}@${n}`
  return key
}

/**
 * Merge into the matching line (it keeps its own `at`) or append; a line stops at MAX_QTY, the cart at MAX_LINES lines.
 * A second line of the same drink at another price gets the key `<lineKey>@<at>`, so keys stay unique.
 */
export function addLine(lines: CartLine[], pid: string, size: number, mods: string[], qty = 1, at = priceMoment(productById[pid])): CartLine[] {
  const hit = mergeTarget(lines, pid, size, mods, at)
  if (hit) return lines.map((x) => (x === hit ? { ...x, qty: Math.min(MAX_QTY, x.qty + qty) } : x))
  if (lines.length >= MAX_LINES) return lines
  const key = freeKey(lines, lineKey(pid, size, mods), at)
  return [...lines, { key, pid, size, mods: [...mods], qty: Math.min(MAX_QTY, qty), at, ...snap(pid, size, at) }]
}

/**
 * «+» / «−» on a cart line. «−» takes a cup off (the line goes at 0). «+» adds a cup at the line's own price only
 * while that price still holds; otherwise the cup goes to a separate line at today's price (via addLine).
 */
export function stepLine(lines: CartLine[], key: string, d: number, when?: number): CartLine[] {
  const l = lines.find((x) => x.key === key)
  if (!l) return lines
  const at = when ?? priceMoment(productById[l.pid])
  if (d > 0 && !samePrice(l, at)) return addLine(lines, l.pid, l.size, l.mods, d, at)
  return lines.flatMap((x) => (x !== l ? [x] : x.qty + d > 0 ? [{ ...x, qty: Math.min(MAX_QTY, x.qty + d) }] : []))
}

/** The drink can be ordered now in this size with these options (all in the menu, none stop-listed, each its own). */
function orderable(pid: string, size: number, mods: string[]) {
  const p = Object.hasOwn(productById, pid) ? productById[pid] : undefined
  return !!p && !p.off && Number.isInteger(size) && size >= 0 && size < p.sizes.length
    && mods.every((id) => { const m = Object.hasOwn(modById, id) ? modById[id] : undefined; return !!m && !m.off && !!p.mods?.includes(m.group) })
}

/**
 * «Сохранить» on a cart line's drink screen: the line becomes this size and these options and keeps its quantity.
 * Changed, it is a fresh add of its cups at `at` (that moment's size price and discount, a new moment): it joins the line
 * addLine would join, there, or else stays in its own place under a free key. Saved unchanged, nothing moves and the
 * line keeps its own price. null: it cannot be saved (no such line; the drink, size or an option cannot be ordered now;
 * the joined line would pass MAX_QTY). The cart never gains a line.
 */
export function editLine(lines: CartLine[], key: string, size: number, mods: string[], when?: number): CartLine[] | null {
  const l = lines.find((x) => x.key === key)
  if (!l || !orderable(l.pid, size, mods)) return null
  const at = when ?? priceMoment(productById[l.pid])
  if (lineKey(l.pid, l.size, l.mods) === lineKey(l.pid, size, mods)) return lines
  const rest = lines.filter((x) => x !== l)
  const hit = mergeTarget(rest, l.pid, size, mods, at)
  if (hit) return hit.qty + l.qty > MAX_QTY ? null : rest.map((x) => (x === hit ? { ...x, qty: x.qty + l.qty } : x))
  const next: CartLine = { key: freeKey(rest, lineKey(l.pid, size, mods), at), pid: l.pid, size, mods: [...mods], qty: l.qty, at, ...snap(l.pid, size, at) }
  return lines.map((x) => (x === l ? next : x))
}

/** How many more cups addLine takes for this drink: 0 means nothing would be added. */
export function room(lines: CartLine[], pid: string, size: number, mods: string[], at = priceMoment(productById[pid])) {
  const hit = mergeTarget(lines, pid, size, mods, at)
  return hit ? MAX_QTY - hit.qty : lines.length >= MAX_LINES ? 0 : MAX_QTY
}

// ?. on sizes: ids may come from storage, and productById['constructor'] is a function, not undefined.
const liveSize = (l: Pick<CartLine, 'pid' | 'size' | 'sid'>) => {
  const s = productById[l.pid]?.sizes?.[l.size]
  return s && (l.sid === undefined || s.id === l.sid) ? s : undefined
}
/** The cup a line holds: its size in the menu, or the one archived while it sat in the cart. */
export const lineSize = (l: Pick<CartLine, 'pid' | 'size' | 'sid'>): Size | undefined =>
  liveSize(l) ?? (l.sid === undefined ? undefined : goneSizes[l.sid])

/**
 * The guest cannot order this line now: the drink or an option is in the stop-list or archived, its size was
 * archived, or the option no longer belongs to the drink.
 */
export const lineOff = (l: CartLine) => {
  const p = productById[l.pid]
  // !p, !m: a line from storage («Последние заказы») may name what this page load never saw
  return !p || !!p.off || !liveSize(l) || l.mods.some((id) => { const m = modById[id]; return !m || m.off || !p.mods?.includes(m.group) })
}

/**
 * A discount that began while the guest was choosing (19:58, and it is 20:01 now) is theirs too: a line without it, or with
 * a smaller one, is priced anew. A line only ever gets cheaper here. The same array when nothing changes.
 */
export function cheapen(lines: CartLine[]): CartLine[] {
  const out = lines.map((l) => {
    if (lineOff(l)) return l
    const at = priceMoment(productById[l.pid]), next = { ...l, at, ...snap(l.pid, l.size, at) }
    return next.pct! > linePct(l) && unitPrice(next) < unitPrice(l) ? next : l
  })
  return out.every((l, i) => l === lines[i]) ? lines : out
}

const fits = (l: CartLine) => !!productById[l.pid]?.sizes && !!lineSize(l) && l.mods.every((id) => modById[id])
/**
 * Drops lines nothing is known about (a stale or foreign stored cart; also a stored cart after a reload, since the
 * archived drinks, sizes and options setMenu keeps live only in memory). A line whose size the editor moved follows it
 * by id; a line whose drink, size or option left the menu stays, marked off (lineOff). The same array when nothing
 * changes.
 */
export function pruneCart(lines: CartLine[]): CartLine[] {
  const out: CartLine[] = []
  for (const l of lines) {
    const size = l.sid === undefined || liveSize(l) ? -1 : (productById[l.pid]?.sizes?.findIndex((s) => s.id === l.sid) ?? -1)
    const m = size < 0 ? l : { ...l, size, key: freeKey([...out, ...lines], lineKey(l.pid, size, l.mods), l.at) }
    if (fits(m)) out.push(m)
  }
  return out.length === lines.length && out.every((l, i) => l === lines[i]) ? lines : out
}

/** Select a modifier respecting the group's limit: a single-choice group swaps, a full group drops its oldest pick. */
export function toggleMod(selected: string[], id: string): string[] {
  if (selected.includes(id)) return selected.filter((x) => x !== id)
  const g = modById[id].group
  const same = selected.filter((x) => modById[x].group === g)
  const drop = same.length >= GROUPS[g].max ? same[0] : undefined
  return [...selected.filter((x) => x !== drop), id]
}

// The barista reads Russian: «Казахский» alone does not say it is a tea. Also the seed's products.ticket_name and
// save_product's default for it (the same prefixes in SQL).
const TICKET_PREFIX: Partial<Record<CatId, string>> = { tea: 'Чай ', lemonade: 'Лимонад ', smoothie: 'Смузи ', shake: 'Милкшейк ' }
/** The barista's name for a drink nobody named: the category prefix + the ru name (save_product does the same). */
export const defaultTicket = (cat: CatId, ru: string) => (TICKET_PREFIX[cat] ?? '') + ru
export const ticketName = (p: Product) => p.ticket || defaultTicket(p.cat, p.name.ru)
export const ticketMod = (m: Mod) => m.name.ru + (m.group === 'milk' ? ' молоко' : '')

// Narrow no-break spaces: a price must never wrap onto two lines.
export const tenge = (n: number) => n.toLocaleString('ru-RU').replace(/\s/g, ' ') + ' ₸'

// ---------- texts ----------
export const UI = {
  add: l('Добавить', 'Қосу', 'Add'),
  // a cart line's drink screen: «Сохранить» puts the changes into the line, «Отмена» leaves it as it was
  save: l('Сохранить', 'Сақтау', 'Save'),
  cancel: l('Отмена', 'Болдырмау', 'Cancel'),
  // a cart line's name for a screen reader: it opens the drink screen (d: the drink and size)
  editChip: l('Изменить {d}', 'Өзгерту: {d}', 'Change {d}'),
  // a menu chip's name for a screen reader: «Добавить Латте 350 мл, 1 290 ₸» (d: the drink, size and price)
  addChip: l('Добавить {d}', 'Қосу: {d}', 'Add {d}'),
  regular: l('Обычное', 'Кәдімгі', 'Regular'),
  // a syrup / extras tile with nothing picked says so (the milk tile says «Обычное»)
  noSyrup: l('Без сиропа', 'Сиропсыз', 'No syrup'),
  noExtra: l('Без добавок', 'Қосымшасыз', 'No extras'),
  // the splash ring on the arch: the words take turns (fx/vitrina.ts)
  tap: l('Коснитесь', 'Түртіңіз', 'Tap'),
  upToTwo: l('можно два', 'екеуге дейін', 'up to two'),
  // the owner can set «сколько можно выбрать» to 3–5 (digits: a kk number word would need its own case ending)
  upToN: l('можно до {n}', 'ең көбі {n}', 'up to {n}'),
  sizeUp: l('{ml} мл всего на {d} дороже', '{ml} мл — небәрі +{d}', '{ml} ml is only {d} more'),
  ml: l('мл', 'мл', 'ml'),
  hit: l('Хит', 'Хит', 'Popular'),
  season: l('Сезон', 'Маусымдық', 'Seasonal'),
  // the menu's ribbon of hit and seasonal drinks (src/ribbon.ts)
  ribbon: l('Хиты и сезонное', 'Хиттер мен маусымдық', 'Hits and seasonal'),
  // under the cart's lines (src/suggest.ts)
  moreAsk: l('Добавить что-нибудь ещё?', 'Тағы бірдеңе қосасыз ба?', 'Add something else?'),
  soldOut: l('Сегодня нет', 'Бүгін жоқ', 'Sold out today'),
  checkout: l('Оформить', 'Рәсімдеу', 'Checkout'),
  yourOrder: l('Ваш заказ', 'Сіздің тапсырысыңыз', 'Your order'),
  menu: l('Меню', 'Мәзір', 'Menu'),
  clear: l('Очистить', 'Тазалау', 'Clear'),
  clearAsk: l('Очистить заказ?', 'Тапсырысты тазалайсыз ба?', 'Clear the order?'),
  yesClear: l('Да, очистить', 'Иә, тазалау', 'Yes, clear'),
  no: l('Нет', 'Жоқ', 'No'),
  whereQ: l('Здесь или с собой?', 'Осында ма, әлде өзіңізбен бе?', 'For here or to go?'),
  here: l('Здесь', 'Осында', 'For here'),
  togo: l('С собой', 'Өзіммен', 'To go'),
  nameQ: l('Как вас зовут?', 'Атыңыз кім?', "What's your name?"),
  optional: l('по желанию', 'міндетті емес', 'optional'),
  namePh: l('Ваше имя', 'Атыңыз', 'Your name'),
  invent: l('Придумать имя', 'Есім ойлап табу', 'Make one up'),
  clearName: l('Стереть имя', 'Есімді өшіру', 'Clear the name'),
  clearNote: l('Стереть пожелание', 'Тілекті өшіру', 'Clear the note'),
  addNote: l('Добавить пожелание', 'Тілек қосу', 'Add a note'),
  notePh: l('Например, без сахара', 'Мысалы, қантсыз', 'For example, no sugar'),
  total: l('Итого', 'Барлығы', 'Total'),
  next: l('Далее', 'Әрі қарай', 'Continue'),
  back: l('Назад', 'Артқа', 'Back'),
  aimPull: l('Тяните дальше', 'Әрі қарай тартыңыз', 'Pull further'),
  aimGo: l('Отпустите — заказ полетит', 'Жіберіңіз — тапсырыс ұшады', 'Let go — the order flies'),
  aimFull: l('Отпустите!', 'Жіберіңіз!', 'Let go!'),
  aimHold: l('Держите…', 'Ұстап тұрыңыз…', 'Keep holding…'), // the bow's chip while «Удерживайте, чтобы заказать» is held
  // the bow's button: it shoots on a hold, not a tap; a short press swaps in holdOn for a moment
  holdToOrder: l('Удерживайте, чтобы заказать', 'Тапсырыс беру үшін басып тұрыңыз', 'Press and hold to order'),
  holdOn: l('Держите до выстрела', 'Атылғанша ұстап тұрыңыз', 'Hold until it shoots'),
  thanks: l('Спасибо!', 'Рахмет!', 'Thank you!'),
  thanksName: l('Спасибо, {n}!', 'Рахмет, {n}!', 'Thank you, {n}!'),
  // m9's thank-you after «Бариста: удерживайте». The name opens the line and takes no ending in any language (an ending
  // depends on the name: «Заказ Ани», not «Заказ Аня»)
  orderIn: l('Заказ принят', 'Тапсырыс қабылданды', 'Your order is in'),
  orderInName: l('{n}, заказ принят', '{n}, тапсырыс қабылданды', '{n}, your order is in'),
  pickWhere: l('Выберите: здесь или с собой', 'Таңдаңыз: осында ма, өзіңізбен бе', 'Choose: for here or to go'),
  editOrder: l('Изменить заказ', 'Тапсырысты өзгерту', 'Change order'),
  newOrder: l('Новый заказ', 'Жаңа тапсырыс', 'New order'),
  restartAsk: l('Начать заново?', 'Қайта бастайсыз ба?', 'Start over?'),
  baristaOnly: l('Эту кнопку нажимает бариста', 'Бұл түймені бариста басады', 'For the barista only'),
  // «Бариста: удерживайте» could not queue the order (storage full): the Show stays, the barista takes it from the screen
  saveFailed: l('Не удалось сохранить заказ. Позовите бариста', 'Тапсырыс сақталмады. Баристаны шақырыңыз', "Couldn't save the order. Please call the barista"),
  // «Принять» in «Последние заказы» could not queue it (the staff screen reads .ru)
  notSavedFull: l('Не сохранено: память iPad заполнена', 'Сақталмады: iPad жады толы', "Not saved: the iPad's storage is full"),
  // kk: a time or number never takes a case ending («{t}-ге» depends on how the hour is read): it stands alone
  until: l('до {t}', 'жеңілдік аяқталуы: {t}', 'until {t}'),
  pctUntil: l('−{p}% до {t}', '−{p}%, аяқталуы: {t}', '−{p}% until {t}'),
  pctToday: l('−{p}% сегодня', 'Бүгін −{p}%', '−{p}% today'),
  youSave: l('Вы экономите {n}', 'Үнемдеуіңіз: {n}', 'You save {n}'),
  notToday: l('сегодня нет', 'бүгін жоқ', 'not today'),
  justOut: l('Только что закончилось', 'Жаңа ғана таусылды', 'Just ran out'),
  payAtBar: l('Оплата на кассе', 'Төлем кассада', 'You pay at the counter'),
  showBarista: l('Покажите заказ бариста', 'Тапсырысты баристаға көрсетіңіз', 'Show this order to the barista'),
  atCounter: l('Сейчас заказ только на кассе', 'Қазір тапсырыс тек кассада қабылданады', 'Please order at the counter for now'),
  idleTitle: l('Вы ещё здесь?', 'Сіз әлі осындасыз ба?', 'Still there?'),
  idleText: l('Через {s} с заказ сбросится', '{s} секундтан кейін тапсырыс жойылады', 'The order resets in {s} s'),
  keep: l('Продолжить', 'Жалғастыру', 'Continue'),
  restart: l('Начать заново', 'Қайта бастау', 'Start over'),
  undo: l('Отменить', 'Болдырмау', 'Undo'),
  added: l('Добавлено', 'Қосылды', 'Added'),
  // a menu chip when its line holds MAX_QTY cups or the cart MAX_LINES lines: nothing more goes in
  noMore: l('Больше нельзя', 'Бұдан көп болмайды', 'No more'),
  swipeHint: l('Свайпните влево, чтобы убрать', 'Өшіру үшін солға сырғытыңыз', 'Swipe left to remove'),
  done: l('Готово', 'Дайын', 'Done'),
  remove: l('Убрать', 'Алып тастау', 'Remove'),
  offNote: l(
    'Часть заказа закончилась — уберите отмеченное',
    'Тапсырыстың бір бөлігі таусылды — белгіленгенін алып тастаңыз',
    'Something in your order has run out — please remove the marked items',
  ),
  crash: l('Что-то пошло не так. Перезапускаем…', 'Бірдеңе дұрыс болмады. Қайта іске қосамыз…', 'Something went wrong. Restarting…'),
  notConnected: l(
    'Киоск не подключён. Закажите, пожалуйста, на кассе.',
    'Киоск қосылмаған. Тапсырысты кассада беріңіз.',
    "The kiosk isn't connected. Please order at the counter.",
  ),
}

export function drinks(n: number, lang: Lang) {
  if (lang === 'kk') return `${n} сусын`
  if (lang === 'en') return `${n} drink${n === 1 ? '' : 's'}`
  const m10 = n % 10, m100 = n % 100
  const w = m10 === 1 && m100 !== 11 ? 'напиток' : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? 'напитка' : 'напитков'
  return `${n} ${w}`
}

// ---------- archer name generator ----------
const RU_ADJ = [['Меткий', 'Меткая'], ['Зоркий', 'Зоркая'], ['Тихий', 'Тихая'], ['Быстрый', 'Быстрая'], ['Храбрый', 'Храбрая'], ['Ловкий', 'Ловкая'], ['Степной', 'Степная'], ['Золотой', 'Золотая'], ['Бодрый', 'Бодрая']]
const RU_NOUN: [string, 0 | 1][] = [['Лучник', 0], ['Барсук', 0], ['Сокол', 0], ['Беркут', 0], ['Барс', 0], ['Ёж', 0], ['Филин', 0], ['Тетива', 1], ['Стрела', 1], ['Лиса', 1], ['Сова', 1], ['Куница', 1]]
// Kazakh pairs need a native speaker's check before the pilot.
const KK_ADJ = ['Мерген', 'Жылдам', 'Батыл', 'Зерек', 'Сергек', 'Шапшаң']
const KK_NOUN = ['Бүркіт', 'Сұңқар', 'Барыс', 'Құлан', 'Қасқыр', 'Тұлпар', 'Кірпі', 'Үкі', 'Тиін']
const EN_ADJ = ['Swift', 'Silent', 'Keen', 'Bold', 'Lucky', 'Steady', 'Golden', 'Clever']
const EN_NOUN = ['Archer', 'Falcon', 'Badger', 'Fox', 'Arrow', 'Owl', 'Hedgehog', 'Eagle', 'Hawk']

const pick = <T,>(a: T[], r: () => number) => a[Math.floor(r() * a.length)]

export function inventName(lang: Lang, r: () => number = Math.random): string {
  if (lang === 'kk') return `${pick(KK_ADJ, r)} ${pick(KK_NOUN, r)}`
  if (lang === 'en') return `${pick(EN_ADJ, r)} ${pick(EN_NOUN, r)}`
  const [noun, g] = pick(RU_NOUN, r)
  return `${pick(RU_ADJ, r)[g]} ${noun}`
}

export const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k]))
