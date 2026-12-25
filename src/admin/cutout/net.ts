// The network that finds the drink: U²-Netp (github.com/xuebinqin/U-2-Net, Apache-2.0), 4.6 MB, run in the browser by ONNX
// Runtime. Nothing leaves the owner's phone, and there is nothing to pay for. Loaded on the first photo, in the worker.
import type { InferenceSession, Tensor } from 'onnxruntime-web/wasm'
import MODEL from './u2netp.onnx?url'
import type { Mask } from './mask'

export const SIDE = 320 // what it looks at, always a square
const LIMIT = 8192 // memory pages, 512 MB: twice what it takes

let ready: Promise<{ run: InferenceSession; tensor: (d: Float32Array) => Tensor }> | undefined

/** ONNX Runtime reserves 4 GB at once, and Safari on an iPhone refuses. */
function lessMemory() {
  const Memory = WebAssembly.Memory
  WebAssembly.Memory = class extends Memory {
    constructor(d: WebAssembly.MemoryDescriptor) { super(d.maximum && d.maximum > LIMIT ? { ...d, maximum: LIMIT } : d) }
  }
}

async function load() {
  lessMemory()
  const ort = await import('onnxruntime-web/wasm')
  ort.env.wasm.numThreads = 1 // more need a page isolated from other sites, and the fonts and the photos are not
  const run = await ort.InferenceSession.create(MODEL, { executionProviders: ['wasm'] })
  return { run, tensor: (d: Float32Array) => new ort.Tensor('float32', d, [1, 3, SIDE, SIDE]) }
}

/** Downloads and starts it, once; a failed try is not kept. */
export const start = () => (ready ??= load().catch((e) => { ready = undefined; throw e }))

/** px: RGBA of SIDE × SIDE. What the network takes for the subject of the picture. */
export async function look(px: Uint8ClampedArray): Promise<Mask> {
  const { run, tensor } = await start(), n = SIDE * SIDE, d = new Float32Array(3 * n)
  let top = 1
  for (let i = 0; i < px.length; i++) if (i % 4 < 3 && px[i] > top) top = px[i]
  const mean = [0.485, 0.456, 0.406], dev = [0.229, 0.224, 0.225] // as it was trained
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) d[c * n + i] = (px[i * 4 + c] / top - mean[c]) / dev[c]
  const out = (await run.run({ [run.inputNames[0]]: tensor(d) }))[run.outputNames[0]].data as Float32Array
  let lo = Infinity, hi = -Infinity
  for (const v of out) { if (v < lo) lo = v; if (v > hi) hi = v }
  return { w: SIDE, h: SIDE, d: Float32Array.from(out, (v) => (v - lo) / (hi - lo || 1)) }
}
