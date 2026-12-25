// «Заставка»: what the new kiosk shows while it waits for a guest. The owner picks the drinks and the films, puts both in order and
// says how often a film comes. The strip on top is the showing as it will go; a tap on it plays it from there. Nothing leaves the
// page before «Сохранить».
import { useEffect, useRef, useState } from 'react'
import type { Menu, Product } from '../data'
import { FILMS, inSeason, type FilmInfo } from '../next/films'
import { parade } from '../next/palette'
import { Face, Podium } from '../next/Podium'
import { reel, tidy } from '../next/reel'
import { stars } from '../next/sets'
import { DRINK_MS, EVERY, EVERY_MAX, drinksOf, filmList, filmsOf, moved, showing, type Splash as Setting, type Turn } from '../splash'
import { Sortable } from './Sortable'
import { Switch, nDrinks, useModalKeys, type RunFn } from './ui'

const byItself = (on: Product[]) => stars(parade(on))
const same = (a: Setting, b: Setting) => JSON.stringify(a) === JSON.stringify(b)

/** What the page starts from: the owner's setting with every film of this build in it, or the build's own showing. */
function startOf(s: Setting | null, products: Product[]): Setting {
  const own = byItself(products.map((p) => ({ ...p, off: false }))).map((p) => p.id) // also those that are not on sale today
  if (!s) return { drinks: own, films: FILMS.map((f) => f.id), off: [], every: EVERY }
  const films = filmList(FILMS, s), drinks = s.drinks.filter((id) => products.some((p) => p.id === id))
  return { drinks: drinks.length ? drinks : own, films: films.map((f) => f.film.id), off: films.flatMap((f) => (f.on ? [] : [f.film.id])), every: s.every }
}

export default function Splash({ menu, saved, can, draft, onDraft, busy, run }: {
  menu: Menu
  saved: Setting | null
  can: boolean // the database has the setting
  draft: Setting | null // kept by the page, so a look at another tab does not lose it
  onDraft: (s: Setting | null) => void
  busy: boolean
  run: RunFn
}) {
  const [play, setPlay] = useState<{ turns: Turn<FilmInfo>[]; at: number } | null>(null)
  const [picking, setPicking] = useState(false)
  const own = startOf(null, menu.products), start = startOf(saved, menu.products), d = draft ?? start, dirty = !same(d, start)
  const set = (next: Partial<Setting>) => onDraft({ ...d, ...next })

  const chosen = d.drinks.flatMap((id) => menu.products.filter((p) => p.id === id))
  const films = d.films.flatMap((id) => FILMS.filter((f) => f.id === id)), on = films.filter((f) => !d.off.includes(f.id))
  const fresh = new Set(filmList(FILMS, saved).flatMap((f) => (f.fresh ? [f.film.id] : [])))
  const season = inSeason(films)
  const turns = showing(drinksOf(menu.products, d, byItself), inSeason(filmsOf(FILMS, d)), d.every)
  const minutes = Math.max(1, Math.round(turns.reduce((s, t) => s + ('film' in t ? t.film.secs : DRINK_MS / 1000), 0) / 60))
  const toggle = (id: string) => set({ drinks: d.drinks.includes(id) ? d.drinks.filter((x) => x !== id) : [...d.drinks, id] })

  async function save() {
    const value = same(d, own) ? null : d
    if (await run([{ fn: 'set_splash', args: { p_splash: value } }], 'Заставка сохранена', [{ fn: 'set_splash', args: { p_splash: saved } }])) onDraft(null)
  }

  return (
    <main className="a-splash">
      {!can && <p className="a-old-db" role="note">Порядок заставки можно будет сохранить после обновления базы.</p>}
      <section className="a-card a-reel" aria-labelledby="a-reel-title">
        <div className="a-card-head">
          <h2 id="a-reel-title">Так пойдёт показ</h2>
          <span className="a-count">полный круг около {minutes} мин</span>
          <button type="button" className="a-btn a-btn-outline a-btn-sm" onClick={() => setPlay({ turns, at: 0 })}><i className="a-play" aria-hidden="true" />Посмотреть</button>
        </div>
        <ol className="a-strip">
          {turns.map((t, i) => {
            const name = 'film' in t ? t.film.name : t.drink.name.ru
            return (
              <li key={i}>
                <button type="button" className={'film' in t ? 'is-film' : undefined} onClick={() => setPlay({ turns, at: i })}
                  aria-label={`${i + 1}. ${'film' in t ? 'Ролик' : 'Напиток'} ${name}: показать с этого места`}>
                  {'film' in t ? <><img src={t.film.pic} alt="" loading="lazy" /><i className="a-play" /></> : <Face p={t.drink} />}
                  <span>{name}</span>
                </button>
              </li>
            )
          })}
        </ol>
      </section>

      <div className="a-splash-lists">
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
                  <p className="a-sub">{p.off ? 'Сегодня нет: на заставке пропускается' : menu.cats.find((c) => c.id === p.cat)?.name.ru}</p>
                </div>
                <button type="button" className="a-x" disabled={chosen.length < 2} onClick={() => toggle(p.id)} aria-label={`Убрать с заставки: ${p.name.ru}`}
                  title={chosen.length < 2 ? 'Нужен хотя бы один напиток' : 'Убрать с заставки'}>×</button>
              </>
            )}
          </Sortable>
        </section>

        <section className="a-card" aria-labelledby="a-sf-title">
          <div className="a-card-head">
            <h2 id="a-sf-title">Ролики</h2>
            <span className="a-count">{on.length === films.length ? `все ${films.length}` : `${on.length} из ${films.length}`}</span>
          </div>
          <div className="a-often" role="group" aria-label="Как часто идёт ролик">
            <span>{on.length ? 'Ролик идёт после' : 'Ролики выключены, идут только напитки'}</span>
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
                  <button type="button" className={`a-pic${shown ? '' : ' is-off'}`} onClick={() => setPlay({ turns: [{ film: f }], at: 0 })} aria-label={`Посмотреть ролик «${f.name}»`}>
                    <img src={f.pic} alt="" loading="lazy" /><i className="a-play" />
                  </button>
                  <div className={`a-sort-what${shown ? '' : ' is-off'}`}>
                    <p className="a-name">{f.name}{fresh.has(f.id) && <em className="a-new-tag">Новый</em>}</p>
                    <p className="a-sub">{f.about} · {f.secs} с</p>
                    {f.winter && <p className="a-sub">{season.includes(f) ? 'Идёт с декабря по февраль' : 'Сейчас не идёт: только с декабря по февраль'}</p>}
                  </div>
                  <Switch on={shown} label={`Ролик «${f.name}» на заставке`} onToggle={() => set({ off: shown ? [...d.off, f.id] : d.off.filter((id) => id !== f.id) })} />
                </>
              )
            }}
          </Sortable>
        </section>
      </div>

      {!same(d, own) && <button type="button" className="a-btn a-btn-ghost a-btn-sm a-reset" disabled={busy} onClick={() => onDraft(own)}>Вернуть обычный показ: {nDrinks(own.drinks.length)} и все ролики</button>}

      {dirty && can && (
        <div className="a-dock" role="region" aria-label="Изменения заставки">
          <span>На киоске пока по-старому</span>
          <button type="button" className="a-btn a-btn-ghost" disabled={busy} onClick={() => onDraft(null)}>Отменить</button>
          <button type="button" className="a-btn a-btn-primary" disabled={busy} onClick={() => void save()}>{busy ? 'Сохраняем…' : 'Сохранить'}</button>
        </div>
      )}
      {picking && <Picker menu={menu} chosen={d.drinks} onToggle={toggle} onClose={() => setPicking(false)} />}
      {play && <Player {...play} onClose={() => setPlay(null)} />}
    </main>
  )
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

/** The showing itself, turn by turn, at the kiosk's own pace. One film alone goes round. */
function Player({ turns, at: from, onClose }: { turns: Turn<FilmInfo>[]; at: number; onClose: () => void }) {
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
        <p><b>{film ? film.name : 'drink' in turn && turn.drink.name.ru}</b><span>{film ? 'ролик' : 'напиток'}{n > 1 && ` · ${at + 1} из ${n}`}</span></p>
        <button type="button" className="a-close" onClick={onClose} aria-label="Закрыть" autoFocus>×</button>
      </div>
      <div className="a-player-screen">
        {film
          ? <Reel key={at} film={film} loop={n === 1} onEnd={() => setAt((i) => (i + 1) % n)} />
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
function Reel({ film, loop, onEnd }: { film: FilmInfo; loop: boolean; onEnd: () => void }) {
  const [src, setSrc] = useState<string | null>() // null: it did not come
  useEffect(() => {
    let off = false, url = ''
    void tidy(FILMS.map((f) => f.src))
    void reel(film.src).then((data) => { if (!off) setSrc(data && (url = URL.createObjectURL(data))) })
    return () => { off = true; URL.revokeObjectURL(url) }
  }, [film])
  return (
    <>
      <video src={src ?? undefined} poster={film.pic} autoPlay muted playsInline loop={loop} disablePictureInPicture onEnded={onEnd} />
      {!src && <p role="status">{src === null ? 'Ролик не загрузился. Проверьте интернет' : 'Загружаем ролик…'}</p>}
    </>
  )
}
