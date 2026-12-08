// The staff PIN on the kiosk. The admin saves the PIN twice: bcrypt for the server, which checks every staff_* write
// again, and this PBKDF2 record, which the kiosk caches (sync.ts, ak.pin.v1) so the staff screen opens offline, when
// «Последние заказы» matters most. A slow salted hash: the cached record alone does not give the PIN away cheaply.
// The pad's own lock (5 wrong within a minute → 60 s) mirrors the server's, so guessing offline is as slow as online.

export type PinLocal = { salt: string; iterations: number; hash: string }
export const PIN_ITERATIONS = 210_000
export const PIN_LOCK_KEY = 'ak.pinlock.v1'
const LOCK_MS = 60_000
const MAX_FAILS = 5

const B64 = /^[A-Za-z0-9+/]{8,200}={0,2}$/
/** The shape set_staff_pin accepts (the same bounds as the SQL). */
export const isPinLocal = (v: unknown): v is PinLocal => {
  const x = v as Partial<PinLocal> | null
  return !!x && typeof x === 'object' && typeof x.salt === 'string' && B64.test(x.salt) && typeof x.hash === 'string' && B64.test(x.hash)
    && Number.isInteger(x.iterations) && x.iterations! >= 100_000 && x.iterations! <= 10_000_000
}

const toB64 = (b: Uint8Array) => btoa(String.fromCharCode(...b))
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

async function derive(pin: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, key, 256))
}

/** The record set_staff_pin stores beside the bcrypt hash: PBKDF2-SHA256, a 16-byte random salt, a 32-byte hash. */
export async function hashPin(pin: string, salt: Uint8Array = crypto.getRandomValues(new Uint8Array(16))): Promise<PinLocal> {
  return { salt: toB64(salt), iterations: PIN_ITERATIONS, hash: toB64(await derive(pin, salt, PIN_ITERATIONS)) }
}

/** True when `pin` gives `local`'s hash. Never throws: a record it cannot read is a mismatch. */
export async function checkPin(pin: string, local: PinLocal): Promise<boolean> {
  try {
    if (!isPinLocal(local)) return false
    return toB64(await derive(pin, fromB64(local.salt), local.iterations)) === local.hash
  } catch {
    return false
  }
}

// The wrong PINs of this tab: sessionStorage, so a reload does not reset the lock; memory when storage is blocked.
type Fails = { fails: number; last: number }
let mem: Fails = { fails: 0, last: 0 }
function read(): Fails {
  try {
    const v = JSON.parse(sessionStorage.getItem(PIN_LOCK_KEY) ?? 'null') as Fails | null
    return v && Number.isInteger(v.fails) && Number.isFinite(v.last) ? v : { fails: 0, last: 0 }
  } catch {
    return mem
  }
}
function write(v: Fails) {
  mem = v
  try { sessionStorage.setItem(PIN_LOCK_KEY, JSON.stringify(v)) } catch { /* blocked: memory */ }
}

/** A wrong PIN at `now`. A minute without one forgets the earlier ones (and ends a lock). */
export function noteFail(now: number): void {
  const s = read()
  write({ fails: (now - s.last >= LOCK_MS ? 0 : s.fails) + 1, last: now })
}

/** The right PIN: the count starts again. */
export const clearFails = () => write({ fails: 0, last: 0 })

/** Ms until the pad takes a PIN again; 0 = now. */
export function lockLeft(now: number): number {
  const s = read()
  return s.fails >= MAX_FAILS ? Math.max(0, s.last + LOCK_MS - now) : 0
}
