// The little WebGL both canvases share: one full-screen triangle, one fragment shader. null when there is no WebGL
// (the page then keeps its plain colours).
export type Prog = { gl: WebGLRenderingContext; u: (name: string) => WebGLUniformLocation | null; draw: () => void; dispose: () => void }

export function program(cv: HTMLCanvasElement, frag: string, alpha: boolean): Prog | null {
  const gl = cv.getContext('webgl', { alpha, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' })
  if (!gl) return null
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) console.error(gl.getShaderInfoLog(s))
    return s
  }
  const p = gl.createProgram()
  const vs = sh(gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}')
  const fs = sh(gl.FRAGMENT_SHADER, frag)
  gl.attachShader(p, vs)
  gl.attachShader(p, fs)
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null
  gl.useProgram(p)
  const buf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const a = gl.getAttribLocation(p, 'a')
  gl.enableVertexAttribArray(a)
  gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0)
  const seen = new Map<string, WebGLUniformLocation | null>()
  return {
    gl,
    u: (n) => {
      if (!seen.has(n)) seen.set(n, gl.getUniformLocation(p, n))
      return seen.get(n)!
    },
    draw: () => gl.drawArrays(gl.TRIANGLES, 0, 3),
    // StrictMode mounts an effect twice on one canvas, so the context itself must survive: only its objects go
    dispose: () => {
      gl.deleteBuffer(buf)
      gl.deleteShader(vs)
      gl.deleteShader(fs)
      gl.deleteProgram(p)
    },
  }
}

export const NOISE = `
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*vn(p);p=p*2.03+17.;a*=.5;}return s;}
`
