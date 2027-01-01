// The shop's own photo session of 21 December 2026: which photo is which drink. The cut-outs are named by the photo
// (photos/cut/photo-64.webp, its frames from above in photos/lean), so giving a photo to another drink is a change of one line
// here. A drink taken out of the list has its stock picture again, if there is one under its own name.
export const SHOTS: Record<string, string> = {
  'bumble': 'photo-64',
  'iced-matcha': 'photo-75',
  'shake-choc': 'photo-72',
  'shake-straw': 'photo-78',
  'berry-target': 'photo-56',
  // By their look: the shop has yet to say whether the names are right. The numbers are those of the sheet it was sent; 8, the
  // blue one, is not in the menu.
  'red-arrow': 'photo-37', // 1
  'lem-raspberry': 'photo-39', // 2
  'lem-cherry': 'photo-44', // 3
  'shake-plombir': 'photo-69', // 4
  'shake-banana': 'photo-85', // 5
  'green-arrow': 'photo-50', // 6, yellow with dark seeds
  'iced-urbech': 'photo-90', // 7, beige with specks
  'lem-kiwi': 'photo-47', // 9
  'tropic-archer': 'photo-53', // 10
}
/** The name of a drink's cut-out. */
export const shotOf = (id: string) => (Object.hasOwn(SHOTS, id) ? SHOTS[id] : id)
