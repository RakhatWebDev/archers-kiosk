// The cup seen from above: a target poured in milk. The arrow's hit stirs it, and the guest's sign settles out of it.
import { NOISE, program } from './gl'

const FRAG = `precision highp float;
uniform float uT,uV,uK,uW;uniform sampler2D uS,uA;varying vec2 vv;
${NOISE}
vec2 uvOf(){return gl_FragCoord.xy/RES;}
float field(vec2 uv,out float rv){
  rv=clamp(uV*1.6-.6*(1.-uV)*length(uv-.5),0.,1.);
  float lose=1.-rv;
  vec2 n=vec2(fbm(uv*5.+uT*.12),fbm(uv*5.+40.-uT*.1))-.5;
  vec2 q=uv+n*(.03*lose+.32*lose*lose)+n*.006;
  vec2 s=(q-.5)/.8+.5;
  float a=(s.x<0.||s.y<0.||s.x>1.||s.y>1.)?0.:mix(texture2D(uA,s).r,texture2D(uS,s).r,uK);
  return a*smoothstep(.12,.8,rv);
}
void main(){
  vec2 uv=uvOf(),c=uv-.5;float r=length(c)*2.;
  float wave=sin((r-uW)*26.)*exp(-pow((r-uW)*5.,2.))*max(0.,1.-uW*.7);  // the ring that runs out from the hit
  uv+=c/max(r,.05)*wave*.035;
  float rv,x1,x2;float f=field(uv,rv);
  float e=.006;
  float gx=field(uv+vec2(e,0.),x1)-f,gy=field(uv+vec2(0.,e),x2)-f;
  float tw=5.*(1.-r)+uT*.05;                      // stirred: turned more the closer to the middle, with no seam
  vec2 st=mat2(cos(tw),-sin(tw),sin(tw),cos(tw))*c;
  float sw=fbm(vec2(st.x*3.2,st.y*7.)+1.6*vn(c*4.+uT*.04));
  vec3 crema=mix(vec3(.42,.2,.07),vec3(.78,.47,.2),smoothstep(.25,.8,sw));
  crema*=1.-.45*smoothstep(.72,1.,r);
  crema+=wave*.09;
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

const STIR_MS = 260 // the target breaks up
const SETTLE_MS = 1500 // the sign comes out
const TARGET = '<circle cx="100" cy="100" r="88"/><circle cx="100" cy="100" r="66" fill="#000"/><circle cx="100" cy="100" r="46"/><circle cx="100" cy="100" r="25" fill="#000"/><circle cx="100" cy="100" r="10"/>'

export type Foam = { hit: () => void; dispose: () => void }

/** A target in the cup; after hit() it turns into `art`. onDrawn when the sign has settled. */
export function foam(cv: HTMLCanvasElement, art: string, o: { still: boolean; onDrawn: () => void }): Foam {
  const px = Math.round(Math.min(900, cv.clientWidth * Math.min(devicePixelRatio || 1, 2))) || 600
  cv.width = cv.height = px
  const g = program(cv, FRAG.replace('varying vec2 vv;', '').replace('RES', px.toFixed(1)), true)
  if (!g) {
    let tm = 0
    return { hit() { cv.classList.add('nx-foam-flat'); tm = window.setTimeout(o.onDrawn, 300) }, dispose: () => clearTimeout(tm) } // no WebGL: the page shows the sign as a picture
  }
  const { gl, u } = g
  gl.viewport(0, 0, px, px)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
  const canvas = (n: number) => Object.assign(document.createElement('canvas'), { width: n, height: n })
  const load = (unit: number, svg: string) => {
    const big = canvas(512), sc = big.getContext('2d')!
    sc.fillStyle = '#000'
    sc.fillRect(0, 0, 512, 512)
    const tex = gl.createTexture(), send = () => {
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, big)
    }
    send()
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE)
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR)
    const img = new Image()
    img.onload = () => {
      // drawn small, then enlarged: the soft edge is what the shader's threshold rounds into milk
      const small = canvas(150)
      small.getContext('2d')!.drawImage(img, 0, 0, 150, 150)
      sc.imageSmoothingQuality = 'high'
      sc.drawImage(small, 0, 0, 512, 512)
      if (gone) return
      send()
      if (o.still) paint(0)
    }
    img.src = `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="150" height="150" viewBox="0 0 200 200" fill="#fff"><rect width="200" height="200" fill="#000"/>${svg}</svg>`)}`
    return tex
  }

  let raf = 0, gone = false, hitAt = 0, over = false
  const born = performance.now()
  const paint = (now: number) => {
    const t = hitAt ? now - hitAt : -1
    const v = t < 0 ? 1 : t < STIR_MS ? 1 - t / STIR_MS : 1 - (1 - Math.min(1, (t - STIR_MS) / SETTLE_MS)) ** 3
    gl.uniform1f(u('uT'), o.still ? 0 : (now - born) / 1000)
    gl.uniform1f(u('uV'), o.still ? 1 : v)
    gl.uniform1f(u('uK'), t >= (o.still ? 0 : STIR_MS) ? 1 : 0)
    gl.uniform1f(u('uW'), t < 0 || o.still ? 9 : (t / 1000) * 1.5) // 9: far outside the cup
    g.draw()
    if (t >= STIR_MS + SETTLE_MS && !over) { over = true; o.onDrawn() }
  }
  const tex = [load(0, art), load(1, TARGET)]
  gl.uniform1i(u('uS'), 0)
  gl.uniform1i(u('uA'), 1)
  const tick = (now: number) => {
    raf = requestAnimationFrame(tick)
    paint(now)
  }
  if (!o.still) raf = requestAnimationFrame(tick)
  return {
    hit() {
      if (hitAt) return
      hitAt = performance.now()
      if (o.still) { paint(hitAt); over = true; o.onDrawn() }
    },
    dispose() {
      gone = true
      cancelAnimationFrame(raf)
      tex.forEach((x) => gl.deleteTexture(x))
      g.dispose()
    },
  }
}
