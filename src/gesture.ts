// Touch rules as pure functions: swipe-down on the drink photo (the maths iOS uses for a sheet the finger pulls)
// and the fresh-screen guard.

/** Where a release at v px/s would coast to, with the iOS deceleration rate d (UIScrollView .normal). */
export const project = (v: number, d = 0.998) => ((v / 1000) * d) / (1 - d)

/** An overdrag of o px moves about c × o at first, gets harder the further it goes and never passes dim. */
export const rubberband = (o: number, dim: number, c = 0.55) => (o * dim * c) / (dim + c * Math.abs(o))

/** Put the drink back once the pull plus where its flick would coast passes 30% of the sheet. */
export const shouldDismiss = (dy: number, v: number, h: number) => dy + project(v) > 0.3 * h

/** Shown at `shownAt`, a screen (or anything that appeared or vanished under the finger) ignores taps until 350 ms later
 *  (about iOS's double-tap window): the 2nd tap of a double tap must not land on what is now underneath. */
export const tooFresh = (shownAt: number, now: number) => now - shownAt < 350

/** Rubber-band a value outside [min, max] (dim: the band's give); inside it passes through. */
export const band = (v: number, min: number, max: number, dim: number) =>
  v < min ? min + rubberband(v - min, dim) : v > max ? max + rubberband(v - max, dim) : v

/** The snap point nearest to where a release at pos with velocity v (px/s) would coast. */
export const snap = (points: number[], pos: number, v = 0) => {
  const aim = pos + project(v)
  return points.reduce((a, b) => (Math.abs(b - aim) < Math.abs(a - aim) ? b : a))
}
