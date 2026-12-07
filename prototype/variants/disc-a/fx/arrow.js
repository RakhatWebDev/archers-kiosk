// «Подтвердить заказ»: the arrow into the target, ported from the signature prototype (moment B, its critic's version).
// Two clocks on purpose. The draw is a spring under the finger: hold and the string draws back with the press; slide off
// the button and it relaxes, nothing happens. A plain tap draws it fast and looses. After the release one fixed WAAPI
// timeline on transform/opacity plays; the bow is a small canvas redrawn only while the string moves.
//   after release (ms)  0 the arrow flies 330 along a quadratic arc with a slight fishtail · 297 its head buries ·
//   330 thud: the target is knocked 7 px and springs back, eye/ring/band pulse, two ripples leave the rim, the shaft
//   quivers · 390 the guest's name rises · 1000 the Show screen goes in under the overlay, which fades out in 280.
// A tap skips to the Show screen once the arrow has landed: the 2nd tap of a double tap never throws the moment away.
// Reduced motion: no flight, the screen cross-fades through the wine ground. It records nothing: «Принято» does.
import { reduced } from './loop.js';
export const FLIGHT = 330;
export const REVEAL = 1000; // release → the Show screen goes in
export const FADE = 280; // the overlay's cross-fade to it
const FAR = 0.8; // the arrow's size when it arrives: the target is further away than the bow
const OUT = 'cubic-bezier(.23,1,.32,1)';
const H = 1 / 240; // the springs' fixed step
export function geometry(W, H) {
    const S = Math.min(W, H * 0.75) / 660;
    const C = { x: W / 2, y: H * 0.29 };
    const G = { x: W * 0.27, y: H * 0.72 }; // far enough in that both limb tips stay on the screen
    const th = Math.atan2(C.y - G.y, C.x - G.x) - 0.23; // aim above the target: the arrow has to fall into it
    return { W, H, S, D: Math.min(W * 0.42, H * 0.3), C, G, a: { x: Math.cos(th), y: Math.sin(th) }, L: 250 * S };
}
/** The nocked arrow's tail for a draw d (0 rest, 1 full). */
export const nock = (g, d) => {
    const k = (46 + 118 * d) * g.S;
    return { x: g.G.x - g.a.x * k, y: g.G.y - g.a.y * k };
};
/** The flight: from the nocked arrow's tip, leaving along the aim, falling into the target's centre. */
export function arc(g, d) {
    const n = nock(g, d);
    const P0 = { x: n.x + g.a.x * g.L, y: n.y + g.a.y * g.L };
    const P2 = g.C;
    const reach = Math.hypot(P2.x - P0.x, P2.y - P0.y) * 0.52;
    const P1 = { x: P0.x + g.a.x * reach, y: P0.y + g.a.y * reach };
    return { P0, P1, P2, end: Math.atan2(P2.y - P1.y, P2.x - P1.x) };
}
/** The arrow's keyframes along the arc: full speed, then the last 5% of the path is the thud. */
export function flight(c, K = 26) {
    const f = [];
    for (let i = 0; i <= K; i++) {
        const t = i / K;
        const u = t < 0.88 ? (t / 0.88) * 0.95 : 0.95 + 0.05 * (1 - (1 - (t - 0.88) / 0.12) ** 2);
        const m = 1 - u;
        const x = m * m * c.P0.x + 2 * m * u * c.P1.x + u * u * c.P2.x;
        const y = m * m * c.P0.y + 2 * m * u * c.P1.y + u * u * c.P2.y;
        const dx = m * (c.P1.x - c.P0.x) + u * (c.P2.x - c.P1.x);
        const dy = m * (c.P1.y - c.P0.y) + u * (c.P2.y - c.P1.y);
        const ang = Math.atan2(dy, dx) + 0.045 * Math.sin(2 * Math.PI * 2.6 * t) * (1 - t); // it leaves the bow flexing
        f.push({ t, x, y, ang, s: 1 - (1 - FAR) * u });
    }
    return f;
}
/** One semi-implicit Euler step of a damped spring. */
export function spring(s, target, k, c, h) {
    s.v += (-k * (s.x - target) - c * s.v) * h;
    s.x += s.v * h;
}
/** The draw spring under a held finger. */
export const pull = (d, held, h) => spring(d, held ? 1 : 0, held ? 260 : 200, held ? 32 : 28, h);
/** ms from a plain tap's press until the string is drawn far enough to loose. */
export function tapDraw() {
    const d = { x: 0, v: 0 };
    let n = 0;
    while (d.x < 0.5)
        pull(d, true, H), n++;
    return n * H * 1000;
}
const ARROW = '<div class="ar-q"><svg class="ar-trail" viewBox="0 0 250 28"><defs><linearGradient id="ar-trail-g" gradientUnits="userSpaceOnUse" x1="-170" y1="0" x2="175" y2="0">' +
    '<stop offset="0" stop-color="#F6EEE2" stop-opacity="0"/><stop offset="1" stop-color="#F6EEE2" stop-opacity=".6"/></linearGradient></defs>' +
    '<path fill="url(#ar-trail-g)" d="M-170 14 L175 9.6 L175 18.4 Z"/></svg><svg viewBox="0 0 250 28">' +
    '<path class="ar-vane" d="M17 14 L3 5.5 L27 5.5 L54 14 L27 22.5 L3 22.5 Z"/><path class="ar-edge" d="M14 14 H232"/>' +
    '<path class="ar-shaft" d="M14 14 H232"/><path class="ar-head" d="M250 14 L223 6 L229.5 14 L223 22 Z"/></svg></div>';
/** `form` steps back while the string is drawn; `onDone` puts the Show screen in under the overlay. */
/** PROTOTYPE: `container` is the stage (the overlay lives inside the 820 x 1180 kiosk, not on body); `onLand(info)` runs at
 *  the thud (FLIGHT ms after release) with { root, center, size, takeOver }. takeOver() stops the arrow's own reveal at
 *  REVEAL ms and returns { commit, dispose }: commit() puts the Show screen in under the overlay, dispose() removes it. */
export function arrowShot(form, name, onDone, { container = document.body, onLand } = {}) {
    let landTimer = 0;
    let state = 'idle';
    let pressed = false;
    let wantLoose = false;
    let loosedAt = 0;
    let timer = 0;
    let raf = 0;
    let last = 0;
    let acc = 0;
    let root = null;
    let g;
    let el;
    let cv;
    let ctx;
    let R = 0;
    let dpr = 1;
    let ink = '';
    let gold = '';
    const p = { x: 0, v: 0 }; // presence: the bow and the target come in with the press
    const d = { x: 0, v: 0 }; // the draw
    const tl = [];
    const T = (node, k, o) => {
        const a = node.animate(k, { fill: 'both', easing: 'linear', ...o });
        tl.push(a);
        return a;
    };
    function build(full) {
        root = document.createElement('div');
        root.className = 'ar';
        root.setAttribute('aria-hidden', 'true');
        root.innerHTML = full
            ? '<div class="ar-bg"></div><canvas class="ar-bow"></canvas><p class="ar-name t-title"></p><div class="ar-hit">' +
                '<div class="ar-ripple"></div><div class="ar-ripple"></div><div class="ar-target"><img class="ar-band" alt="" src="assets/logo-round.svg">' +
                '<div class="ar-disc"></div><div class="ar-mid"></div><div class="ar-eye"></div><div class="ar-hole"></div></div>' +
                `<div class="ar-arrow">${ARROW}</div></div>`
            : '<div class="ar-bg"></div>';
        container.append(root);
        const q = (s) => root.querySelector(s);
        el = { bg: q('.ar-bg'), hit: q('.ar-hit'), arrow: q('.ar-arrow'), name: q('.ar-name') };
        if (!full)
            return;
        g = geometry(root.clientWidth, root.clientHeight);
        const { C, D, G, L, S } = g;
        const box = `left:${C.x - D / 2}px;top:${C.y - D / 2}px;width:${D}px;height:${D}px`;
        root.querySelectorAll('.ar-ripple, .ar-target').forEach((n) => (n.style.cssText = box));
        el.hit.style.transformOrigin = `${C.x}px ${C.y}px`;
        Object.assign(el.arrow.style, { width: `${L}px`, marginLeft: `${-L}px`, marginTop: `${-L * 0.056}px` });
        el.name.textContent = name;
        el.name.style.top = `${C.y + D / 2 + g.H * 0.05}px`;
        // the bow's canvas: a square round the grip, big enough for the limbs and a string that snaps past rest
        R = Math.ceil(190 * S + 12);
        dpr = Math.min(2, devicePixelRatio || 1);
        cv = q('canvas');
        cv.width = cv.height = Math.round(2 * R * dpr);
        cv.style.cssText = `left:${G.x - R}px;top:${G.y - R}px;width:${2 * R}px;height:${2 * R}px`;
        ctx = cv.getContext('2d');
        const cs = getComputedStyle(root);
        ink = cs.getPropertyValue('--color-on-dark').trim() || '#F6EEE2';
        gold = cs.getPropertyValue('--color-accent').trim() || '#A88452';
        root.style.opacity = '0';
    }
    function drawBow() {
        if (!ctx)
            return;
        const { a, S } = g;
        const pt = (along, side) => [R + (a.x * along - a.y * side) * S, R + (a.y * along + a.x * side) * S];
        const bend = Math.max(0, d.x);
        const back = -(46 + 24 * bend);
        const half = 150 * (1 - 0.1 * bend);
        const w = Math.max(0.6, S); // line weights follow the stage
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, 2 * R, 2 * R);
        ctx.lineCap = ctx.lineJoin = 'round';
        ctx.strokeStyle = ink;
        ctx.globalAlpha = 0.9;
        ctx.lineWidth = 1.6 * w;
        ctx.beginPath();
        ctx.moveTo(...pt(back, half));
        ctx.lineTo(...pt(-(46 + 118 * d.x), 0));
        ctx.lineTo(...pt(back, -half));
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.lineWidth = 5 * w;
        ctx.beginPath();
        ctx.moveTo(...pt(back, half));
        ctx.quadraticCurveTo(...pt(34, 96), ...pt(8, 20));
        ctx.lineTo(...pt(8, -20));
        ctx.quadraticCurveTo(...pt(34, -96), ...pt(back, -half));
        ctx.stroke();
        ctx.strokeStyle = gold;
        ctx.lineWidth = 11 * w;
        ctx.beginPath();
        ctx.moveTo(...pt(8, 22));
        ctx.lineTo(...pt(8, -22));
        ctx.stroke();
    }
    function step(h) {
        const held = state === 'drawing' && pressed;
        spring(p, state === 'loosed' || held ? 1 : 0, 600, 49, h);
        if (state === 'loosed')
            spring(d, 0, 7000, 27, h); // released: the string snaps past rest and rings
        else
            pull(d, held, h);
        if (state === 'drawing' && wantLoose && d.x >= 0.5)
            loose();
        if (state === 'drawing' && !pressed && p.x < 0.01 && Math.abs(d.x) < 0.01) {
            dispose();
            return false;
        }
        return state === 'drawing' || (state === 'loosed' && (Math.abs(d.x) > 0.002 || Math.abs(d.v) > 0.05));
    }
    function render() {
        if (!root || state === 'out')
            return;
        drawBow();
        if (state !== 'drawing')
            return;
        const tip = arc(g, d.x).P0;
        if (form)
            form.style.opacity = (1 - p.x).toFixed(3);
        root.style.opacity = p.x.toFixed(3);
        el.hit.style.transform = `scale(${(0.94 + 0.06 * p.x).toFixed(4)})`;
        el.arrow.style.transform = `translate(${tip.x.toFixed(1)}px,${tip.y.toFixed(1)}px) rotate(${Math.atan2(g.a.y, g.a.x).toFixed(4)}rad)`;
    }
    // runs only while the string moves; rAF sleeps on its own while the page is hidden
    function frame(now) {
        acc += Math.min(0.05, (now - last) / 1000);
        last = now;
        let alive = true;
        while (acc >= H && alive) {
            alive = step(H);
            acc -= H;
        }
        render();
        raf = alive && root ? requestAnimationFrame(frame) : 0;
    }
    function run() {
        if (raf)
            return;
        last = performance.now();
        acc = 0;
        raf = requestAnimationFrame(frame);
    }
    function loose() {
        if (!root)
            return;
        state = 'loosed';
        pressed = wantLoose = false;
        loosedAt = performance.now();
        if (form)
            form.style.opacity = '0';
        root.style.opacity = '1';
        root.style.pointerEvents = 'auto'; // from here every tap lands on the overlay: nothing under it can be pressed twice
        root.addEventListener('pointerdown', skip);
        el.hit.style.transform = '';
        const q = (s) => root.querySelector(s);
        const c = arc(g, d.x);
        const fr = flight(c).map((f) => ({
            offset: f.t,
            transform: `translate(${f.x.toFixed(1)}px,${f.y.toFixed(1)}px) rotate(${f.ang.toFixed(4)}rad) scale(${f.s.toFixed(3)})`,
        }));
        T(el.arrow, fr, { duration: FLIGHT });
        T(q('.ar-trail'), [{ opacity: 0, transform: 'scaleX(.3)' }, { opacity: 0.95, transform: 'scaleX(1)', offset: 0.14 }, { opacity: 0.9, transform: 'scaleX(1)', offset: 0.72 }, { opacity: 0, transform: 'scaleX(.25)' }], { duration: FLIGHT });
        T(q('.ar-head'), [{ opacity: 1 }, { opacity: 0 }], { delay: FLIGHT * 0.9, duration: FLIGHT * 0.1 });
        T(q('.ar-hole'), [{ opacity: 0 }, { opacity: 1 }], { delay: FLIGHT * 0.9, duration: FLIGHT * 0.1 });
        T(q('.ar-q'), [0, 2.8, -2, 1.3, -0.7, 0.3, 0].map((deg) => ({ transform: `rotate(${deg}deg)` })), { delay: FLIGHT, duration: 480 });
        T(el.bg, [{ opacity: 0 }, { opacity: 1 }], { duration: 140 }); // the button goes with the rest of the form
        T(cv, [{ opacity: 1 }, { opacity: 0 }], { delay: 120, duration: 240 });
        const ex = Math.cos(c.end);
        const ey = Math.sin(c.end);
        const at = (k) => `translate(${(ex * k).toFixed(1)}px,${(ey * k).toFixed(1)}px)`;
        T(el.hit, [{ transform: at(0) }, { transform: at(7), offset: 0.16 }, { transform: at(-2), offset: 0.5 }, { transform: at(0) }], { delay: FLIGHT, duration: 400, easing: 'ease-out' });
        for (const [s, k, delay, duration] of [['.ar-eye', 1.16, 0, 300], ['.ar-mid', 1.07, 50, 340], ['.ar-band', 1.022, 100, 380]])
            T(q(s), [{ transform: 'scale(1)' }, { transform: `scale(${k})`, offset: 0.3 }, { transform: 'scale(1)' }], { delay: FLIGHT + delay, duration, easing: 'ease-out' });
        root.querySelectorAll('.ar-ripple').forEach((n, k) => 
        // forwards only: invisible until its turn
        T(n, [{ opacity: 0.6, transform: 'scale(1)' }, { opacity: 0, transform: `scale(${1.42 + k * 0.14})` }], { delay: FLIGHT + 20 + k * 110, duration: 640, easing: OUT, fill: 'forwards' }));
        T(el.name, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { delay: FLIGHT + 60, duration: 420, easing: OUT });
        timer = window.setTimeout(reveal, REVEAL);
        landTimer = window.setTimeout(() => onLand?.({ root, center: { ...g.C }, size: g.D, takeOver }), FLIGHT);
    }
    function takeOver() {
        clearTimeout(timer);
        root?.removeEventListener('pointerdown', skip);
        state = 'out';
        let done = false;
        return { commit: () => { if (!done) { done = true; onDone(); } }, dispose };
    }
    function skip() {
        if (performance.now() - loosedAt < FLIGHT)
            return; // the arrow always lands: a double tap on the button must not skip the shot it started
        clearTimeout(timer);
        reveal();
    }
    function reveal() {
        if (state !== 'loosed' || !root)
            return;
        state = 'out';
        cancelAnimationFrame(raf);
        raf = 0;
        onDone(); // the Show screen is in under the overlay before it starts to fade
        // the target and the name leave on the wine first, so the hand-over is one clean wine-to-cream fade, not a double image
        if (el.hit)
            for (const n of [el.hit, el.name])
                T(n, [{ opacity: getComputedStyle(n).opacity }, { opacity: 0 }], { duration: 120, easing: 'ease-out' }); // from where it is: a skip can come before the name is up
        // the overlay keeps taking taps while it fades: none reaches the new screen early
        root.animate([{ opacity: 1 }, { opacity: 0 }], { delay: el.hit ? 90 : 0, duration: FADE, easing: 'ease', fill: 'forwards' }).finished.then(dispose, () => { });
    }
    function calm() {
        build(false);
        state = 'loosed';
        root.style.pointerEvents = 'auto';
        T(el.bg, [{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease' }).finished.then(reveal, () => { });
    }
    function dispose() {
        state = 'dead';
        cancelAnimationFrame(raf);
        raf = 0;
        clearTimeout(timer);
        clearTimeout(landTimer);
        tl.forEach((a) => a.cancel());
        tl.length = 0;
        root?.remove();
        root = null;
        if (form)
            form.style.opacity = '';
    }
    function hold() {
        if (state === 'idle') {
            build(true);
            state = 'drawing';
        }
        if (state !== 'drawing')
            return;
        pressed = true;
        wantLoose = false;
        run();
    }
    return {
        hold,
        let(inside) {
            if (state !== 'drawing')
                return;
            if (inside)
                wantLoose = true;
            else
                pressed = wantLoose = false;
            run();
        },
        fire() {
            if (state === 'idle' && reduced())
                return calm();
            hold();
            if (state === 'drawing')
                wantLoose = true;
        },
        kill: dispose,
        live: () => state !== 'dead',
    };
}
