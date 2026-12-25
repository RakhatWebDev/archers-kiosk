// Which build a page runs, and which one is published. A page left open goes on with its old one until it is loaded again: the kiosk
// does that by itself (next/fresh.ts), and the admin says whether the shop's iPad has done it (admin/Settings.tsx).
const nameOf = (src: string | null | undefined) => src?.split('/').pop()?.slice(0, 40)

/** The bundle a page names in its HTML: index-<hash>.js. */
export const bundleIn = (html: string) => nameOf(/<script[^>]+src="(\/assets\/[^"]+\.js)"/.exec(html)?.[1])

/** The bundle this page runs; 'dev' on the dev server, which has none. */
export const build = () => nameOf(document.querySelector('script[type="module"][src*="/assets/"]')?.getAttribute('src')) || 'dev'

/** The bundle a page opened now would get. Undefined with no network, and on the dev server. */
export const published = (): Promise<string | undefined> =>
  fetch(location.pathname, { cache: 'no-store' }).then((r) => (r.ok ? r.text() : '')).then(bundleIn).catch(() => undefined)
