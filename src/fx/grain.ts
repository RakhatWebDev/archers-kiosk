// The splash's film grain: one small tile of SVG fractal noise (feTurbulence), built once as a data URI and tiled by CSS
// over each chapter's ground (vitrina sets it as --m1-grain; .m1-ground::after in index.css). Grey noise around mid-grey,
// laid on with soft-light, only shades the chapter's own colour lighter and darker: no new tone. Never animated itself:
// painted once with the ground.
export const GRAIN_PX = 160

/** The tile's SVG: grey fractal noise, opaque, stitched so the tile repeats without a seam. */
export function grainSvg(px = GRAIN_PX, seed = 7) {
  // luminance → grey, alpha 1; the slope 4 around .5 gives the specks contrast (soft-light is gentle) without leaving mid-grey
  const grey = '.33 .33 .33 0 0 .33 .33 .33 0 0 .33 .33 .33 0 0 0 0 0 0 1'
  const k = "<feFuncR type='linear' slope='4' intercept='-1.5'/><feFuncG type='linear' slope='4' intercept='-1.5'/><feFuncB type='linear' slope='4' intercept='-1.5'/>"
  return `<svg xmlns='http://www.w3.org/2000/svg' width='${px}' height='${px}'><filter id='g' x='0' y='0' width='100%' height='100%' color-interpolation-filters='sRGB'>` +
    `<feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' seed='${seed}' stitchTiles='stitch'/>` +
    `<feColorMatrix values='${grey}'/><feComponentTransfer>${k}</feComponentTransfer></filter>` +
    `<rect width='100%' height='100%' filter='url(#g)'/></svg>`
}

let uri = ''
/** The CSS url() of the tile, built on the first call and kept. */
export const grainUri = () => (uri ||= `url("data:image/svg+xml,${encodeURIComponent(grainSvg())}")`)
