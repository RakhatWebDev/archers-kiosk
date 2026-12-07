# The moment contract

How the nine moments of `../PLAN.json` plug into the shell, so three builders can work at once without touching each other's files.

Run it: from `C:/Users/rzhus/archers-wow` run `python -m http.server 5261` and open `http://localhost:5261/motion/` (`?check` adds a console self-check of the core maths: `core check: ok`). `window.app` is the app API in the console.

## Who owns what

| Builder | Moment files (JS + CSS) | Also may change |
|---|---|---|
| **A** | `m1` Витрина, `m2` Меню: вход и вкладки, `m3` Карточка → напиток | `fx/steam.js`, `fx/cold.js`: additive API only (m1's finger repulsor / push); the sheet's behaviour stays |
| **B** | `m4` Размер, `m5` Добавки, `m6` В корзину | — |
| **C** | `m7` Корзина и имя, `m8` Выстрел, `m9` Принято | `fx/arrow.js` only if `shotLanded` is not enough (it is the kiosk's signature: keep its look and timing) |
| shell (nobody) | `index.html`, `styles.css`, `app.js`, `data.js`, `core/*`, `fx/loop.js`, `fx/anchors.js`, `moments/setup.js`, this file | report a bug in them instead of editing |

Each `moments/mX.js` starts with a header that lists its hooks and **exactly which DOM nodes it may touch**. Styles go in `moments/mX.css` (already linked, loaded after `styles.css`). Assets: everything from the kiosk's `public/photos` is in `assets/photos/` (`<id>.webp` 480×600, `<id>-big.webp` 1600×2000, `hero-1/3/4.webp`), fonts in `assets/fonts/`, the roundel is `assets/logo-round.svg`.

## A moment file

```js
export const hooks = { sizeChange(ctx, app) { … ctx.commit({ roll: true }) … } }  // the hooks it owns
export function init(app) {}                                                     // optional, once at startup
export const tour = { screen, setup(t, { fresh }), async play(t), dwell }        // its step in «▶ Показать»
```

## The hook rule

An action changes the **state at once**; the hook decides **when the DOM follows** by calling `ctx.commit()`. `commit` runs once (later calls are ignored). A hook that is missing, throws, or rejects commits at once: the plain default. Hooks get `(ctx, app)`. Animate the old DOM before `commit()`, the new DOM after it. Taps that arrive mid-animation fire the hook again: retarget from the presented value (`tween()` / `freeze()` in `core/motion.js`), never queue.

`commit({ roll: true })` makes the odometers roll; `commit()` swaps numbers instantly.

| Hook | Owner | When | ctx | `commit()` does |
|---|---|---|---|---|
| `splashEnter` | m1 | the splash was rendered and shown (load, «Сначала», after «Принято», any reset) | `el` = section.splash | — |
| `splashLeave` | m1 | the splash is about to go or be re-rendered (also splash → splash) | `el` | — |
| `languageChosen` | m2 | a language button, on lift inside | `x, y` (stage px), `lang`, `button` | renders the menu and shows it on top |
| `categoryChange` | m2 | a tab, on pointerdown (`S.cat` is already `to`) | `from, to, tabFrom, tabTo` | re-renders `ul.grid` (new `li.card` nodes) + tabs' `aria-pressed` |
| `cardPress` | m3 | pointerdown on a card's photo, name or size chip | `card, photo, product` | — |
| `cardRelease` | m3 | lift or slide-off | `card, photo, product, opened` | — |
| `cardOpen` | m3 | the tap opens the drink (`S.open` set) | `card, photo, product` | mounts `div.sheet`, starts steam/drops (fade in from 340 ms) |
| `sheetClose` | m3 | «Меню» on the sheet (`S.open` null, sheet has `.leaving`) | `card, photo, sheet` | removes the sheet |
| `sizeChange` | m4 | a size tile or the upsell row, on pointerdown | `from, to, tile, sheet, photo, cup` | tiles, upsell, price |
| `extraToggle` | m5 | an option in the open panel, on pointerdown | `opt, mod {id, group, name, price, color}, on, x, y, sheet, photo, cup` | every `.opt`'s `aria-pressed`, group tiles' text, price |
| `addToCart` | m6 | «Добавить» (line already in `S.cart`, `S.open` null, sheet `.leaving`) | `fromEl` (.sheet-cup), `photo, button, sheet, product` | removes the sheet, shows/updates the cart bar |
| `cartOpen` | m7 | the cart bar | `bar` | renders the cart and shows it |
| `qtyChange` | m7 | + / − on a line (not the last −) | `row, key, from, to` | re-renders that line (a new `li`), total |
| `lineRemove` | m7 | the last − (or `app.removeLine(key)`) | `row, key` | removes the row, total; empty cart → menu |
| `letterTyped` | m7 | a key added a letter to the name | `field` (.typed), `span` (new `span.ch`), `ch` | — |
| `shotLanded` | m8 | the arrow's thud, 330 ms after release | `overlay` (div.ar), `center {x,y}`, `size`, `takeOver()` | — (see below) |
| `showEnter` | m8 | section.show rendered and shown | `el, receipt, name` (.receipt-name or null) | — |
| `accepted` | m9 | «Принято», armed, records once | `button, x, y` | resets everything, shows the splash |

**The arrow** (`fx/arrow.js`, the kiosk's `arrow.ts` ported, unchanged): hold `#confirm` to draw, lift to loose; reduced motion or a keyboard click plays the calm cross-fade. Without m8 doing anything, the Show screen goes in under the wine overlay at 1000 ms and the overlay fades (today's kiosk). `takeOver()` stops that and returns `{ commit, dispose }`: `commit()` renders and shows section.show under the overlay, `dispose()` removes the overlay.

**Held screens.** `go()` shows the new screen on top (`.screen.is-on`, z-index 2) and hides the old one at once, unless it has `.is-held` (visible, z-index 1). Add `.is-held` to the old section **before** `commit()`, remove it when your transition ends. `reset()` (m9's commit) clears every `.is-held`: m9 adds `.is-held` + `style.zIndex = '3'` to section.show **after** commit to close it over the splash.

## DOM

All inside `#kiosk` (820 × 1180, the only `transform: scale(k)`; fixed/absolute children are relative to it).

```
#kiosk.kiosk[data-screen]
  section.screen.splash[data-theme=c]   .splash-photos > img.hero(.on)  .splash-shade
                                        .splash-body > h1.splash-logo > img  .splash-space  nav.langs > div > span + button[data-act=lang][data-lang]
  section.screen.menu                   header.menu-head > .brand, button[data-act=restart]
                                        nav.tabs > button.tab[data-act=tab][data-cat][aria-pressed]
                                        main.grid-wrap > ul.grid > li.card[data-pid]
                                            > button.card-photo[data-act=card] > .card-img > img ; span.badge ; span.count-pill
                                            > button.card-name[data-act=card] > h3.t-card + p
                                            > .card-sizes > button.chip[data-act=card][data-size]
                                        button.cart-bar[data-act=cart-bar] > .cb-l > (.cb-count + .cb-word) + .cb-total
                                        div.sheet[data-theme=c][data-pid] (when open; .leaving while it goes, .has-panel)
                                            > .sheet-hero > .sheet-photo > .sheet-cup > img + canvas.drink-fx(.is-steam)
                                                          .sheet-shade  button.btn-back[data-act=sheet-back]  .sheet-head > .badge h2 p
                                                          .panel-scrim[data-act=panel-close]  .panel > .panel-title .panel-opts > button.opt[data-act=opt][data-mod]  button[data-act=panel-close]
                                            > .sheet-ctl > .sizes > button.tile.size[data-act=size][data-size]
                                                           button.upsell[data-act=upsell][data-size](.is-ghost)
                                                           .groups > button.tile.group[data-act=group][data-group][aria-expanded] > .g-name .g-sel
                                                           .buy > .stepper (button[data-act=sq]) + button.add[data-act=add] > span + .add-price
  section.screen.cart                   header.cart-head > .row (button[data-act=to-menu], button[data-act=clear]) + h1
                                        main.cart-list > .cart-in > ul.cart-lines > li.cart-line[data-key] > img .cl-body (.t-card .cl-ml .cl-mods .cl-price) .stepper (button[data-act=line][data-d] .cl-qty)
                                        footer.cart-foot > .cart-foot-in > .cart-tot (.cart-total) button[data-act=next] p
  section.screen.details                .details-form > button[data-act=to-cart] h1 .choices > button.choice[data-act=here][data-here]
                                            .divider-star h2 .name-row > .typed > (.typed-text > span.ch…) .caret .ph ; button[data-act=invent]
                                            .kb-wrap > .kb > .kb-row > button.kb-key[data-act=key][data-k] … button[data-act=bksp]
                                        footer.details-foot > button#confirm.confirm(.is-held while drawn)
  section.screen.show                   .show-top > button[data-act=to-cart]
                                        .show-main > h1 .show-sub .receipt > p.receipt-name? span.pill(.pill-togo) ul.receipt-lines .receipt-total button.accept[data-act=accept]
                                            .countdown > span
  div.fx-layer#fx                       app.fx: above every screen, pointer-events none. Fly things here.
  div.ar                                the arrow overlay, while it plays (z 70)
  div.finger                            the tour's finger (z 200)
```

Taps: one delegated system on `#kiosk`. Acts `tab, size, upsell, opt, here, group` fire on **pointerdown**; the rest on a lift inside the control (12 px forgiveness); a touch-scroll's `pointercancel` cancels. Press look is the kiosk's (`:active` in 60 ms, out 220 ms `--ease-out`, `--press-scale .97`, wide bars `.985`); the tour's finger adds `.is-pressed` for the same look. Your own gestures use `core/gesture.js` on your element.

## State and the app API

`app.state` (read it, change it only through `app.*`): `screen, cat, cart [{key,pid,size,mods,qty}], open {pid,size,mods,qty,panel} | null, card (li), here, name, armed`.

`app`: `root` (#kiosk), `fx` (fx layer), `sec` (the five sections by name), `data` (data.js: PRODUCTS, CATS, MODS, GROUPS, productById, modById, unitPrice, tenge, photo(p, big) …), `nums` (live odometers: `price`, `count`, `total`, `cartTotal`), `hooks`, `$`, `$$`, `reduced()`, `sheetFx()` (the sheet's steam/cold handle: `tap(clientX, clientY)`).
Instant, no hooks (tours and your own gestures): `reset()`, `go(screen)`, `menu(cat)`, `setCat(cat)`, `openDrink(pid, size)`, `closeDrink()`, `setSize(i, {roll})`, `toggleMod(id, {roll})`, `openPanel(group|null)`, `addLine(pid, size, mods, qty)`, `setQty(key, qty, {roll})`, `removeLine(key, {silent, roll})` (without `silent` it goes through `lineRemove`), `setHere(bool)`, `setName(str)`.

## Core helpers

`core/motion.js`
- `ease.out` `cubic-bezier(.23,1,.32,1)`, `ease.inOut` `(.77,0,.175,1)`, `ease.drawer` `(.32,.72,0,1)`, `ease.linear` (loops only). CSS: `--ease-out`, `--ease-in-out`, `--ease-drawer`.
- `SPRING.touch` «касание» (k≈632 c≈50), `SPRING.settle` «посадка» (k≈247 c≈25), `SPRING.throw` «бросок» (k≈322 c≈27); `springOf(damping, response)`; `spring(s, target, k, c, h)` (arrow.ts's step).
- `runSpring({ from, to, v, spring, onUpdate, onRest })` → `{ to(target, v?), stop(), value, velocity }`: rAF, fixed step 1/240, retargets keeping its speed; reduced motion jumps to the target.
- `tween(el, { transform: '…', opacity: … }, { duration, easing, delay })`: from the presented value (commitStyles + cancel of el's own WAAPI animations), end values written to the inline style. Reduced: jumps, except an opacity-only tween. `freeze(el)` stops el's WAAPI animations where they are. `play(el, keyframes, opts)` a plain one-off.
- `reduced()` (the OS setting, overridden by «Меньше движения»; `html.rm` is set, and `reducedchange` fires on window).
- `toStage(clientX, clientY)`, `stageRect(el)` (window px → the 820×1180 stage), `stageScale()`, `STAGE`, `wait(ms)`, `clamp`, `lerp`.

`core/odometer.js` — `odometer(el, { value, suffix: '\u202F₸' })` → `{ set(v, { instant }), value }`. Digit strips roll 420 ms `--ease-out`, 30 ms stagger right-to-left, through the 9|0 seam; reduced: a 150 ms fade swap.

`core/gesture.js` — `drag(el, { axis, down, start, move, end, tap })` → `off()`: 10 px hysteresis, then 1:1 from where tracking began (`dx, dy`), `vx, vy` px/s from the last 100 ms, moves read on window (works with the tour's scripted events), `end({ cancelled })`. `project(v)` (Apple's projection, d = .998), `rubberband(o, dim, c = .55)`, `band(v, min, max, dim)`, `snap(points, pos, v)`. Set `touch-action` on your element in CSS (`pan-y` for a horizontal drag).

## Reduced motion

`html.rm` kills CSS transitions and animations inside the kiosk (the kiosk's own rule; the countdown and «Принято» fill keep their time). For the plan's reduced paths use WAAPI (`play`, opacity `tween`) — they are not affected — and branch on `reduced()`. The toolbar's «Меньше движения» flips it live: read `reduced()` when a moment starts, not at import.

## Performance rules (PLAN principle 7)

transform / opacity / clip-path only; ≤10 moving layers; at most one extra canvas loop besides steam/drops; no animated blur over ~4 px, no backdrop-filter animation; every loop stops when `document.hidden` or off its screen (`fx/loop.js` `loop(el, tick, fps)` does both); DPR cap 2; no WebGL.

## The tour

`core/tour.js` runs each file's `tour` in order 1…9 with its caption from `PLAN.json`. `setup(t, { fresh })` brings the app to the moment's screen at once (helpers in `moments/setup.js`: `toSplash, toMenu, toSheet, toMenuWithCart, toCart, toDetails, toShow, withCart`; `fresh` = jumped to by the picker, so force it). `play(t)` scripts the touches: `t.finger.tap(target, { hold, ms })`, `press(target)` / `release()`, `drag(target, { dx, dy, ms })`, `moveTo(target, ms)`; `target` is a selector inside the kiosk, an element, or `{ x, y }` in stage px. `t.wait(ms)`, `t.until(fn, max)` throw when the owner presses «Дальше»/«Стоп»: never catch that. A moment shows ~6.5 s (`dwell` to change), at least 1.2 s after its play ends. A real touch on the kiosk stops the tour.
