// The cup seen from above: coffee, and a sign that settles out of the milk where the finger goes. A finger is optional:
// left alone, the cup draws the sign by itself.
import { NOISE, program } from './gl'

const FRAG = `precision highp float;
uniform float uT,uV;uniform sampler2D uS,uM;varying vec2 vv;
${NOISE}
vec2 uvOf(){return gl_FragCoord.xy/RES;}
float field(vec2 uv,out float rv){
  float m=texture2D(uM,uv).r;
  rv=clamp(m*1.15+uV*1.6-.6*(1.-uV)*length(uv-.5),0.,1.);
  float lose=1.-rv;
  vec2 n=vec2(fbm(uv*5.+uT*.12),fbm(uv*5.+40.-uT*.1))-.5;
  vec2 q=uv+n*(.03*lose+.32*lose*lose)+n*.006;
  vec2 s=(q-.5)/.8+.5;
  float a=(s.x<0.||s.y<0.||s.x>1.||s.y>1.)?0.:texture2D(uS,s).r;
  return a*smoothstep(.12,.8,rv);
}
void main(){
  vec2 uv=uvOf(),c=uv-.5;float r=length(c)*2.;
  float rv,x1,x2;float f=field(uv,rv);
  float e=.006;
  float gx=field(uv+vec2(e,0.),x1)-f,gy=field(uv+vec2(0.,e),x2)-f;
  float tw=5.*(1.-r)+uT*.05;                      // stirred: turned more the closer to the middle, with no seam
  vec2 st=mat2(cos(tw),-sin(tw),sin(tw),cos(tw))*c;
  float sw=fbm(vec2(st.x*3.2,st.y*7.)+1.6*vn(c*4.+uT*.04));
  vec3 crema=mix(vec3(.42,.2,.07),vec3(.78,.47,.2),smoothstep(.25,.8,sw));
  crema=mix(crema,vec3(.86,.6,.33),.35*texture2D(uM,uv).r*(1.-uV));
  crema*=1.-.45*smoothstep(.72,1.,r);
  float bub=smoothstep(.93,1.,vn(uv*95.))*smoothstep(.55,.95,r);
  crema+=bub*.12;
  float m=smoothstep(.40,.56,f);
  vec3 milk=vec3(1.,.955,.875);
  milk=mix(vec3(.93,.77,.56),milk,smoothstep(.45,.8,f));
  milk+=clamp((-gx+gy)*.9,-.16,.12);
  vec3 col=mix(crema,milk,m);
  col*=1.-.28*(1.-m)*smoothstep(.12,.42,f);
  col+=.07*smoothstep(.5,0.,length(c-vec2(-.16,.2)));
  float a=smoothstep(1.,.985,r);
  gl_FragColor=vec4(col*a,a);
}`

const MASK = 128
const GRID = 14
const IDLE_MS = 2600 // no finger: the cup starts by itself
const SETTLE_MS = 1500
export type Foam = { rub: (cx: number, cy: number) => void; finish: () => void; dispose: () => void }

export function foam(cv: HTMLCanvasElement, art: string, o: { still: boolean; onDrawn: () => void }): Foam {
  const px = Math.round(Math.min(900, cv.clientWidth * Math.min(devicePixelRatio || 1, 2))) || 600
  cv.width = cv.height = px
  const g = program(cv, FRAG.replace('varying vec2 vv;', '').replace('RES', px.toFixed(1)), true)
  let over = false
  const drawn = () => { if (!over) { over = true; o.onDrawn() } }
  if (!g) {
    cv.classList.add('nx-foam-flat') // no WebGL: the page shows the sign as a picture
    const tm = setTimeout(drawn, 600)
    return { rub: () => {}, finish: drawn, dispose: () => clearTimeout(tm) }
  }
  const { gl, u } = g
  gl.viewport(0, 0, px, px)
  const tex = (unit: number, src: TexImageSource) => {
    const t = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE)
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src)
    return t
  }
  const canvas = (n: number) => Object.assign(document.createElement('canvas'), { width: n, height: n })
  const mask = canvas(MASK), mc = mask.getContext('2d')!
  mc.fillStyle = '#000'
  mc.fillRect(0, 0, MASK, MASK)
  const sign = canvas(512), sc = sign.getContext('2d')!
  sc.fillStyle = '#000'
  sc.fillRect(0, 0, 512, 512)
  const tS = tex(0, sign), tM = tex(1, mask)
  gl.uniform1i(u('uS'), 0)
  gl.uniform1i(u('uM'), 1)
  const img = new Image()
  img.onload = () => {
    // drawn small, then enlarged: the soft edge is what the shader's threshold rounds into milk
    const small = canvas(150)
    small.getContext('2d')!.drawImage(img, 0, 0, 150, 150)
    sc.imageSmoothingQuality = 'high'
    sc.drawImage(small, 0, 0, 512, 512)
    if (gone) return
    gl.activeTexture(gl.TEXTURE0)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sign)
    if (o.still) { v = 1; draw(0); drawn() }
  }
  img.src = `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="150" height="150" viewBox="0 0 200 200" fill="#fff"><rect width="200" height="200" fill="#000"/>${art}</svg>`)}`

  let v = 0, v0 = 0, raf = 0, settleAt = 0, dirty = false, gone = false, prev: { x: number; y: number } | null = null
  const born = performance.now()
  let touched = born
  const cells = new Set<number>()
  const draw = (t: number) => {
    if (dirty) {
      dirty = false
      gl.activeTexture(gl.TEXTURE1)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mask)
    }
    gl.uniform1f(u('uT'), t)
    gl.uniform1f(u('uV'), v)
    g.draw()
  }
  const finish = () => { if (!settleAt) { settleAt = performance.now(); v0 = v } }
  const tick = (now: number) => {
    raf = requestAnimationFrame(tick)
    if (!settleAt && now - touched > IDLE_MS) finish()
    if (settleAt && v < 1) {
      const k = Math.min(1, (now - settleAt) / SETTLE_MS)
      v = v0 + (1 - v0) * (1 - (1 - k) ** 3)
      if (k >= 1) { v = 1; drawn() }
    }
    draw((now - born) / 1000)
  }
  if (!o.still) raf = requestAnimationFrame(tick)
  const dab = (x: number, y: number) => {
    const R = MASK * 0.15
    const gr = mc.createRadialGradient(x, y, 0, x, y, R)
    gr.addColorStop(0, 'rgba(255,255,255,.55)')
    gr.addColorStop(1, 'rgba(255,255,255,0)')
    mc.fillStyle = gr
    mc.fillRect(x - R, y - R, 2 * R, 2 * R)
    for (let i = 0; i < GRID * GRID; i++) {
      const gx = ((i % GRID) + 0.5) / GRID, gy = (Math.floor(i / GRID) + 0.5) / GRID
      if (Math.hypot(gx - 0.5, gy - 0.5) < 0.38 && Math.hypot(gx - x / MASK, gy - y / MASK) < 0.11) cells.add(i)
    }
  }
  return {
    rub(cx, cy) {
      const r = cv.getBoundingClientRect()
      const at = { x: ((cx - r.left) / r.width) * MASK, y: ((cy - r.top) / r.height) * MASK }
      const n = prev && performance.now() - touched < 120 ? Math.ceil(Math.hypot(at.x - prev.x, at.y - prev.y) / 5) : 1
      for (let i = 1; i <= n; i++) dab(n > 1 ? prev!.x + ((at.x - prev!.x) * i) / n : at.x, n > 1 ? prev!.y + ((at.y - prev!.y) * i) / n : at.y)
      prev = at
      touched = performance.now()
      dirty = true
      if (cells.size > GRID * GRID * 0.2) finish() // under half the cup is enough: the rest settles by itself
    },
    finish,
    dispose() {
      gone = true
      cancelAnimationFrame(raf)
      gl.deleteTexture(tS)
      gl.deleteTexture(tM)
      g.dispose()
    },
  }
}
