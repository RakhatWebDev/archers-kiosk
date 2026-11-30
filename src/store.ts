import { useSyncExternalStore } from 'react'
import { PRODUCTS, productById, modById, unitPrice, cartTotal, type CartLine } from './data'

// shortcut: orders live in localStorage, so the kiosk and the barista screen sync only inside one browser
// (tabs, iframes on /#/demo). The pilot replaces this module with Supabase + Realtime.
function persisted<T>(key: string, initial: T) {
  const load = (): T => {
    try {
      const s = localStorage.getItem(key)
      return s ? (JSON.parse(s) as T) : initial
    } catch {
      return initial
    }
  }
  let value = load()
  const subs = new Set<() => void>()
  const emit = () => subs.forEach((f) => f())
  addEventListener('storage', (e) => {
    if (e.key === key) {
      value = load()
      emit()
    }
  })
  const subscribe = (cb: () => void) => {
    subs.add(cb)
    return () => subs.delete(cb)
  }
  return {
    get: () => value,
    set(next: T) {
      value = next
      localStorage.setItem(key, JSON.stringify(next))
      emit()
    },
    subscribe,
    use: () => useSyncExternalStore(subscribe, () => value),
  }
}

// ---------- admin: stop-list and price overrides ----------
export type MenuState = { off: string[]; price: Record<string, number> }
export const menu = persisted<MenuState>('ak.menu', { off: [], price: {} })
export const isOff = (id: string) => menu.get().off.includes(id)
export const BASE_PRICE: Record<string, number> = Object.fromEntries(
  PRODUCTS.flatMap((p) => p.sizes.map((s, i) => [`${p.id}:${i}`, s.price])),
)
// shortcut: overrides are patched into the shared menu objects so every price reader sees them;
// the pilot keeps prices in the database instead.
function applyPrices() {
  const ov = menu.get().price
  for (const p of PRODUCTS) p.sizes.forEach((s, i) => (s.price = ov[`${p.id}:${i}`] ?? BASE_PRICE[`${p.id}:${i}`]))
}
applyPrices()
menu.subscribe(applyPrices) // registered before any React subscriber, so prices update before re-render

export function toggleOff(id: string) {
  const m = menu.get()
  menu.set({ ...m, off: m.off.includes(id) ? m.off.filter((x) => x !== id) : [...m.off, id] })
}
export function setPrice(key: string, price: number | null) {
  const { [key]: _, ...rest } = menu.get().price
  menu.set({ ...menu.get(), price: price === null || price === BASE_PRICE[key] ? rest : { ...rest, [key]: price } })
}

export type OrderStatus = 'unpaid' | 'preparing' | 'ready' | 'done' | 'cancelled'
export type OrderLine = { title: string; size?: string; mods: string[]; qty: number; unit: number }
export type Order = {
  id: string
  n: number
  at: number
  statusAt: number
  status: OrderStatus
  name?: string
  here: boolean
  comment?: string
  lines: OrderLine[]
  total: number
}

export const orders = persisted<Order[]>('ak.orders', [])
const counter = persisted<{ d: string; n: number }>('ak.counter', { d: '', n: 0 })

/** Numbers restart from 1 every day (device local date). */
function nextNumber() {
  const d = new Date().toLocaleDateString('sv') // YYYY-MM-DD
  const c = counter.get()
  const n = c.d === d ? c.n + 1 : 1
  counter.set({ d, n })
  return n
}

export function placeOrder(cart: CartLine[], o: { name?: string; here: boolean; comment?: string }): Order {
  const now = Date.now()
  // The barista reads Russian, so the order keeps Russian snapshots of names.
  const lines: OrderLine[] = cart.map((l) => {
    const p = productById[l.pid]
    const ml = p.sizes[l.size].ml
    return {
      title: p.name.ru,
      size: ml ? `${ml} мл` : undefined,
      mods: l.mods.map((id) => modById[id].name.ru + (modById[id].group === 'milk' ? ' молоко' : '')),
      qty: l.qty,
      unit: unitPrice(l),
    }
  })
  const order: Order = {
    // crypto.randomUUID needs https; the phone test runs over plain http on the LAN
    id: now.toString(36) + Math.random().toString(36).slice(2, 8),
    n: nextNumber(),
    at: now,
    statusAt: now,
    status: 'unpaid',
    name: o.name?.trim() || undefined,
    here: o.here,
    comment: o.comment?.trim() || undefined,
    lines,
    total: cartTotal(cart),
  }
  // Keep the list small: today's working set is all the prototype needs.
  orders.set([...orders.get().slice(-150), order])
  return order
}

/** Before a demo: no test orders, numbers from 1, empty stop-list, menu prices. */
export function resetDemo() {
  orders.set([])
  counter.set({ d: '', n: 0 })
  menu.set({ off: [], price: {} })
}

export function setStatus(id: string, status: OrderStatus) {
  orders.set(orders.get().map((o) => (o.id === id ? { ...o, status, statusAt: Date.now() } : o)))
}
