// The stage's ground: a patchwork medallion sewn around the cup, the same on every side. A new drink turns the patches
// over, from the cup outwards. One canvas behind everything.
import { rgb, type Four } from './palette'
import { NOISE, program } from './gl'

const QUILT = `precision highp float;
uniform vec2 uR;uniform float uT,uP,uSeed;uniform vec3 uA[4],uB[4],uRip;
uniform vec3 uCup;uniform float uName; // the cup: x, y, radius; the name's lower edge. All in widths, from the bottom left
${NOISE}
float ring(vec2 p){float rd=length(p-uRip.xy),rt=uRip.z;return rt<1.2?sin((rd-rt*.5)*60.)*exp(-90.*(rd-rt*.5)*(rd-rt*.5))*(1.-rt/1.2):0.;}

vec3 pick(vec3 k[4],float i){i=mod(i,4.);return i<.5?k[0]:i<1.5?k[1]:i<2.5?k[2]:k[3];}
vec3 patchAt(vec3 k[4],vec2 a,vec2 f,float seed,float far){
  float r=a.x+a.y,kind=mod(floor(h21(vec2(r,seed))*5.)+mod(a.x,2.),4.);
  float i=mod(r+floor(seed),3.),j=i+1.;
  float side=kind<1.?step(1.,f.x+f.y):kind<2.?step(f.x,f.y):kind<3.?step(abs(f.x-.5)+abs(f.y-.5),.5):step(.5,f.x)*step(.5,f.y)+step(f.x,.5)*step(f.y,.5);
  vec3 c=mix(pick(k,i+1.),pick(k,j+1.),side);
  if(kind>=2.&&kind<3.&&abs(f.x-.5)+abs(f.y-.5)<.24)c=pick(k,i+1.);
  return mix(c,mix(k[0],k[0]*mix(.93,1.05,side),.9),far); // out of the medallion only the seams are left
}
void main(){
  vec2 p=gl_FragCoord.xy/uR.x;float S=uCup.z*.36;
  vec2 g=(p-uCup.xy)/S,ic=floor(g),f=fract(g);
  vec2 a=vec2(ic.x<0.?-ic.x-1.:ic.x,ic.y<0.?-ic.y-1.:ic.y);
  if(ic.x<0.)f.x=1.-f.x; if(ic.y<0.)f.y=1.-f.y;
  float r=a.x+a.y,wait=min(r*.055,.55),t=clamp((uP-wait)/.4,0.,1.);
  float w=max(abs(cos(t*3.14159)),.02);
  vec2 q=vec2((f.x-.5)/w+.5,f.y);
  float top=uCup.y+S*(ic.y+1.)>uName?1.:0.; // the name lies on plain cloth
  // the ticket's screen: plain cloth under the cup, and beside it when the screen is wide, for the words and the rider
  float shot=step(8.,uName),aside=step(1.,uR.x/uR.y)*step(2.5,a.x);
  float far=max(max(top,shot*max(step(ic.y,-3.5),aside)),smoothstep(5.5,6.5,r));
  vec3 c=t<.5?patchAt(uA,a,q,uSeed,far):patchAt(uB,a,q,mod(uSeed*7.13+1.7,50.),far);
  vec2 ed=min(q,1.-q);float seam=min(ed.x,ed.y);
  c*=1.-.16*exp(-seam*26.)*(1.-far*.4);
  c*=1.+.05*(f.y-f.x)*(1.-far)+.035*(vn(gl_FragCoord.xy*vec2(.9,.22))-.5)+.035*(vn(gl_FragCoord.xy*vec2(.22,.9))-.5); // the weave
  if(seam<0.)c=(t<.5?uA[0]:uB[0])*.55;
  c*=mix(1.,.82+.18*w,step(.001,t)*step(t,.999));
  c+=ring(p)*.05;
  gl_FragColor=vec4(c,1.);
}`

const POUR_MS = 1050
const DPR = 1.5
/** Where the cup and the name are, in widths of the canvas from its bottom left corner. */
export type Place = { x: number; y: number; r: number; name: number }
export type Liquid = { pour: (four: Four) => void; place: (at: Place) => void; ripple: (cx: number, cy: number) => void; run: (on: boolean) => void; dispose: () => void }

/** still: Reduce Motion. The cloth then changes at once and nothing moves: a frame is drawn only on a change. */
export function liquid(cv: HTMLCanvasElement, four: Four, still: boolean): Liquid {
  const g = program(cv, QUILT, false)
  cv.style.backgroundColor = four[0]
  if (!g) return { pour: (k) => void (cv.style.backgroundColor = k[0]), place: () => {}, ripple: () => {}, run: () => {}, dispose: () => {} }
  const unit = (k: Four) => k.flatMap(rgb).map((v) => v / 255)
  let a = unit(four), b = a
  let at: Place = { x: 0.5, y: 0.7, r: 0.3, name: 9 }, want = at, placed = false
  let p = 1, t0 = 0, seed = 1, on = true, raf = 0, last = 0, clock = 0
  let rip = { x: 0, y: 0, at: -9 }
  const draw = () => {
    const { gl, u } = g
    gl.uniform2f(u('uR'), cv.width, cv.height)
    gl.uniform1f(u('uT'), clock)
    gl.uniform1f(u('uP'), p)
    gl.uniform1f(u('uSeed'), seed)
    gl.uniform3f(u('uCup'), at.x, at.y, at.r)
    gl.uniform1f(u('uName'), at.name)
    gl.uniform3fv(u('uA'), a)
    gl.uniform3fv(u('uB'), b)
    gl.uniform3f(u('uRip'), rip.x, rip.y, clock - rip.at)
    g.draw()
  }
  const size = () => {
    const k = Math.min(devicePixelRatio || 1, DPR)
    cv.width = Math.max(1, Math.round(cv.clientWidth * k))
    cv.height = Math.max(1, Math.round(cv.clientHeight * k))
    g.gl.viewport(0, 0, cv.width, cv.height)
    draw()
  }
  const tick = (now: number) => {
    raf = requestAnimationFrame(tick)
    clock += Math.min(0.05, (now - last) / 1000)
    last = now
    // cloth lies still: a frame is drawn only while the patches turn, a ripple runs or the cup moves
    if (p >= 1 && clock - rip.at > 1.3 && (Object.keys(at) as (keyof Place)[]).every((k) => Math.abs(want[k] - at[k]) < 1e-4)) return
    if (p < 1) {
      const k = Math.min(1, (now - t0) / POUR_MS)
      p = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2
      if (k >= 1) { p = 1; a = b }
    }
    const near = (k: keyof Place) => at[k] + (want[k] - at[k]) * 0.2
    at = { x: near('x'), y: near('y'), r: near('r'), name: near('name') }
    draw()
  }
  const run = (v: boolean) => {
    on = v
    if (!v) { rip.at = -9; draw() } // no ring frozen half way
    cancelAnimationFrame(raf)
    if (on && !still && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(tick) }
  }
  const vis = () => run(on)
  document.addEventListener('visibilitychange', vis)
  const ro = new ResizeObserver(size)
  ro.observe(cv)
  size()
  run(true)
  return {
    pour(k) {
      const next = unit(k)
      if (next.join() === b.join()) return
      if (p > 0.5) a = b // a tap in the middle of a pour: what already covers most of the stage is the ground now
      b = next
      if (still || !on) { a = b; p = 1; return draw() }
      p = 0
      t0 = performance.now()
      seed = (seed * 7.13 + 1.7) % 50
    },
    place(to) {
      want = to
      if (!placed || still || !on) { at = to; placed = true; draw() }
    },
    ripple(cx, cy) {
      const r = cv.getBoundingClientRect()
      rip = { x: (cx - r.left) / r.width, y: (r.bottom - cy) / r.width, at: clock }
    },
    run,
    dispose() {
      cancelAnimationFrame(raf)
      ro.disconnect()
      document.removeEventListener('visibilitychange', vis)
      g.dispose()
    },
  }
}
