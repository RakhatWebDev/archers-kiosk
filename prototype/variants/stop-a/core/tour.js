// The tour: «▶ Показать» plays the whole flow by itself with a visible finger, one moment at a time, each with its
// caption: PLAN.json's name_ru + the step's one-line `cap` (what to watch; the full what_guest_sees_ru is the hover title). The picker 1…9 starts at one moment and stops after it.
// Steps come from the moment files: export const tour = { screen, cap, setup(t, { fresh }), play(t), dwell? }.
//   t.finger.tap(target, { hold, ms })  ms: the glide there (default 420)    target: an element, a selector (inside the kiosk) or { x, y } in stage px
//   t.finger.press(target) / t.finger.release()
//   t.finger.drag(target, { dx, dy, ms })
//   t.finger.moveTo(target, ms) · t.finger.hide()
//   t.wait(ms) · t.until(() => cond, maxMs)          both throw when the tour moves on: never catch that
//   t.app                                            the app API (app.js)
// Events are real PointerEvents dispatched at the element under the finger (document.elementFromPoint), so they go
// wherever a real touch would; the finger adds .is-pressed to the control it holds (the CSS press look).
import { wait as sleep, STAGE, stageRect } from './motion.js';

const STOP = Symbol('tour-stop');
const DWELL = 6500; // ms per moment, counted from the start of its play (~5–8 s)
const AFTER = 1200; // at least this much stillness after a play, so its end can be seen

export function createTour({ app, moments }) {
  const $ = (s) => document.querySelector(s);
  const ui = {
    play: $('#tour-play'), picks: $('#picks'), cap: $('#cap'), n: $('#cap-n'), title: $('#cap-t'), text: $('#cap-p'),
    next: $('#cap-next'), stop: $('#cap-stop'), time: $('#cap-time'),
  };
  let plan = null;
  const planReady = fetch('PLAN.json').then((r) => r.json()).then((j) => (plan = j.moments)).catch((e) => console.error('PLAN.json', e));

  let run = null; // { stopped }  the whole tour
  let step = null; // { stopped, next }  the current moment

  // ---- the finger ----
  const dot = document.createElement('div');
  dot.className = 'finger';
  app.root.append(dot);
  const pos = { x: STAGE.w / 2, y: STAGE.h * 0.7 };
  let held = null; // { el, ctl }

  function point(target) {
    if (target && typeof target === 'object' && !(target instanceof Element)) return { x: target.x, y: target.y };
    const el = typeof target === 'string' ? app.root.querySelector(target) : target;
    if (!el) throw new Error(`tour: nothing at ${target}`);
    const r = stageRect(el);
    return { x: r.cx, y: r.cy };
  }
  function client(p) {
    const r = app.root.getBoundingClientRect();
    const k = r.width / STAGE.w;
    return { x: r.left + p.x * k, y: r.top + p.y * k };
  }
  function place() { dot.style.transform = `translate(${pos.x}px, ${pos.y}px)`; }
  function send(type, at = pos) {
    const c = client(at);
    const target = held?.el && type !== 'pointerdown' ? held.el : document.elementFromPoint(c.x, c.y) ?? app.root;
    const init = { bubbles: true, cancelable: true, composed: true, clientX: c.x, clientY: c.y, pointerId: 77, pointerType: 'touch', isPrimary: true, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1 };
    target.dispatchEvent(new PointerEvent(type, init));
    return target;
  }

  function release() {
    if (!held) return;
    const { el, ctl } = held;
    send('pointerup');
    held = null;
    ctl?.classList.remove('is-pressed');
    dot.classList.remove('is-down');
    const c = client(pos);
    const over = document.elementFromPoint(c.x, c.y);
    if (over && (over === el || el.contains?.(over) || over.contains?.(el))) over.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: c.x, clientY: c.y, detail: 1 }));
  }
  const hide = () => dot.classList.remove('is-on', 'is-down');

  /** The script API for one step. `ck` throws STOP once that step (or its run) is over, so a script left over from a
   *  skipped step dies on its next wait or move instead of tapping the next moment's screen. */
  function makeT(ck) {
    const wait = async (ms) => {
      const end = performance.now() + ms;
      while (performance.now() < end) {
        ck();
        await sleep(Math.min(50, end - performance.now()));
      }
      ck();
    };
    const until = async (fn, max = 5000) => {
      const end = performance.now() + max;
      while (!fn() && performance.now() < end) await wait(50);
    };
    const finger = {
      async moveTo(target, ms = 420) {
        ck();
        const to = point(target);
        dot.classList.add('is-on');
        const from = { ...pos };
        const t0 = performance.now();
        for (;;) {
          const u = Math.min(1, (performance.now() - t0) / ms);
          const e = 1 - (1 - u) ** 3;
          pos.x = from.x + (to.x - from.x) * e;
          pos.y = from.y + (to.y - from.y) * e;
          place();
          if (held) send('pointermove');
          if (u >= 1) break;
          await new Promise((r) => requestAnimationFrame(r)); // one position (and pointermove) per frame
          ck();
        }
      },
      async press(target, { ms } = {}) {
        if (target) await finger.moveTo(target, ms);
        ck();
        dot.classList.add('is-down');
        const el = send('pointerdown');
        const ctl = el.closest?.('button, [data-act]');
        ctl?.classList.add('is-pressed');
        held = { el, ctl };
      },
      release() { ck(); release(); },
      async tap(target, { hold = 110, ms } = {}) {
        await finger.press(target, { ms });
        await wait(hold);
        finger.release();
      },
      async drag(target, { dx = 0, dy = 0, ms = 700 } = {}) {
        await finger.press(target);
        await wait(120);
        const p0 = { ...pos };
        await finger.moveTo({ x: p0.x + dx, y: p0.y + dy }, ms);
        await wait(60);
        finger.release();
      },
      hide,
    };
    return { finger, wait, until, app };
  }

  function cancelTouch() {
    if (held) { try { send('pointercancel'); } catch { /* gone */ } held.ctl?.classList.remove('is-pressed'); held = null; }
    hide();
  }

  // ---- the caption ----
  // The caption row always keeps its height (the stage never rescales); idle, it shows a hint.
  const HINT = ui.text.textContent;
  function caption(i, dwell, tr) {
    const m = plan?.[i];
    ui.cap.classList.remove('is-idle');
    ui.n.textContent = String(i + 1);
    ui.title.textContent = m ? m.name_ru : `Момент ${i + 1}`;
    ui.text.textContent = tr.cap ?? m?.what_guest_sees_ru ?? ''; // one line: what to watch
    ui.cap.title = m ? m.what_guest_sees_ru : '';
    ui.time.classList.remove('is-on');
    void ui.time.offsetWidth;
    ui.time.style.setProperty('--dwell', `${dwell}ms`);
    ui.time.classList.add('is-on');
    [...ui.picks.children].forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
  }

  let gen = 0;
  async function start(from = 0, single = false) {
    const my = ++gen;
    stop();
    await planReady;
    if (my !== gen) return; // a later start() took over while the plan loaded
    const me = (run = { stopped: false });
    ui.play.setAttribute('aria-pressed', 'true');
    ui.play.textContent = '■ Стоп';
    for (let i = from; i < moments.length; i++) {
      if (me.stopped) return;
      const tr = moments[i].tour ?? {};
      const dwell = tr.dwell ?? DWELL;
      const s = (step = { stopped: false });
      const skip = new Promise((r) => (s.next = r));
      const t = makeT(() => { if (me.stopped || s.stopped) throw STOP; });
      caption(i, dwell, tr);
      const body = (async () => {
        await tr.setup?.(t, { fresh: i === from });
        const t0 = performance.now();
        await tr.play?.(t);
        hide();
        await t.wait(Math.max(AFTER, dwell - (performance.now() - t0)));
      })().catch((e) => { if (e !== STOP) console.error(`tour m${i + 1}:`, e); });
      await Promise.race([body, skip]);
      s.stopped = true;
      cancelTouch();
      if (me.stopped) return;
      if (single && !s.advanced) return idle(i);
    }
    stop();
  }
  /** A single moment finished: the caption stays; «Дальше» goes on to the next moment. */
  function idle(i) {
    ui.play.setAttribute('aria-pressed', 'false');
    ui.play.textContent = '▶ Показать';
    ui.time.classList.remove('is-on');
    run.stopped = true;
    run = null;
    ui.next.onclick = () => (i + 1 < moments.length ? start(i + 1, true) : stop());
  }
  function stop() {
    if (run) run.stopped = true;
    if (step) step.stopped = true;
    step?.next?.();
    run = null;
    cancelTouch();
    ui.cap.classList.add('is-idle');
    ui.cap.title = '';
    ui.title.textContent = '';
    ui.text.textContent = HINT;
    ui.time.classList.remove('is-on');
    ui.play.setAttribute('aria-pressed', 'false');
    ui.play.textContent = '▶ Показать';
    [...ui.picks.children].forEach((b) => b.setAttribute('aria-pressed', 'false'));
    ui.next.onclick = null;
  }
  /** A real touch on the kiosk: the owner takes over (a running tour stops; a finished single moment's caption goes). */
  function touched() { if (run || ui.next.onclick) stop(); }
  function next() {
    if (ui.next.onclick) return; // a finished single moment: its own handler
    if (step) { step.advanced = true; step.stopped = true; step.next(); }
  }

  // ---- the toolbar ----
  ui.picks.replaceChildren(...moments.map((_, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = String(i + 1);
    b.setAttribute('aria-pressed', 'false');
    planReady.then(() => { b.title = plan?.[i]?.name_ru ?? ''; });
    b.addEventListener('click', () => start(i, true));
    return b;
  }));
  ui.play.addEventListener('click', () => (run ? stop() : start(0)));
  ui.next.addEventListener('click', next);
  ui.stop.addEventListener('click', stop);
  addEventListener('keydown', (e) => { if (e.key === 'Escape') stop(); });

  return { start, stop, touched, running: () => !!run && !run.stopped };
}
