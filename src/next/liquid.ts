// The stage's ground: a drink's colour rises over the last one like a pour, with a wave on top and drops thrown off it.
// One canvas behind everything; between pours it only drifts, slowly, like milk in coffee.
import { rgb } from './palette'
import { NOISE, program } from './gl'

const FRAG = `precision highp float;
uniform vec2 uR;uniform float uT,uP,uX,uSeed,uFizz;uniform vec3 uA,uB,uRip;
${NOISE}
float smin(float a,float b,float k){float h=clamp(.5+.5*(b-a)/k,0.,1.);return mix(b,a,h)-k*h*(1.-h);}
vec3 body(vec3 c,vec2 p,float asp){
  vec2 q=p*1.5+vec2(uT*.018,-uT*.012);
  float w=fbm(q+1.7*fbm(q*1.1+uT*.03));
  float vein=smoothstep(.47,.5,w)*(1.-smoothstep(.5,.56,w));
  vec3 deep=c*c*.82+c*.05;
  c=mix(c,mix(c,deep,.5),smoothstep(.35,.85,w)*.4);
  c+=vein*.012;
  float glow=exp(-2.6*dot(p-vec2(.5,asp*.6),p-vec2(.5,asp*.6)));
  c=mix(c*.5,min(c*1.24+.025,1.),glow);                 // a lamp over the drink, the corners fall away
  return c;
}
void main(){
  vec2 p=gl_FragCoord.xy/uR.x;float asp=uR.y/uR.x;
  float e=uP,calm=1.-e;
  float h=mix(-.2,asp+.22,e);
  float am=.05+.05*sin(e*3.14159);
  h+=am*sin(p.x*5.+uT*3.1+uSeed)+am*.5*sin(p.x*11.-uT*4.3+uSeed*2.)+.1*sin(e*3.14159)*exp(-14.*(p.x-uX)*(p.x-uX));
  float d=h-p.y;
  if(e>0.&&e<1.){
    for(int i=0;i<9;i++){
      float f=float(i),r1=h21(vec2(f,uSeed)),r2=h21(vec2(f+9.,uSeed)),r3=h21(vec2(f+21.,uSeed));
      float t=clamp((e-.12-.4*r1)*2.1,0.,1.);
      vec2 c=vec2(uX+(r2-.5)*(.35+t*.9),mix(-.2,asp+.22,.12+.4*r1)+t*(.75+.5*r3)-t*t*.55);
      float rad=(.018+.04*r3)*sin(3.14159*clamp(t*1.08,0.,1.));
      d=-smin(-d,length(p-c)-rad,.05);
    }
  }
  float px=1.6/uR.x;
  float m=smoothstep(-px,px,d);
  vec2 rp=p-uRip.xy;float rd=length(rp),rt=uRip.z;
  float ring=rt<1.2?sin((rd-rt*.5)*60.)*exp(-90.*(rd-rt*.5)*(rd-rt*.5))*(1.-rt/1.2):0.;
  vec3 a=body(uA,p,asp),b=body(uB,p,asp);
  b+=(1.-smoothstep(0.,.028,d))*.16*calm*m;
  vec3 c=mix(a*(1.-.18*(1.-smoothstep(0.,.09,-d))*step(.001,e)),b,m);
  c+=ring*.05;
  if(uFizz>.01){
    for(int i=0;i<12;i++){
      float f=float(i),s=h21(vec2(f,3.)),v=.05+.07*h21(vec2(f,8.));
      float y=fract(uT*v+s)*asp*1.1,x=h21(vec2(f,5.))+.015*sin(uT*1.4+f*2.);
      float r=.006+.014*h21(vec2(f,11.)),k=length(p-vec2(x,y));
      c+=uFizz*(.13*smoothstep(r,r*.72,k)*smoothstep(r*.45,r,k)+.1*smoothstep(r*.3,0.,length(p-vec2(x-r*.35,y+r*.35))));
    }
  }
  c+=(h21(gl_FragCoord.xy)-.5)*.012;
  gl_FragColor=vec4(c,1.);
}`

const POUR_MS = 1050
const DPR = 1.5
export type Liquid = { pour: (hex: string, x: number, fizz: boolean) => void; ripple: (cx: number, cy: number) => void; run: (on: boolean) => void; dispose: () => void }

/** still: Reduce Motion. The colour then changes at once and nothing drifts: a frame is drawn only on a change. */
export function liquid(cv: HTMLCanvasElement, hex: string, still: boolean): Liquid {
  const g = program(cv, FRAG, false)
  cv.style.backgroundColor = hex
  if (!g) return { pour: (h) => void (cv.style.backgroundColor = h), ripple: () => {}, run: () => {}, dispose: () => {} }
  const unit = (h: string) => rgb(h).map((v) => v / 255)
  let a = unit(hex), b = a
  let p = 1, t0 = 0, seed = 1, x = 0.5, fizz = 0, fizzTo = 0, on = true, raf = 0, last = 0, clock = 0
  let rip = { x: 0, y: 0, at: -9 }
  const draw = () => {
    const { gl, u } = g
    gl.uniform2f(u('uR'), cv.width, cv.height)
    gl.uniform1f(u('uT'), clock)
    gl.uniform1f(u('uP'), p)
    gl.uniform1f(u('uX'), x)
    gl.uniform1f(u('uSeed'), seed)
    gl.uniform1f(u('uFizz'), fizz)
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
    // a pour runs at the screen's rate; the slow drift is content with 30 frames a second
    if (p >= 1 && now - last < 30) return
    clock += Math.min(0.05, (now - last) / 1000)
    last = now
    if (p < 1) {
      const k = Math.min(1, (now - t0) / POUR_MS)
      p = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2
      if (k >= 1) { p = 1; a = b }
    }
    fizz += (fizzTo - fizz) * 0.06
    draw()
  }
  const run = (v: boolean) => {
    on = v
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
    pour(h, atX, fz) {
      const next = unit(h)
      fizzTo = fz ? 1 : 0
      if (next.join() === b.join()) return
      if (p > 0.5) a = b // a tap in the middle of a pour: what already covers most of the stage is the ground now
      b = next
      if (still || !on) { a = b; p = 1; return draw() }
      p = 0
      t0 = performance.now()
      seed = (seed * 7.13 + 1.7) % 50
      x = atX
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
