// The cup seen from above: coffee, and a sign that settles out of the milk by itself.
import { NOISE, program } from './gl'

const FRAG = `precision highp float;
uniform float uT,uV;uniform sampler2D uS;varying vec2 vv;
${NOISE}
vec2 uvOf(){return gl_FragCoord.xy/RES;}
float field(vec2 uv,out float rv){
  rv=clamp(uV*1.6-.6*(1.-uV)*length(uv-.5),0.,1.);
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

const START_MS = 500 // the cup lands first
const SETTLE_MS = 2300

/** Draws `art` in the cup once; onDrawn when it has settled. Returns the clean-up. */
export function foam(cv: HTMLCanvasElement, art: string, o: { still: boolean; onDrawn: () => void }): () => void {
  const px = Math.round(Math.min(900, cv.clientWidth * Math.min(devicePixelRatio || 1, 2))) || 600
  cv.width = cv.height = px
  const g = program(cv, FRAG.replace('varying vec2 vv;', '').replace('RES', px.toFixed(1)), true)
  let over = false
  const drawn = () => { if (!over) { over = true; o.onDrawn() } }
  if (!g) {
    cv.classList.add('nx-foam-flat') // no WebGL: the page shows the sign as a picture
    const tm = setTimeout(drawn, 600)
    return () => clearTimeout(tm)
  }
  const { gl, u } = g
  gl.viewport(0, 0, px, px)
  const canvas = (n: number) => Object.assign(document.createElement('canvas'), { width: n, height: n })
  const sign = canvas(512), sc = sign.getContext('2d')!
  sc.fillStyle = '#000'
  sc.fillRect(0, 0, 512, 512)
  const tex = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE)
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sign)
  gl.uniform1i(u('uS'), 0)
  const img = new Image()
  img.onload = () => {
    // drawn small, then enlarged: the soft edge is what the shader's threshold rounds into milk
    const small = canvas(150)
    small.getContext('2d')!.drawImage(img, 0, 0, 150, 150)
    sc.imageSmoothingQuality = 'high'
    sc.drawImage(small, 0, 0, 512, 512)
    if (gone) return
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sign)
    if (o.still) { v = 1; draw(0); drawn() }
  }
  img.src = `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="150" height="150" viewBox="0 0 200 200" fill="#fff"><rect width="200" height="200" fill="#000"/>${art}</svg>`)}`

  let v = 0, raf = 0, gone = false
  const born = performance.now()
  const draw = (t: number) => {
    gl.uniform1f(u('uT'), t)
    gl.uniform1f(u('uV'), v)
    g.draw()
  }
  const tick = (now: number) => {
    raf = requestAnimationFrame(tick)
    if (v < 1) {
      const k = Math.min(1, Math.max(0, (now - born - START_MS) / SETTLE_MS))
      v = 1 - (1 - k) ** 3
      if (k >= 1) drawn()
    }
    draw((now - born) / 1000)
  }
  if (!o.still) raf = requestAnimationFrame(tick)
  return () => {
    gone = true
    cancelAnimationFrame(raf)
    gl.deleteTexture(tex)
    g.dispose()
  }
}
