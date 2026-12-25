/** Hands the page's files to the offline start (public/sw.js), which saves those it has not: what this load fetched before the
 *  worker took over went past it. Without a worker (the dev server, a blocked storage) nothing happens. */
export const warm = () => void navigator.serviceWorker?.ready
  .then((reg) => reg.active?.postMessage({ warm: performance.getEntriesByType('resource').map((r) => r.name) }))
