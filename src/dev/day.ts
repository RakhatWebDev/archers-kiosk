// The made-up day of the previews. The new kiosk keeps these orders as its own (seedDay.ts), and the fake database has them under
// the same ids (fakeDb.ts), so the barista's window and the owner's admin tell of one day.
import type { Status } from '../orders'

type Cup = [pid: string, size: number, mods: string[], qty: number]
export type Made = { ago: number; name: string; here: boolean; status: Extract<Status, 'accepted' | 'cancelled' | 'missed'>; cups: Cup[]; note?: string }

/** ago: minutes before now. Their numbers on the kiosk go by their places here. */
export const DAY: Made[] = [
  { ago: 226, name: 'Айгерим', here: true, status: 'accepted', cups: [['cappuccino', 1, ['m-oat'], 1], ['espresso', 0, [], 1]] },
  { ago: 190, name: 'Данияр', here: false, status: 'accepted', cups: [['latte', 1, [], 2]] },
  { ago: 151, name: 'Сауле', here: true, status: 'accepted', cups: [['raf', 0, [], 1], ['tea-kazakh', 0, [], 2]] },
  { ago: 118, name: '', here: false, status: 'cancelled', cups: [['berry-target', 0, [], 1]] },
  { ago: 74, name: 'Тимур', here: true, status: 'accepted', cups: [['cappuccino', 1, ['m-coco'], 2], ['shake-choc', 0, [], 1]], note: 'без сахара' },
  { ago: 43, name: 'Оля', here: false, status: 'accepted', cups: [['flatwhite', 0, [], 1]] },
  { ago: 21, name: 'Ерлан', here: false, status: 'accepted', cups: [['americano', 0, [], 1], ['latte', 0, ['s-caramel'], 1], ['lem-raspberry', 0, [], 1]] },
  { ago: 6, name: 'Мадина', here: true, status: 'missed', cups: [['iced-latte', 0, [], 1]] },
]
export const dayId = (i: number) => `00000000-0000-4000-8000-0000000003${String(i + 1).padStart(2, '0')}`
