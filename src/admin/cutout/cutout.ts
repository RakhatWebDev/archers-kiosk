// The page's end of cutout.worker.ts: one worker, kept for a while, so the second photo waits for nothing.
import type { Answer, Cutout, Step } from './cutout.worker'

export type { Cutout, Step } from './cutout.worker'
export type { Flaw } from './mask'
export class CutFail extends Error {
  /** photo: not a picture the browser reads. empty: no drink in it. net: the network did not load or did not run. */
  readonly why: 'photo' | 'empty' | 'net'
  constructor(why: 'photo' | 'empty' | 'net') { super(why); this.why = why }
}

const REST_MS = 60_000 // the network holds a quarter of a gigabyte: a minute without photos gives it back to the phone
let worker: Worker | undefined, last = 0, rest: ReturnType<typeof setTimeout> | undefined
const quit = () => { worker?.terminate(); worker = undefined }

/** STOP ends it at once, and it fails as «net». */
export function cutOut(file: Blob, onStep: (step: Step) => void, stop?: AbortSignal): Promise<Cutout> {
  clearTimeout(rest)
  return new Promise((done, fail) => {
    const id = ++last
    try { worker ??= new Worker(new URL('./cutout.worker.ts', import.meta.url), { type: 'module' }) } catch { return fail(new CutFail('net')) }
    const w = worker
    const off = () => { w.removeEventListener('message', hear); w.removeEventListener('error', dead); stop?.removeEventListener('abort', dead) }
    const hear = ({ data }: MessageEvent<Answer>) => {
      if (data.id !== id) return
      if ('step' in data) return onStep(data.step)
      off()
      rest = setTimeout(quit, REST_MS)
      if ('done' in data) done(data.done)
      else fail(new CutFail(data.fail))
    }
    const dead = () => { off(); quit(); fail(new CutFail('net')) } // stopped, or the worker itself did not load or ran out of memory
    w.addEventListener('message', hear)
    w.addEventListener('error', dead)
    stop?.addEventListener('abort', dead)
    w.postMessage({ id, file })
  })
}
