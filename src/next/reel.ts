// The films of the splash come to the iPad once, whole, and stay on it. So a splash that nobody touches does not download
// them again every round, it shows them without the internet too, and it does not matter how the server sends them: Safari
// plays a film from an address only if the server can send a part of a file, and the live site's cannot (Cloudflare's
// static files). The service worker (public/sw.js) leaves them alone; when a new one comes it empties this shelf once.
const SHELF = 'rolik'

const shelf = async () => { try { return await caches.open(SHELF) } catch { return null } } // storage blocked or full: a film is played all the same

/** The whole film, from the iPad or, the first time, from the network. null: it is not to be had now. */
export async function reel(url: string): Promise<Blob | null> {
  try {
    const kept = await shelf(), had = await kept?.match(url)
    const r = had ?? await fetch(url, { cache: 'no-store' }) // one copy of it on the iPad is enough
    const type = r.headers.get('content-type') ?? ''
    if (!r.ok || !type.startsWith('video/')) return null // a site of one page answers a wrong address with that page
    const film = await r.blob()
    if (!had) await kept?.put(url, new Response(film, { headers: { 'content-type': type } })).catch(() => {})
    return film
  } catch {
    return null
  }
}

/** Old versions, and films that are not shown any more, leave the iPad. */
export async function tidy(shown: readonly string[]) {
  const kept = await shelf()
  for (const r of await kept?.keys() ?? []) if (!shown.includes(new URL(r.url).pathname)) await kept!.delete(r)
}
