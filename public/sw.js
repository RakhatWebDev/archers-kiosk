// The kiosk starts without internet: the page comes from the network (the saved copy when it is gone or slower than
// NAV_TIMEOUT_MS), hashed build files and photos from the cache. Supabase data, RPC and auth never touch the cache.
// shortcut: old hashed files and replaced photos stay in the cache (~0.5 MB a deploy); prune when it ever matters.
const CACHE = 'ak-v1'
const PAGE = '/' // every route is the same index.html (hash routes)
const NAV_TIMEOUT_MS = 4000

const ours = (url) => url.origin === location.origin
const isBuild = (url) => ours(url) && url.pathname.startsWith('/assets/') // hashed names: a file never changes
const isStatic = (url) => ours(url)
  ? /^\/(photos|fonts|brand)\//.test(url.pathname)
    || /^\/(manifest\.webmanifest|favicon\.svg|apple-touch-icon\.png|icon-512\.png)$/.test(url.pathname)
  : url.hostname.endsWith('.supabase.co') && url.pathname.startsWith('/storage/v1/object/public/menu-photos/')
const cacheable = (url) => isBuild(url) || isStatic(url)
// An <img> of a Storage photo is cross-origin no-cors: its opaque answer cannot be checked, but it is what the img shows.
const keepable = (res) => res.ok || res.type === 'opaque'

// ignoreVary: the page asks for the bundle and fonts with crossorigin (an Origin header), the install without one, and
// a `Vary: Origin` answer would otherwise never match offline.
const saved = (req) => caches.open(CACHE).then((c) => c.match(req, { ignoreVary: true }))
const save = (req, res) => caches.open(CACHE).then((c) => c.put(req, res))

addEventListener('install', (e) => {
  skipWaiting()
  // The page and what it names (bundle, fonts, icons): the first load ran before this worker, so nothing else is saved.
  e.waitUntil(fetch(PAGE, { cache: 'no-store' }).then(async (res) => {
    if (!res.ok) throw new Error(`install: page ${res.status}`)
    const html = await res.clone().text()
    await save(PAGE, res)
    await Promise.all(named(html).filter((u) => cacheable(new URL(u, location.href))).map((u) =>
      fetch(u).then((r) => r.ok && save(u, r)).catch(() => {})))
  }))
})

addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => clients.claim()))
})

addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (req.mode === 'navigate') e.respondWith(page(e))
  else if (isBuild(url)) e.respondWith(saved(req).then((hit) => hit ?? fetch(req).then((res) => keep(req, res))))
  else if (isStatic(url)) e.respondWith(fresh(e))
  // Everything else goes to the network untouched: Supabase REST/RPC/auth, and the splash's no-store look at the page
  // for a new deploy (Kiosk.tsx) — answered from the cache, the kiosk would never update.
})

// The page hands over what it loaded before this worker took over (main.tsx), so the first start works offline too.
addEventListener('message', (e) => {
  if (!Array.isArray(e.data?.warm)) return
  e.waitUntil(Promise.all(e.data.warm.filter((u) => typeof u === 'string').map(async (u) => {
    if (!cacheable(new URL(u, location.href)) || (await saved(u))) return
    const res = await fetch(u, { mode: 'no-cors' })
    if (keepable(res)) await save(u, res)
  }).map((p) => p.catch(() => {}))))
})

async function keep(req, res) {
  if (keepable(res)) await save(req, res.clone())
  return res
}

// Same-origin files a page names: the bundle, its CSS, fonts, icons.
const named = (html) => [...html.matchAll(/(?:src|href)="(\/[^/"][^"]*)"/g)].map((m) => m[1])

// Only the app's own page becomes the offline copy: a photo, the manifest or this file opened in a tab is a navigation
// too. And only once its hashed build files are cached: a page naming a bundle that is not would start white offline.
async function keepPage(req, res) {
  const path = new URL(req.url).pathname
  if (!res.ok || (path !== '/' && path !== '/index.html') || !/^text\/html\b/i.test(res.headers.get('content-type') ?? '')) return
  const html = await res.clone().text()
  const build = named(html).filter((u) => isBuild(new URL(u, location.href)))
  const ready = await Promise.all(build.map(async (u) =>
    Boolean(await saved(u)) || fetch(u).then(async (r) => r.ok && (await save(u, r), true)).catch(() => false)))
  if (ready.every(Boolean)) await save(PAGE, res)
}

function page(e) {
  const net = fetch(e.request)
  e.waitUntil(net.then((res) => keepPage(e.request, res.clone())).catch(() => {}))
  const late = new Promise((resolve) => setTimeout(resolve, NAV_TIMEOUT_MS))
  return Promise.race([net, late]).then(
    async (res) => (res?.ok ? res : (await saved(PAGE)) ?? res ?? net),
    async () => (await saved(PAGE)) ?? Response.error(),
  )
}

// Stale-while-revalidate: the saved copy now, the network refreshes it for next time.
function fresh(e) {
  const net = fetch(e.request).then((res) => keep(e.request, res))
  e.waitUntil(net.catch(() => {}))
  return saved(e.request).then((hit) => hit ?? net)
}
