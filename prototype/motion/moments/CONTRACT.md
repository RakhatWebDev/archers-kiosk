# The moment contract

How the nine moments of `../PLAN.json` plug into the shell, so three builders can work at once without touching each other's files.

Run it: from `C:/Users/rzhus/archers-wow` run `python -m http.server 5261` and open `http://localhost:5261/motion/` (`?check` adds a console self-check of the core maths: `core check: ok`). `window.app` is the app API in the console.

## Who owns what

| Builder | Moment files (JS + CSS) | Also may change |
|---|---|---|
| **A** | `m1` Витрина, `m2` Меню: вход и вкладки, `m3` Карточка → напиток | `fx/steam.js`, `fx/cold.js`: additive API only (m1's finger repulsor / push); the sheet's behaviour stays |
| **B** | `m4` Размер, `m5` Добавки, `m6` В корзину | — |
| **C** | `m7` Корзина и имя, `m8` Выстрел, `m9` Принято | — |
| shell (nobody) | `index.html`, `styles.css`, `app.js`, `data.js`, `core/*`, `fx/loop.js`, `fx/anchors.js`, `moments/setup.js`, this file | report a bug in them instead of editing |
| round 4 modules (shell) | `fx/aim.js` + `aim.css` (the bow «Прицел», from `bow/v2`), `fx/tray.js` («Далее» → the details panel), `fx/dust.js` (coffee-dust delete), `fx/printer.js` (the card prints), `core/keyboard.js` + `.css` (the name keyboard), `core/textmorph.js` (labels morph), `core/orders.js` + `.css` («Последние заказы») | copied from `archers-wow/lab/*` and `bow/v2`; each file's header is its API. Moments call them, never edit them |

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
| `quickAdd` | m6 | a card of a drink without options (`data.isQuick`: teas, lemonades) was tapped: no sheet, the line is already in `S.cart`; the shell shows the undo toast (4 s) | `photo` (.card-img), `product` | shows/updates the cart bar (`{ roll }`, `{ holdPills }`) |
| `cartOpen` | m7 | the cart bar | `bar` | renders the cart and shows it |
| `qtyChange` | m7 | + / − on a line (not the last −) | `row, key, from, to` | re-renders that line (a new `li`), total |
| `lineRemove` | m7 | the last − (or `app.removeLine(key)`) | `row, key` | removes the row, total; empty cart → menu (m7 crumbles the row first: `fx/dust.js`) |
| `letterTyped` | m7 | the name keyboard added a letter | `field` (.typed), `span` (new `span.ch`), `ch` | — |
| `shotLanded` | m8 | the bow's close-up is done (impact + 560 ms; reduced 700 ms) | `world` (div.aim-world, z 4, as the bow left it), `center {x,y}`, `size`, `calm` | renders and shows section.show, hides `world` (read it before) |
| `showEnter` | m8 | section.show rendered and shown | `el, receipt, name` (.receipt-name or null) | — |
| `accepted` | m9 | «Бариста: принято», unlocked, records once (and marks the order «принят») | `button, x, y` | resets everything, shows the splash |

**The details tray** (`fx/tray.js`): section.details is a panel resting 56 px below the top over the cart (`.is-held` under it, scaled .96 under a scrim). cart → details: «Далее» grows into it on «посадка» and its label morphs into «Показать бариста · N ₸»; «Назад» collapses it back into «Далее» (`go('cart', { render: false })`: the cart is not re-rendered); any other way in (setups, tours) arrives open; leaving for the Show keeps it under m8's reveal; any other exit drops it at once. The 350 ms quiet window and the idle dialog are unchanged.

**The bow «Прицел»** (`fx/aim.js`, one instance, `app.bow`, bound to each details render): a press on `#confirm` brings the bow, arrow and target in (`reveal`: the keyboard fills the bow's area, so at rest nothing is drawn) and draws the string by itself; dragging from the button pulls it back like a slingshot (dotted arc, aim-assist: it always hits); a plain tap, Enter or VoiceOver shoots by itself. The release sends the order: from then the details panel is `inert`. `shotLanded` hands over; the shell resets the bow when the Show is left or on `reset()`. Once its paper is out, m8 calls `app.dropTray()`: the tray stack (cart, scrim, skin, the details panel) is dropped from under the Show. While the string is drawn the dimmed form takes no touches (a second finger cannot change the name or «Здесь / С собой»).

**«Бариста: принято»** is `aria-disabled` for `app.T.arm` (15 s; 1.5 s while the tour or a picked moment plays) after the card appears, with a slow CSS fill; a tap while locked records nothing and only pulses `p.barista-only` above it.

**«Последние заказы»** (`core/orders.js`, decision 4b): the shell records every order whose card reaches the Show (not the tour's), and marks it on every status change: «Бариста: принято» → принят; «Изменить заказ» → изменён (the changed order is a new entry); «Новый заказ», the idle reset, the Show's timeout → не принят. Staff open it by holding the brand logo 1.5 s (menu header, splash); it lies over the current screen (z 55, under the idle dialog, which still resets to the splash); «Закрыть» uncovers it. The real kiosk: see the REAL KIOSK note in `core/orders.js` (its own key next to `sync.ts`; the outbox only holds unsent orders).

**Held screens.** `go()` shows the new screen on top (`.screen.is-on`, z-index 2) and hides the old one at once, unless it has `.is-held` (visible, z-index 1). Add `.is-held` to the old section **before** `commit()`, remove it when your transition ends. `reset()` (m9's commit) clears every `.is-held`: m9 adds `.is-held` + `style.zIndex = '3'` to section.show **after** commit to close it over the splash.

## DOM

All inside `#kiosk` (820 × 1180, the only `transform: scale(k)`; fixed/absolute children are relative to it).

```
#kiosk.kiosk[data-screen]
  section.screen.splash[data-theme=c]   .splash-photos > img.hero(.on)  .splash-shade
                                        .splash-body > h1.splash-logo > img  .splash-space  nav.langs > div > span + button[data-act=lang][data-lang]
  section.screen.menu                   header.menu-head > .brand, .menu-head-r > button[data-act=restart] + .seg > button[data-act=set-lang][data-lang]
                                        nav.tabs > button.tab[data-act=tab][data-cat][aria-pressed]
                                        main.grid-wrap > ul.grid > li.card[data-pid]
                                            > button.card-photo[data-act=card] > .card-img > img ; span.badge ; span.count-pill
                                            > button.card-name[data-act=card] > h3.t-card + p
                                            > .card-sizes > button.chip[data-act=card][data-size]
                                        button.cart-bar[data-act=cart-bar] > .cb-l > (.cb-count + .cb-word) + .cb-total
                                        button.toast[data-act=undo] (4 s after a quick add)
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
  section.screen.details (.aim-surface) the tray panel (top 56 px, z 2): .details-form > button[data-act=to-cart] h1 .choices > button.choice[data-act=here][data-here]
                                            h2 .name-row > .name-field > .nk-field.typed > (.nk-text.typed-text > span.ch…) .caret .ph .nk-clear ; button[data-act=invent]
                                            .name-keys > .nk > .nk-row > button.nk-key[data-kb=char][data-k] … [data-kb=layout] [data-kb=bksp]  (no data-act: the keyboard answers on touch-down itself)
                                        footer.details-foot > p.need-where? button#confirm.confirm > span.cf-l
  div.tray-scrim, div.tray-skin         the tray's layers, just before section.details (z 2)
  section.screen.show                   .m8-emblem (a still copy of the bow's world) .show-top > button[data-act=to-cart] («Изменить заказ») + button[data-act=restart] («Новый заказ»)
                                        .show-main > h1.show-thanks p.show-sub p.show-pay .prn > (.prn-slot, .prn-feed > .receipt) — the receipt: p.receipt-name? span.pill(.pill-togo) ul.receipt-lines .receipt-total p.barista-only button.accept[data-act=accept][aria-disabled]
                                            .countdown > span
  div.aim-world, div.aim-ghost          the bow (z 4 / 5), pointer-events none
  div.ord                               «Последние заказы» while open (z 55)
  div.fx-layer#fx                       app.fx: above every screen, pointer-events none. Fly things here.
  div.finger                            the tour's finger (z 200)
```

Taps: one delegated system on `#kiosk`. Acts `tab, size, upsell, opt, here, group` fire on **pointerdown**; the rest on a lift inside the control (12 px forgiveness); a touch-scroll's `pointercancel` cancels. Press look is the kiosk's (`:active` in 60 ms, out 220 ms `--ease-out`, `--press-scale .97`, wide bars `.985`); the tour's finger adds `.is-pressed` for the same look. Your own gestures use `core/gesture.js` on your element.

**Idle** (the kiosk's): 60 s without a touch on menu / sheet / cart / details, or 120 s on the Show, opens «Вы ещё здесь?» (`div.dlg`) with a 15 s count; then `reset()`. Paused while the tour or a picked moment plays. `app.T` holds the times (a console test may shorten them).

## State and the app API

`app.state` (read it, change it only through `app.*`): `screen, cat, cart [{key,pid,size,mods,qty}], open {pid,size,mods,qty,panel} | null, card (li), here, name, armed`.

`app`: `root` (#kiosk), `fx` (fx layer), `sec` (the five sections by name), `data` (data.js: PRODUCTS, CATS, MODS, GROUPS, productById, modById, unitPrice, tenge, photo(p, big) …), `nums` (live odometers: `price`, `count`, `total`, `cartTotal`), `hooks`, `$`, `$$`, `reduced()`, `sheetFx()` (the sheet's steam/cold handle: `tap(clientX, clientY)`).
`bow` (fx/aim.js: `state`, `world`, `fire()`), `orders` (core/orders.js), `openStaff()`, `staff()`, `T` (times: `idle, count, show, toast, arm`).
Instant, no hooks (tours and your own gestures): `reset()`, `go(screen, { render })`, `menu(cat)`, `setCat(cat)`, `openDrink(pid, size)`, `closeDrink()`, `setSize(i, {roll})`, `toggleMod(id, {roll})`, `openPanel(group|null)`, `addLine(pid, size, mods, qty)`, `setQty(key, qty, {roll})`, `removeLine(key, {silent, roll})` (without `silent` it goes through `lineRemove`), `setHere(bool)`, `setName(str)`.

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

transform / opacity / clip-path only (round 4: the tray's skin and the dust's 220 ms sweep are the clip-paths; the Show's reveal is a scaled circle); ≤10 moving layers; at most one extra canvas loop besides steam/drops; no animated blur over ~4 px, no backdrop-filter animation; every loop stops when `document.hidden` or off its screen (`fx/loop.js` `loop(el, tick, fps)` does both); DPR cap 2; no WebGL.

## The tour

`core/tour.js` runs each file's `tour` in order 1…9 with its caption from `PLAN.json`. `setup(t, { fresh })` brings the app to the moment's screen at once (helpers in `moments/setup.js`: `toSplash, toMenu, toSheet, toMenuWithCart, toCart, toDetails, toShow, withCart`; `fresh` = jumped to by the picker, so force it). `play(t)` scripts the touches: `t.finger.tap(target, { hold, ms })`, `press(target)` / `release()`, `drag(target, { dx, dy, ms })`, `moveTo(target, ms)`; `target` is a selector inside the kiosk, an element, or `{ x, y }` in stage px. `t.wait(ms)`, `t.until(fn, max)` throw when the owner presses «Дальше»/«Стоп»: never catch that. A moment shows ~6.5 s (`dwell` to change), at least 1.2 s after its play ends. A real touch on the kiosk stops the tour.
