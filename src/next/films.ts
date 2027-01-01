// The films of the splash (Film.tsx plays them; the admin's «Заставка» lists them), and the films and photos the owner brought
// himself, which stand in the same line. The build's: without an order of the owner's they come
// in this one: neighbours do not look alike, and the three targets of the steppe come by distance, 30, 50 and 70 m, with
// another film between them. ID is the file's name; settings.splash keeps it, so it never changes. A film is 3 to 4, without
// sound, 16 to 20 s, 4 to 8 MB, and ends with the whole sign and the cup between 7 and 84 % of its height: the button stands below (.nx-film in
// steklo.css). The build names it by its content (vite.config.ts), so a new version of it is a new address:
// under the old one browsers kept showing the version they had.
import bow from './rolik/s-lukom.mp4'
import silkRoad from './rolik/shelkovyy-put.mp4'
import snow from './rolik/pervyy-sneg.mp4'
import tea from './rolik/kazakhskiy-chay.mp4'
import zhamby from './rolik/zhamby.mp4'
import redArrow from './rolik/krasnaya-strela.mp4'
import qalqan from './rolik/qalqan.mp4'
import stars from './rolik/sozvezdie.mp4'
import puta from './rolik/puta.mp4'
import foam from './rolik/risunok-na-penke.mp4'
import aim from './rolik/tochnost.mp4'
import bowPic from './rolik/kadry/s-lukom.webp'
import silkRoadPic from './rolik/kadry/shelkovyy-put.webp'
import snowPic from './rolik/kadry/pervyy-sneg.webp'
import teaPic from './rolik/kadry/kazakhskiy-chay.webp'
import zhambyPic from './rolik/kadry/zhamby.webp'
import redArrowPic from './rolik/kadry/krasnaya-strela.webp'
import qalqanPic from './rolik/kadry/qalqan.webp'
import starsPic from './rolik/kadry/sozvezdie.webp'
import putaPic from './rolik/kadry/puta.webp'
import foamPic from './rolik/kadry/risunok-na-penke.webp'
import aimPic from './rolik/kadry/tochnost.webp'
import type { OwnFilm, Splash } from '../splash'

/** pic: a picture out of the middle of it, 270 × 360. winter: shown from December to February only. moving: something in it
 *  moves to the very end, so its last picture must not stay (Film.tsx). own: the owner's; photo: it stands still for its secs;
 *  at: it fills the screen with this point in sight, as object-position has it, and without that it stands there whole. */
export type FilmInfo = {
  id: string; name: string; about: string; src: string; pic: string; secs: number; winter?: true; moving?: true
  own?: true; photo?: true; at?: string
}

export const FILMS: readonly FilmInfo[] = [
  { id: 's-lukom', name: 'С луком', about: 'Лук из логотипа, стрела и кофейные зёрна', src: bow, pic: bowPic, secs: 18 },
  { id: 'shelkovyy-put', name: 'Шёлковый путь', about: 'Караван идёт по кофейным барханам', src: silkRoad, pic: silkRoadPic, secs: 20, moving: true },
  { id: 'pervyy-sneg', name: 'Первый снег', about: 'Снежинка на кофейной пенке', src: snow, pic: snowPic, secs: 19, winter: true, moving: true },
  { id: 'kazakhskiy-chay', name: 'Казахский чай', about: 'Чайник, пиала и чай с молоком', src: tea, pic: teaPic, secs: 17 },
  { id: 'zhamby', name: 'Жамбы', about: 'Золотая мишень, 30 метров', src: zhamby, pic: zhambyPic, secs: 20 },
  { id: 'krasnaya-strela', name: 'Красная стрела', about: 'Лёд, ягоды и красный напиток', src: redArrow, pic: redArrowPic, secs: 17 },
  { id: 'qalqan', name: 'Қалқан', about: 'Мишень-щит, 50 метров', src: qalqan, pic: qalqanPic, secs: 20 },
  { id: 'sozvezdie', name: 'Созвездие', about: 'Ночная степь, юрта и звёзды в чашке', src: stars, pic: starsPic, secs: 19 },
  { id: 'puta', name: 'Пута', about: 'Самая дальняя мишень, 70 метров', src: puta, pic: putaPic, secs: 20 },
  { id: 'risunok-na-penke', name: 'Рисунок на пенке', about: 'Молоко рисует логотип', src: foam, pic: foamPic, secs: 17 },
  { id: 'tochnost', name: 'Точность', about: 'Стрела в центр мишени и чашка кофе', src: aim, pic: aimPic, secs: 20 },
]

/** One of the owner's own among them. How a film of his ends nobody knows, so its last picture does not stay. */
export const ownFilm = ({ id, kind, name, src, pic, secs, at }: OwnFilm): FilmInfo => ({
  id, name, src, pic, secs, own: true, ...(at && { at: `${at[0]}% ${at[1]}%` }), ...(kind === 'photo' ? { about: 'Ваше фото', photo: true } : { about: 'Ваше видео', moving: true }),
})
/** All there are: the build's, then the owner's own. */
export const filmsWith = (s: Splash | null): readonly FilmInfo[] => [...FILMS, ...(s?.own ?? []).map(ownFilm)]

const winter = (at: Date) => [11, 0, 1].includes(at.getMonth())
/** Without the winter film in summer. */
export const inSeason = (films: readonly FilmInfo[], at = new Date()) => films.filter((f) => !f.winter || winter(at))
