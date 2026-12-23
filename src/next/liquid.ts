// The stage's ground, one for every look (styles.ts). In two of them a drink's colour rises over the last one like a pour,
// with a wave on top and drops thrown off it; between pours it only drifts. One canvas behind everything.
import { rgb } from './palette'
import { NOISE, program } from './gl'
import type { Four, LookId } from './styles'

const HEAD = `precision highp float;
uniform vec2 uR;uniform float uT,uP,uX,uSeed,uFizz;uniform vec3 uA[4],uB[4],uRip;
uniform vec3 uCup;uniform vec2 uLay; // the cup: x, y, radius; the floor under it, the name's lower edge. All in widths, from the bottom left
${NOISE}
float smin(float a,float b,float k){float h=clamp(.5+.5*(b-a)/k,0.,1.);return mix(b,a,h)-k*h*(1.-h);}
float ring(vec2 p){float rd=length(p-uRip.xy),rt=uRip.z;return rt<1.2?sin((rd-rt*.5)*60.)*exp(-90.*(rd-rt*.5)*(rd-rt*.5))*(1.-rt/1.2):0.;}
`
/** The new colour rises like a pour: body(four, p, asp) paints a drink's ground. */
const POUR = (body: string) => `${HEAD}${body}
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
  vec3 b=body(uB,p,asp);
  b+=(1.-smoothstep(0.,.028,d))*.16*calm*m;
  vec3 c=m>=1.?b:mix(body(uA,p,asp)*(1.-.18*(1.-smoothstep(0.,.09,-d))*step(.001,e)),b,m);
  c+=ring(p)*.05;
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

/** One flat colour with slow veins. */
const BASE = POUR(`
vec3 body(vec3 k[4],vec2 p,float asp){
  vec3 c=k[0];
  vec2 q=p*1.5+vec2(uT*.018,-uT*.012);
  float w=fbm(q+1.7*fbm(q*1.1+uT*.03));
  float vein=smoothstep(.47,.5,w)*(1.-smoothstep(.5,.56,w));
  vec3 deep=c*c*.82+c*.05;
  c=mix(c,mix(c,deep,.55),smoothstep(.35,.85,w)*.55);
  c+=vein*.035;
  float glow=exp(-2.6*dot(p-vec2(.5,asp*.6),p-vec2(.5,asp*.6)));
  return mix(c*.93,min(c*1.07+.03,1.),glow);
}`)

/** Coloured light flowing through deep glass, brightest behind the cup. */
const GLASS = POUR(`
vec3 body(vec3 k[4],vec2 p,float asp){
  vec2 q=p*1.05+vec2(uT*.02,-uT*.015);
  float n=fbm(q*1.1-uT*.02),a=fbm(q+1.5*n),b=fbm(q*1.2+vec2(7.,3.)-1.4*n+uT*.025);
  vec3 c=mix(k[0],k[1],smoothstep(.2,.55,a));
  c=mix(c,k[2],smoothstep(.4,.62,b)*.9);
  c+=k[3]*.2*smoothstep(.05,0.,abs(a-.5))*smoothstep(.3,.55,b); // the light's edge, where the glass bends
  vec2 g=p-uCup.xy;
  c=mix(c,k[3],.5*exp(-3.2*dot(g,g)/(uCup.z*uCup.z)));
  return mix(c,k[0]*.8,smoothstep(.4,1.,abs(p.y/asp-.5)*2.)*.5);
}`)

/** Дала: the sky, the sun behind the cup, the hills it stands on. One sun sets, the next rises. */
const DALA = `${HEAD}
vec3 land(vec3 k[4],vec2 p,float asp,float dip){
  float y=clamp((p.y-uLay.x)/(asp-uLay.x),0.,1.);
  vec3 c=mix(k[1],k[0],smoothstep(0.,.72,y));
  float st=fbm(vec2(p.x*1.3+uT*.008,p.y*9.+.6*fbm(p*3.)));
  c=mix(c,mix(k[1],k[2],.4),smoothstep(.5,.78,st)*.42*smoothstep(.95,.2,y));
  float R=uCup.z*1.08,low=uLay.y<8.?R*.24:0.; // under the name, so it stays readable
  vec2 s=p-vec2(uCup.x,uCup.y-low-dip*(uCup.y-uLay.x+uCup.z*1.3));float r=length(s);
  c=mix(c,k[2],.5*exp(-2.4*max(r-R,0.)/R));
  c=mix(c,mix(k[2],mix(k[2],k[1],.75),smoothstep(R*.6,-R,s.y)),smoothstep(R+.0015,R-.0015,r));
  for(int i=0;i<4;i++){
    float f=float(i),x=p.x*(1.5+f*.35)+f*3.7+2.6;
    float h=uLay.x+.105-.05*f+(.15-.025*f)*(vn(vec2(x,f))-.5)+.028*(vn(vec2(x*3.1,f+9.))-.5);
    h=mix(h,uLay.x+.105-.05*f-.03,smoothstep(.45,.0,abs(p.x-uCup.x))*.5);
    vec3 g=mix(k[1],k[3],.38+f*.2);
    g=mix(g,mix(g,k[1],.35),smoothstep(.09,0.,h-p.y)*(1.-f*.2)); // the last light lies on the ridge
    c=mix(c,g,smoothstep(-.0012,.0012,h-p.y));
  }
  return mix(c,k[3]*.72,smoothstep(uLay.x-.05,-.05,p.y)*.6);
}
void main(){
  vec2 p=gl_FragCoord.xy/uR.x;float asp=uR.y/uR.x,e=uP;
  vec3 c=e<1.?mix(land(uA,p,asp,smoothstep(0.,.6,e)),land(uB,p,asp,1.-smoothstep(.35,1.,e)),smoothstep(.3,.7,e)):land(uB,p,asp,0.);
  c+=ring(p)*.05+(h21(gl_FragCoord.xy)-.5)*.05; // grain, like a printed poster
  gl_FragColor=vec4(c,1.);
}`

/** Құрақ: a patchwork medallion sewn around the cup, the same on every side. A new drink turns the patches over, from the
 *  cup outwards. */
const KURAK = `${HEAD}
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
  float top=uCup.y+S*(ic.y+1.)>uLay.y?1.:0.; // the name lies on plain cloth
  float shot=step(8.,uLay.y); // the ticket's screen: plain cloth under the cup, for the words and the rider
  float far=max(max(top,shot*step(ic.y,-3.5)),smoothstep(5.5,6.5,r));
  vec3 c=t<.5?patchAt(uA,a,q,uSeed,far):patchAt(uB,a,q,mod(uSeed*7.13+1.7,50.),far);
  vec2 ed=min(q,1.-q);float seam=min(ed.x,ed.y);
  c*=1.-.16*exp(-seam*26.)*(1.-far*.4);
  c*=1.+.05*(f.y-f.x)*(1.-far)+.035*(vn(gl_FragCoord.xy*vec2(.9,.22))-.5)+.035*(vn(gl_FragCoord.xy*vec2(.22,.9))-.5); // the weave
  if(seam<0.)c=(t<.5?uA[0]:uB[0])*.55;
  c*=mix(1.,.82+.18*w,step(.001,t)*step(t,.999));
  c+=ring(p)*.05;
  gl_FragColor=vec4(c,1.);
}`

const FRAG: Record<LookId, string> = { base: BASE, kurak: KURAK, dala: DALA, glass: GLASS }

const POUR_MS = 1050
const DPR = 1.5
/** Where the cup, the floor and the name are, in widths of the canvas from its bottom left corner. */
export type Place = { x: number; y: number; r: number; floor: number; name: number }
export type Liquid = { pour: (four: Four, x: number, fizz: boolean) => void; place: (at: Place) => void; ripple: (cx: number, cy: number) => void; run: (on: boolean) => void; dispose: () => void }

/** still: Reduce Motion. The colour then changes at once and nothing drifts: a frame is drawn only on a change. */
export function liquid(cv: HTMLCanvasElement, look: LookId, four: Four, still: boolean): Liquid {
  const g = program(cv, FRAG[look], false)
  cv.style.backgroundColor = four[0]
  if (!g) return { pour: (k) => void (cv.style.backgroundColor = k[0]), place: () => {}, ripple: () => {}, run: () => {}, dispose: () => {} }
  const unit = (k: Four) => k.flatMap(rgb).map((v) => v / 255)
  let a = unit(four), b = a
  let at: Place = { x: 0.5, y: 0.7, r: 0.3, floor: 0.4, name: 9 }, want = at, placed = false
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
    gl.uniform3f(u('uCup'), at.x, at.y, at.r)
    gl.uniform2f(u('uLay'), at.floor, at.name)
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
    const near = (k: keyof Place) => at[k] + (want[k] - at[k]) * 0.2
    at = { x: near('x'), y: near('y'), r: near('r'), floor: near('floor'), name: near('name') }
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
    pour(k, atX, fz) {
      const next = unit(k)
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
