// While the shelf of drinks goes with the finger, every picture on the screen is the shelf's: the snow stands in the air, and
// large photos wait to be unpacked till it has come to rest.
let until = 0
export const keepFree = (ms: number) => { until = Math.max(until, performance.now() + ms) }
export const isBusy = () => performance.now() < until

const REST_MS = 200 // after the shelf has stopped: the next swipe of a quick hand comes sooner
/** Calls FN once nothing has moved for a moment, and not before LEAST ms. Gives back how to call it off. */
export function atRest(fn: () => void, least = 500) {
  let t = setTimeout(function look() {
    const left = until + REST_MS - performance.now()
    if (left > 0) t = setTimeout(look, left)
    else fn()
  }, least)
  return () => clearTimeout(t)
}
/** As soon as what is on the way now is drawn. */
export function soon(fn: () => void) {
  const t = setTimeout(fn)
  return () => clearTimeout(t)
}
