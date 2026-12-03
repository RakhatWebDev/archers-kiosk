// Swipe-down on the drink photo: the maths iOS uses for a sheet the finger pulls, as pure functions.

/** Where a release at v px/s would coast to, with the iOS deceleration rate d (UIScrollView .normal). */
export const project = (v: number, d = 0.998) => ((v / 1000) * d) / (1 - d)

/** An overdrag of o px moves about c × o at first, gets harder the further it goes and never passes dim. */
export const rubberband = (o: number, dim: number, c = 0.55) => (o * dim * c) / (dim + c * Math.abs(o))

/** Put the drink back once the pull plus where its flick would coast passes 30% of the sheet. */
export const shouldDismiss = (dy: number, v: number, h: number) => dy + project(v) > 0.3 * h
