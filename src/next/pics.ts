// The drinks' own pictures (src/next/photos): the cut-outs, small for the menu and large for the stage, and the studio
// they stand in. The build names a picture by its content (vite.config.ts), so a browser keeps it for good (vercel.json):
// under a plain name every drink that came back on the stage asked the server first, a fifth of a second and more.
const CUT = import.meta.glob<string>('./photos/cut/*.webp', { eager: true, query: '?url', import: 'default' })
const SET = import.meta.glob<string>('./photos/set/*.webp', { eager: true, query: '?url', import: 'default' })

export const cut = (id: string, small = false) => CUT[`./photos/cut/${id}${small ? '-s' : ''}.webp`]

/** A picture of a set (sets.ts). NAME is the empty studio, NAME-near the same around the cup and sharper, NAME-cast the cup's long shadow. */
export const set = (name: string) => SET[`./photos/set/${name}.webp`]

const AT_ONCE = 4 // the rest of the page needs the network too
const kept: HTMLImageElement[] = [] // while somebody holds a picture the browser does not drop it
let all: Promise<unknown> | null = null

/** Every picture the stage may need, loaded before its turn, once a page: the studio first, then the drinks in the menu's order. A swipe
 *  never waits for the network. Resolves when they are all there or have failed. */
export function loadAll(drinks: readonly string[]) {
  const left = [...Object.values(SET), ...drinks.map((id) => cut(id)).filter(Boolean)]
  const next = async (): Promise<void> => {
    const url = left.shift()
    if (!url) return
    await new Promise((done) => {
      const img = new Image()
      img.onload = img.onerror = done
      img.src = url
      kept.push(img)
    })
    return next()
  }
  return (all ??= Promise.all(Array.from({ length: AT_ONCE }, next)))
}
