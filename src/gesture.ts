// Touch rules as pure functions: swipe-down on the drink photo (the maths iOS uses for a sheet the finger pulls)
// and the fresh-screen guard.

/** Where a release at v px/s would coast to, with the iOS deceleration rate d (UIScrollView .normal). */
export const project = (v: number, d = 0.998) => ((v / 1000) * d) / (1 - d)

/** An overdrag of o px moves about c × o at first, gets harder the further it goes and never passes dim. */
export const rubberband = (o: number, dim: number, c = 0.55) => (o * dim * c) / (dim + c * Math.abs(o))

/** Put the drink back once the pull plus where its flick would coast passes 30% of the sheet. */
export const shouldDismiss = (dy: number, v: number, h: number) => dy + project(v) > 0.3 * h

/** Shown at `shownAt`, a screen ignores its main button until 350 ms later (about iOS's double-tap window):
 *  the 2nd tap of a double tap on the control before it must not land there. */
export const tooFresh = (shownAt: number, now: number) => now - shownAt < 350
