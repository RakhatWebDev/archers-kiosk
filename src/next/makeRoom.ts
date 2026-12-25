/** The stage takes what the pane leaves of the screen (--opt). Set on the stage alone: on the root it would be worked out again for the
 *  whole menu too. */
export const makeRoom = (pane: HTMLElement) =>
  pane.closest('.nx-scene')!.querySelector<HTMLElement>('.nx-stage')!.style.setProperty('--opt', `${pane.closest<HTMLElement>('.nx-opts')!.offsetHeight}px`)
