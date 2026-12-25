// «Заставка»: what the new kiosk shows while it waits for a guest. The owner picks the drinks and the films, brings films and photos
// of his own, puts all of it in order and says how often a film comes. The strip on top is the showing as it will go; a tap on it
// plays it from there. Nothing leaves the page before «Сохранить»; his files go then too.
import { useEffect, useRef, useState } from 'react'
import type { Menu, Product } from '../data'
import { FILMS, filmsWith, inSeason, type FilmInfo } from '../next/films'
import { parade } from '../next/palette'
import { Face, Podium } from '../next/Podium'
import { reel, tidy } from '../next/reel'
import { stars } from '../next/sets'
import { DRINK_MS, EVERY, EVERY_MAX, FILM_SECS, drinksOf, filmList, filmsOf, moved, showing, type Splash as Setting, type Turn } from '../splash'
import { drop, storeOwn, sweep, type OwnDraft } from './ownFile'
import OwnPanel, { Shot } from './OwnPanel'
import { Sortable } from './Sortable'
import { Switch, nDrinks, useModalKeys, type Db, type RunFn } from './ui'

/** The setting before «Сохранить»: among his own films and photos some are still files of this page. */
export type SplashDraft = Omit<Setting, 'own'> & { own: OwnDraft[] }

const byItself = (on: Product[]) => stars(parade(on))
const same = (a: Setting, b: Setting) => JSON.stringify(a) === JSON.stringify(b)

/** What the page starts from: the owner's setting with every film of this build in it, or the build's own showing. */
function startOf(s: Setting | null, products: Product[]): Setting {
  const stars = byItself(products.map((p) => ({ ...p, off: false }))).map((p) => p.id) // also those that are not on sale today
  if (!s) return { drinks: stars, films: FILMS.map((f) => f.id), off: [], every: EVERY, own: [] }
  const films = filmList(filmsWith(s), s), drinks = s.drinks.filter((id) => products.some((p) => p.id === id))
  return { drinks: drinks.length ? drinks : stars, films: films.map((f) => f.film.id), off: films.flatMap((f) => (f.on ? [] : [f.film.id])), every: s.every, own: s.own }
}
/** How long a film goes on the splash. */
const secsOf = (f: FilmInfo) => Math.min(f.secs, FILM_SECS)

export default function Splash({ db, menu, saved, can, ownMax, draft, onDraft, busy, run, onEdit }: {
  db: Db
  menu: Menu
  saved: Setting | null
  can: boolean // the database has the setting
  ownMax: number // how many of his own it takes, 0 before its update
  draft: SplashDraft | null // kept by the page, so a look at another tab does not lose it
  onDraft: (s: SplashDraft | null) => void
  busy: boolean
  run: RunFn
  onEdit: (p: Product) => void
}) {
  const [play, setPlay] = useState<{ turns: Turn<FilmInfo>[]; at: number } | null>(null)
  const [picking, setPicking] = useState(false)
  const [panel, setPanel] = useState<{ was?: OwnDraft } | null>(null)
  const start = startOf(saved, menu.products), d: SplashDraft = draft ?? start, dirty = !same(d, start)
  // the build's showing; what he brought himself waits in the list, switched off
  const build = startOf(null, menu.products), mine = d.own.map((o) => o.id), plain: SplashDraft = { ...build, films: [...build.films, ...mine], off: mine, own: d.own }
  const set = (next: Partial<SplashDraft>) => onDraft({ ...d, ...next })

  const chosen = d.drinks.flatMap((id) => menu.products.filter((p) => p.id === id))
  const all = filmsWith(d), films = d.films.flatMap((id) => all.filter((f) => f.id === id)), on = films.filter((f) => !d.off.includes(f.id))
  const fresh = new Set(filmList(FILMS, saved).flatMap((f) => (f.fresh ? [f.film.id] : [])))
  const season = inSeason(films)
  const turns = showing(drinksOf(menu.products, d, byItself), inSeason(filmsOf(all, d)), d.every)
  const minutes = Math.max(1, Math.round(turns.reduce((s, t) => s + ('film' in t ? secsOf(t.film) : DRINK_MS / 1000), 0) / 60))
  const toggle = (id: string) => set({ drinks: d.drinks.includes(id) ? d.drinks.filter((x) => x !== id) : [...d.drinks, id] })
  const kept = [...new Set([...filmsWith(saved), ...all].map((f) => f.src))].join(' ')

  /** A new one goes first, a changed one stays where it is. */
  function put(own: OwnDraft) {
    const known = d.own.some((o) => o.id === own.id)
    set(known ? { own: d.own.map((o) => (o.id === own.id ? own : o)) } : { own: [...d.own, own], films: [own.id, ...d.films] })
    setPanel(null)
  }
  function remove(own: OwnDraft) {
    drop(own)
    const not = (id: string) => id !== own.id
    set({ own: d.own.filter((o) => not(o.id)), films: d.films.filter(not), off: d.off.filter(not) })
    setPanel(null)
  }
  function discard() {
    d.own.forEach(drop)
    onDraft(null)
  }

  const files = d.own.flatMap((o) => o.file ?? []), sending = busy && files.length > 0
  async function save() {
    const ok = await run(async () => {
      let next = d
      for (const own of d.own.filter((o) => o.file)) {
        const there = await storeOwn(db, own)
        next = { ...next, own: next.own.map((o) => (o.id === own.id ? there : o)) }
        onDraft(next) // after an error the next try does not send it again
        drop(own)
      }
      return [{ fn: 'set_splash', args: { p_splash: same(next, build) ? null : next } }]
    }, 'Заставка сохранена', [{ fn: 'set_splash', args: { p_splash: saved } }])
    if (!ok) return
    onDraft(null)
    void sweep(db).catch(() => {}) // what it left behind goes another time
  }

  return (
    <main className="a-splash">
      {!can && <p className="a-old-db" role="note">Порядок заставки можно будет сохранить после обновления базы.</p>}
      {can && !ownMax && <p className="a-old-db" role="note">Свои видео и фото можно будет добавить после обновления базы.</p>}
      <section className="a-card a-reel" aria-labelledby="a-reel-title">
        <div className="a-card-head">
          <h2 id="a-reel-title">Так пойдёт показ</h2>
          <span className="a-count">круг около {minutes} мин</span>
          <button type="button" className="a-btn a-btn-outline a-btn-sm" onClick={() => setPlay({ turns, at: 0 })}><i className="a-play" aria-hidden="true" />Посмотреть</button>
        </div>
        <ol className="a-strip">
          {turns.map((t, i) => {
            const name = 'film' in t ? t.film.name : t.drink.name.ru
            return (
              <li key={i}>
                <button type="button" className={'film' in t ? 'is-film' : undefined} onClick={() => setPlay({ turns, at: i })}
                  aria-label={`${i + 1}. ${'film' in t ? (t.film.photo ? 'Фото' : 'Ролик') : 'Напиток'} ${name}: показать с этого места`}>
                  {'film' in t ? <Still film={t.film} /> : <Face p={t.drink} />}
                  <span>{name}</span>
                </button>
              </li>
            )
          })}
        </ol>
      </section>

      <div className="a-splash-lists" inert={sending}>
        <section className="a-card" aria-labelledby="a-sd-title">
          <div className="a-card-head">
            <h2 id="a-sd-title">Напитки</h2>
            <span className="a-count">{chosen.length}</span>
            <button type="button" className="a-btn a-btn-outline a-btn-sm" onClick={() => setPicking(true)}>Выбрать напитки</button>
          </div>
          <Sortable items={chosen} keyOf={(p) => p.id} nameOf={(p) => p.name.ru} onMove={(from, to) => set({ drinks: moved(chosen.map((p) => p.id), from, to) })}>
            {(p) => (
              <>
                <Face p={p} />
                <div className="a-sort-what">
                  <p className="a-name">{p.name.ru}</p>
                  {p.off && <p className="a-sub">Сегодня нет: на заставке пропускается</p>}
                  <button type="button" className="a-sub a-link" onClick={() => onEdit(p)} aria-label={`Изменить фото: ${p.name.ru}`}>Изменить фото</button>
                </div>
                <button type="button" className="a-x" disabled={chosen.length < 2} onClick={() => toggle(p.id)} aria-label={`Убрать с заставки: ${p.name.ru}`}
                  title={chosen.length < 2 ? 'Нужен хотя бы один напиток' : 'Убрать с заставки'}>×</button>
              </>
            )}
          </Sortable>
        </section>

        <section className="a-card" aria-labelledby="a-sf-title">
          <div className="a-card-head">
            <h2 id="a-sf-title">Ролики и фото</h2>
            <span className="a-count">{on.length === films.length ? `все ${films.length}` : `${on.length} из ${films.length}`}</span>
            {ownMax > 0 && <button type="button" className="a-btn a-btn-outline a-btn-sm a-own-add" disabled={d.own.length >= ownMax} onClick={() => setPanel({})}>Добавить видео или фото</button>}
          </div>
          {ownMax > 0 && d.own.length >= ownMax && <p className="a-hint">Своих видео и фото может быть до {ownMax}. Чтобы добавить новое, удалите лишнее.</p>}
          <div className="a-often" role="group" aria-label="Как часто идёт ролик или фото">
            <span>{on.length ? 'Ролик или фото идёт после' : 'Всё выключено, идут только напитки'}</span>
            {on.length > 0 && (
              <span className="a-step">
                <button type="button" disabled={d.every <= 1} onClick={() => set({ every: d.every - 1 })} aria-label="Чаще">−</button>
                <b aria-live="polite">{d.every === 1 ? 'каждого напитка' : `каждых ${nDrinks(d.every, true)}`}</b>
                <button type="button" disabled={d.every >= EVERY_MAX} onClick={() => set({ every: d.every + 1 })} aria-label="Реже">+</button>
              </span>
            )}
          </div>
          <Sortable items={films} keyOf={(f) => f.id} nameOf={(f) => f.name} onMove={(from, to) => set({ films: moved(d.films, from, to) })}>
            {(f) => {
              const shown = !d.off.includes(f.id)
              return (
                <>
                  <button type="button" className={`a-pic${shown ? '' : ' is-off'}`} onClick={() => setPlay({ turns: [{ film: f }], at: 0 })} aria-label={`Посмотреть ${f.photo ? 'фото' : 'ролик'} «${f.name}»`}>
                    <Still film={f} />
                  </button>
                  <div className={`a-sort-what${shown ? '' : ' is-off'}`}>
                    <p className="a-name">{f.name}{fresh.has(f.id) && <em className="a-new-tag">Новый</em>}</p>
                    <p className="a-sub">{f.about} ·&nbsp;{secsOf(f)}&nbsp;с</p>
                    {f.own && <button type="button" className="a-sub a-link" onClick={() => setPanel({ was: d.own.find((o) => o.id === f.id) })} aria-label={`Изменить: ${f.name}`}>Изменить</button>}
                    {f.winter && <p className="a-sub">{season.includes(f) ? 'Идёт с декабря по февраль' : 'Сейчас не идёт: только с декабря по февраль'}</p>}
                  </div>
                  <Switch on={shown} label={`${f.photo ? 'Фото' : 'Ролик'} «${f.name}» на заставке`} onToggle={() => set({ off: shown ? [...d.off, f.id] : d.off.filter((id) => id !== f.id) })} />
                </>
              )
            }}
          </Sortable>
        </section>
      </div>

      {!same(d, plain) && (
        <button type="button" className="a-btn a-btn-ghost a-btn-sm a-reset" disabled={busy} onClick={() => onDraft(plain)}>
          Вернуть обычный показ: {nDrinks(build.drinks.length)} и {mine.length ? 'наши ролики' : 'все ролики'}
        </button>
      )}

      {dirty && can && (
        <div className="a-dock" role="region" aria-label="Изменения заставки">
          <span aria-live="polite">{sending ? `Загружаем файл на сайт, ${Math.max(1, Math.round(files.reduce((n, f) => n + f.size, 0) / 1048576))} МБ. Не закрывайте страницу` : 'На киоске пока по-старому'}</span>
          <button type="button" className="a-btn a-btn-ghost" disabled={busy} onClick={discard}>Отменить</button>
          <button type="button" className="a-btn a-btn-primary" disabled={busy} onClick={() => void save()}>{sending ? 'Загружаем…' : busy ? 'Сохраняем…' : 'Сохранить'}</button>
        </div>
      )}
      {picking && <Picker menu={menu} chosen={d.drinks} onToggle={toggle} onClose={() => setPicking(false)} />}
      {panel && (
        <OwnPanel key={panel.was?.id ?? 'new'} was={panel.was} taken={d.own.filter((o) => o.id !== panel.was?.id).map((o) => o.name)}
          onDone={put} onRemove={() => remove(panel.was!)} onClose={() => setPanel(null)} />
      )}
      {play && <Player {...play} kept={kept} onClose={() => setPlay(null)} />}
    </main>
  )
}

/** The small picture of a film, with the sign that it plays, or of a photo. */
function Still({ film }: { film: FilmInfo }) {
  return <><img src={film.pic} alt="" loading="lazy" style={{ objectPosition: film.at }} />{!film.photo && <i className="a-play" />}</>
}

/** Every drink of the menu, to put on the splash or take off it. The last one stays: an empty splash is no splash. */
function Picker({ menu, chosen, onToggle, onClose }: { menu: Menu; chosen: string[]; onToggle: (id: string) => void; onClose: () => void }) {
  const box = useRef<HTMLElement>(null)
  useModalKeys(box, onClose)
  return (
    <>
      <div className="a-scrim" onClick={onClose} />
      <aside ref={box} className="a-panel" role="dialog" aria-modal="true" aria-labelledby="a-pick-title">
        <div className="a-p-head">
          <div>
            <p className="a-p-kicker" aria-live="polite">Выбрано: {nDrinks(chosen.length)}</p>
            <h2 id="a-pick-title">Напитки на заставке</h2>
          </div>
          <button type="button" className="a-close" onClick={onClose} aria-label="Закрыть" autoFocus>×</button>
        </div>
        <div className="a-p-body">
          {menu.cats.map((c) => (
            <section key={c.id} className="a-p-sec">
              <h3>{c.name.ru}</h3>
              <div className="a-picks">
                {menu.products.filter((p) => p.cat === c.id).map((p) => {
                  const on = chosen.includes(p.id)
                  return (
                    <button key={p.id} type="button" className="a-pick" aria-pressed={on} disabled={on && chosen.length < 2} onClick={() => onToggle(p.id)}>
                      <Face p={p} /><span>{p.name.ru}{p.off && <small>сегодня нет</small>}</span><i aria-hidden="true" />
                    </button>
                  )
                })}
              </div>
            </section>
          ))}
        </div>
        <div className="a-p-foot">
          <span className="a-grow" />
          <button type="button" className="a-btn a-btn-primary" onClick={onClose}>Готово</button>
        </div>
      </aside>
    </>
  )
}

/** The showing itself, turn by turn, at the kiosk's own pace. One film alone goes round. kept: the addresses of the films there are. */
function Player({ turns, at: from, kept, onClose }: { turns: Turn<FilmInfo>[]; at: number; kept: string; onClose: () => void }) {
  const [at, setAt] = useState(from)
  const box = useRef<HTMLDivElement>(null)
  useModalKeys(box, onClose)
  const n = turns.length, turn = turns[at], film = 'film' in turn ? turn.film : null
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'ArrowLeft') setAt((i) => (i + n - 1) % n); if (e.key === 'ArrowRight') setAt((i) => (i + 1) % n) }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [n])
  useEffect(() => {
    if (film) return
    const t = setTimeout(() => setAt((i) => (i + 1) % n), DRINK_MS)
    return () => clearTimeout(t)
  }, [at, film, n])
  return (
    <div ref={box} className="a-player" role="dialog" aria-modal="true" aria-label="Показ заставки">
      <div className="a-player-head">
        <p><b>{film ? film.name : 'drink' in turn && turn.drink.name.ru}</b><span>{film ? (film.photo ? 'фото' : 'ролик') : 'напиток'}{n > 1 && ` · ${at + 1} из ${n}`}</span></p>
        <button type="button" className="a-close" onClick={onClose} aria-label="Закрыть" autoFocus>×</button>
      </div>
      <div className={`a-player-screen${film?.own ? ' is-own' : ''}`}>
        {film
          ? <Reel key={at} film={film} kept={kept} loop={n === 1} onEnd={() => setAt((i) => (i + 1) % n)} />
          : 'drink' in turn && <Podium key={at} p={turn.drink} />}
      </div>
      {n > 1 && (
        <div className="a-player-nav">
          <button type="button" onClick={() => setAt((i) => (i + n - 1) % n)} aria-label="Назад">‹</button>
          <button type="button" onClick={() => setAt((i) => (i + 1) % n)} aria-label="Дальше">›</button>
        </div>
      )}
    </div>
  )
}

/** A film comes whole, as on the kiosk (next/reel.ts): Safari does not play it from the live site's address. */
function Reel({ film, kept, loop, onEnd }: { film: FilmInfo; kept: string; loop: boolean; onEnd: () => void }) {
  const [src, setSrc] = useState<string | null>() // null: it did not come
  const end = useRef(onEnd)
  useEffect(() => { end.current = onEnd })
  const { src: from, photo, own } = film, secs = secsOf(film)
  useEffect(() => { void tidy(kept.split(' ')) }, [kept])
  useEffect(() => {
    let off = false, url = ''
    void reel(from, photo ? 'image' : 'video').then((data) => { if (!off) setSrc(data && (url = URL.createObjectURL(data))) })
    return () => { off = true; URL.revokeObjectURL(url) }
  }, [from, photo])
  // a photo stands for its seconds, and of a long film only the beginning goes
  useEffect(() => {
    if (!src || !own || loop) return
    const t = setTimeout(() => end.current(), secs * 1000)
    return () => clearTimeout(t)
  }, [src, own, loop, secs])
  return (
    <>
      {own ? <Shot film={film} src={src ?? undefined} loop={loop} onEnd={onEnd} />
        : <video src={src ?? undefined} poster={film.pic} autoPlay muted playsInline loop={loop} disablePictureInPicture onEnded={onEnd} />}
      {!src && <p role="status">{src === null ? 'Не загрузилось. Проверьте интернет' : 'Загружаем…'}</p>}
    </>
  )
}
