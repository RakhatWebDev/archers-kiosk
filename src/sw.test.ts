import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import SRC from '../public/sw.js?raw'

// public/sw.js runs as is in a fake worker scope: Map-backed caches, a scripted network, hand-made fetch events.
const ORIGIN = 'https://kiosk.test'
const PHOTO = 'https://abc.supabase.co/storage/v1/object/public/menu-photos/p1.webp'
const HTML = '<link rel="icon" href="/favicon.svg" /><link rel="manifest" href="/manifest.webmanifest" />'
  + '<link rel="preload" href="/fonts/prata.woff2" as="font" /><script type="module" src="/assets/index-A1.js"></script>'
  + '<link rel="stylesheet" href="/assets/index-B2.css"><a href="//evil.test/x.js"></a><a href="/src/main.tsx"></a>'

type Res = { ok: boolean, status: number, type: string, body: string, clone: () => Res, text: () => Promise<string>,
  headers: { get: (name: string) => string | null } }
const res = (body: string, status = 200, type = 'basic', ctype = 'text/html; charset=utf-8'): Res => ({
  ok: status >= 200 && status < 300, status, type, body,
  clone() { return res(body, status, type, ctype) },
  text: async () => body,
  headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? ctype : null) },
})
const key = (r: string | { url: string }) => new URL(typeof r === 'string' ? r : r.url, ORIGIN).href

let stores: Map<string, Map<string, Res>>
let net: Map<string, () => Promise<Res>>
let fetched: { url: string, init?: { mode?: string, cache?: string } }[]
let handlers: Record<string, (e: unknown) => void>
let claimed: boolean
let matchOpts: unknown[]

function cacheOf(name: string) {
  if (!stores.has(name)) stores.set(name, new Map())
  const m = stores.get(name)!
  return {
    match: async (r: string | { url: string }, o?: unknown) => { matchOpts.push(o); return m.get(key(r)) },
    put: async (r: string | { url: string }, v: Res) => void m.set(key(r), v),
  }
}

beforeEach(() => {
  stores = new Map()
  net = new Map()
  fetched = []
  handlers = {}
  claimed = false
  matchOpts = []
  const scope = {
    location: new URL(`${ORIGIN}/sw.js`),
    URL, Promise,
    setTimeout: (f: () => void, ms: number) => setTimeout(f, ms), // looked up per call: fake timers apply
    Response: { error: () => res('', 0, 'error') },
    addEventListener: (type: string, h: (e: unknown) => void) => { handlers[type] = h },
    skipWaiting: () => Promise.resolve(),
    clients: { claim: async () => { claimed = true } },
    caches: {
      open: async (name: string) => cacheOf(name),
      keys: async () => [...stores.keys()],
      delete: async (name: string) => stores.delete(name),
      match: async (r: string | { url: string }) => {
        for (const m of stores.values()) if (m.has(key(r))) return m.get(key(r))
        return undefined
      },
    },
    fetch: (r: string | { url: string }, init?: { mode?: string, cache?: string }) => {
      fetched.push({ url: key(r), init })
      const answer = net.get(key(r))
      return answer ? answer() : Promise.reject(new TypeError('Failed to fetch'))
    },
  }
  new Function(...Object.keys(scope), SRC)(...Object.values(scope)) // the worker's globals come in as parameters
})
afterEach(() => vi.useRealTimers())

const online = (url: string, body = `net ${url}`, status = 200, type = 'basic', ctype?: string) =>
  net.set(key(url), async () => res(body, status, type, ctype))
const cached = (url: string, body: string) => cacheOf('ak-v1').put(url, res(body))
const stored = (url: string) => stores.get('ak-v1')?.get(key(url))?.body

/** Dispatches a fetch event; the answer is undefined when the worker leaves the request to the browser. */
function fire(url: string, init: { mode?: string, method?: string, cache?: string } = {}) {
  let answer: Promise<Res> | undefined
  const waits: Promise<unknown>[] = []
  handlers.fetch({
    request: { url: key(url), method: init.method ?? 'GET', mode: init.mode ?? 'cors', cache: init.cache ?? 'default' },
    respondWith: (p: Promise<Res>) => { answer = p },
    waitUntil: (p: Promise<unknown>) => void waits.push(p),
  })
  return { answer, settled: () => Promise.all(waits) }
}

it('Supabase REST, RPC, auth and every write go to the network untouched', () => {
  for (const url of ['https://abc.supabase.co/rest/v1/products?select=*', 'https://abc.supabase.co/rest/v1/rpc/place_order',
    'https://abc.supabase.co/auth/v1/token?grant_type=refresh_token', 'https://abc.supabase.co/storage/v1/object/menu-photos/x.webp',
    'https://abc.supabase.co/storage/v1/object/public/other/x.webp', 'https://evil.test/storage/v1/object/public/menu-photos/x.webp']) {
    expect(fire(url).answer, url).toBeUndefined()
  }
  expect(fire('/photos/latte.webp', { method: 'POST' }).answer).toBeUndefined()
  expect(fire(PHOTO, { method: 'POST', mode: 'cors' }).answer).toBeUndefined()
})

it('the idle auto-update look at the page (no-store, not a navigation) always reaches the network', async () => {
  await cached('/', 'old page')
  expect(fire('/', { cache: 'no-store' }).answer).toBeUndefined()
  expect(fire('/', { mode: 'navigate', cache: 'no-store' }).answer).toBeDefined() // a real reload still gets the page
})

it('a navigation takes the network page and keeps it as the offline copy', async () => {
  await cached('/', 'old page')
  online('/#/dev-kiosk', 'new page')
  const f = fire('/#/dev-kiosk', { mode: 'navigate' })
  expect((await f.answer)!.body).toBe('new page')
  await f.settled()
  expect(stored('/')).toBe('new page')
})

it('only the app page becomes the offline copy: a photo, the manifest or a non-HTML answer opened in a tab does not', async () => {
  await cached('/', 'saved page')
  online('/photos/latte.webp', 'IMAGE', 200, 'basic', 'image/webp')
  online('/manifest.webmanifest', '{}', 200, 'basic', 'application/manifest+json')
  online('/sw.js', 'js', 200, 'basic', 'text/javascript')
  online('/somewhere', '<html>404-ish spa page</html>')
  for (const u of ['/photos/latte.webp', '/manifest.webmanifest', '/sw.js', '/somewhere']) {
    const f = fire(u, { mode: 'navigate' })
    expect((await f.answer)!.body, u).not.toBe('saved page') // the tab shows what was asked for
    await f.settled()
    expect(stored('/'), u).toBe('saved page')
  }
  online('/', 'IMAGE', 200, 'basic', 'image/webp') // the root answering something that is not a page
  const g = fire('/', { mode: 'navigate' })
  await g.settled()
  expect(stored('/')).toBe('saved page')
  online('/index.html', 'index page')
  const h = fire('/index.html', { mode: 'navigate' })
  await h.settled()
  expect(stored('/')).toBe('index page')
})

it('a new page becomes the offline copy only once its build files are cached', async () => {
  await cached('/', 'old page')
  const page = '<script type="module" src="/assets/index-NEW.js"></script><link rel="stylesheet" href="/assets/index-NEW.css">'
  online('/', page)
  online('/assets/index-NEW.css', 'css') // the bundle itself does not arrive: the connection dropped
  const f = fire('/', { mode: 'navigate' })
  expect((await f.answer)!.body).toBe(page)
  await f.settled()
  expect(stored('/')).toBe('old page')
  online('/assets/index-NEW.js', 'js')
  const g = fire('/', { mode: 'navigate' })
  await g.settled()
  expect(stored('/')).toBe(page)
  expect(stored('/assets/index-NEW.js')).toBe('js')
})

it('a navigation offline gets the saved page; with nothing saved, the browser error', async () => {
  expect((await fire('/', { mode: 'navigate' }).answer)!.type).toBe('error')
  await cached('/', 'saved page')
  expect((await fire('/', { mode: 'navigate' }).answer)!.body).toBe('saved page')
})

it('a navigation that answers with an error page keeps the saved page and does not overwrite it', async () => {
  await cached('/', 'saved page')
  online('/', 'bad gateway', 502)
  const f = fire('/', { mode: 'navigate' })
  expect((await f.answer)!.body).toBe('saved page')
  await f.settled()
  expect(stored('/')).toBe('saved page')
})

it('a navigation slower than 4 s gets the saved page; without one it waits for the network', async () => {
  vi.useFakeTimers()
  await cached('/', 'saved page')
  let late!: (r: Res) => void
  net.set(key('/'), () => new Promise((r) => { late = r }))
  const f = fire('/', { mode: 'navigate' })
  await vi.advanceTimersByTimeAsync(3999)
  let got: Res | undefined
  void f.answer!.then((r) => { got = r })
  await vi.advanceTimersByTimeAsync(0)
  expect(got).toBeUndefined()
  await vi.advanceTimersByTimeAsync(1)
  expect(got!.body).toBe('saved page')
  late(res('slow page'))
  await f.settled()
  expect(stored('/')).toBe('slow page') // the slow answer still refreshes the copy

  stores.clear()
  const g = fire('/', { mode: 'navigate' })
  await vi.advanceTimersByTimeAsync(5000)
  late(res('slow page 2'))
  expect((await g.answer)!.body).toBe('slow page 2')
})

it('hashed build files: from the cache when there, else from the network and kept', async () => {
  await cached('/assets/index-A1.js', 'cached js')
  expect((await fire('/assets/index-A1.js').answer)!.body).toBe('cached js')
  expect(fetched).toHaveLength(0)
  online('/assets/index-C3.js', 'net js')
  expect((await fire('/assets/index-C3.js').answer)!.body).toBe('net js')
  expect(stored('/assets/index-C3.js')).toBe('net js')
  online('/assets/gone.js', 'not found', 404)
  expect((await fire('/assets/gone.js').answer)!.status).toBe(404)
  expect(stored('/assets/gone.js')).toBeUndefined()
  // the page asks with crossorigin, the install without: a `Vary: Origin` answer must still match offline
  expect(matchOpts.every((o) => (o as { ignoreVary?: boolean })?.ignoreVary)).toBe(true)
})

it('photos, fonts, brand, manifest, icons and Storage menu photos: the cached copy now, a fresh one for next time', async () => {
  for (const url of ['/photos/latte.webp', '/fonts/prata.woff2', '/brand/logo-round.svg', '/manifest.webmanifest',
    '/favicon.svg', '/apple-touch-icon.png', '/icon-512.png', PHOTO]) {
    await cached(url, 'old')
    online(url, 'new')
    const f = fire(url, { mode: 'no-cors' })
    expect((await f.answer)!.body, url).toBe('old')
    await f.settled()
    expect(stored(url), url).toBe('new')
  }
})

it('a stale-while-revalidate miss waits for the network; an opaque Storage photo is kept, a 404 is not', async () => {
  online(PHOTO, 'opaque', 0, 'opaque')
  expect((await fire(PHOTO, { mode: 'no-cors' }).answer)!.body).toBe('opaque')
  expect(stored(PHOTO)).toBe('opaque')
  online('/photos/none.webp', 'not found', 404)
  expect((await fire('/photos/none.webp').answer)!.status).toBe(404)
  expect(stored('/photos/none.webp')).toBeUndefined()
  const f = fire('/photos/offline.webp')
  await expect(f.answer).rejects.toThrow()
  await f.settled()
})

it('install saves the page and the files it names, so the first start already works offline', async () => {
  online('/', HTML)
  for (const u of ['/favicon.svg', '/manifest.webmanifest', '/fonts/prata.woff2', '/assets/index-A1.js', '/assets/index-B2.css']) online(u)
  let wait!: Promise<unknown>
  handlers.install({ waitUntil: (p: Promise<unknown>) => { wait = p } })
  await wait
  expect(stored('/')).toBe(HTML)
  expect(fetched.find((f) => f.url === key('/'))!.init?.cache).toBe('no-store')
  for (const u of ['/favicon.svg', '/manifest.webmanifest', '/fonts/prata.woff2', '/assets/index-A1.js', '/assets/index-B2.css']) {
    expect(stored(u), u).toBe(`net ${u}`)
  }
  expect(fetched.map((f) => f.url)).not.toContain(key('/src/main.tsx'))
  expect(fetched.map((f) => f.url)).not.toContain('https://evil.test/x.js')
})

it('activate deletes other caches and takes over open pages', async () => {
  await cached('/', 'page')
  cacheOf('old-cache')
  let wait!: Promise<unknown>
  handlers.activate({ waitUntil: (p: Promise<unknown>) => { wait = p } })
  await wait
  expect([...stores.keys()]).toEqual(['ak-v1'])
  expect(claimed).toBe(true)
})

it('the page hands over what it loaded before the worker took over; only cacheable files not yet saved are fetched', async () => {
  await cached('/photos/latte.webp', 'kept')
  online('/photos/mocha.webp', 'mocha')
  online(PHOTO, 'opaque', 0, 'opaque')
  online('/assets/index-A1.js', 'js')
  let wait!: Promise<unknown>
  handlers.message({
    data: { warm: [`${ORIGIN}/photos/latte.webp`, `${ORIGIN}/photos/mocha.webp`, PHOTO, `${ORIGIN}/assets/index-A1.js`,
      'https://abc.supabase.co/rest/v1/products', `${ORIGIN}/photos/offline.webp`, 'not a url', 42] },
    waitUntil: (p: Promise<unknown>) => { wait = p },
  })
  await wait
  expect(stored('/photos/latte.webp')).toBe('kept')
  expect(stored('/photos/mocha.webp')).toBe('mocha')
  expect(stored(PHOTO)).toBe('opaque')
  expect(stored('/assets/index-A1.js')).toBe('js')
  expect(fetched.map((f) => f.url)).not.toContain('https://abc.supabase.co/rest/v1/products')
  expect(fetched.map((f) => f.url)).not.toContain(key('/photos/latte.webp'))
  expect(fetched.find((f) => f.url === PHOTO)!.init?.mode).toBe('no-cors')
})
