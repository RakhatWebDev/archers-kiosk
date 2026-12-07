// Condensation on a cold drink's glass, ported from the living-drink prototype (its critic's version), level «заметно»:
// a few drops form, rest, and now and then the heaviest lets go and slides down leaving a short wet trail.
// No bubbles (milk drinks do not fizz) and no static mist (the critic cut it: invisible at arm's length, a full blit a frame).
// The canvas lies over the glass only, so the crisp DPR (capped at 2) bitmap stays small. Reduced motion: drops formed, no loop.
import { cover } from './anchors.js';
import { loop, reduced } from './loop.js';
export const DROPS = 8; // drops on the glass at once
const TAU = Math.PI * 2;
/** The drops without a canvas: pure, so a test can run them for minutes. */
export function drops(rnd = Math.random) {
    const D = [];
    const rr = (a, b) => a + rnd() * (b - a);
    let t = 0;
    let nextRun = 0;
    function add(b, formed) {
        D.push({
            x: rr(0.1, 0.9) * b.W, y: rr(0.08, 0.72) * b.H,
            r: rr(0.0056, 0.0116) * b.unit, // 4.5–9.5 px on the iPad: seen from across the counter
            g: formed ? 1 : 0, grow: rr(0.18, 0.4), state: formed ? 'rest' : 'form', vy: 0, y0: 0, ph: rnd() * TAU, fade: 1,
        });
    }
    function run(d, speed = 0) {
        d.state = 'slide';
        d.y0 = d.y;
        d.vy = speed;
    }
    return {
        D,
        /** The glass as it is found: most drops already there, a few forming. */
        fill(b) {
            while (D.length < DROPS)
                add(b, D.length % 3 !== 0);
            nextRun = rr(2.5, 4.5);
        },
        /** Advances dt seconds; true while a drop slides (it then gets every frame). */
        step(dt, b) {
            t += dt;
            while (D.length < DROPS)
                add(b, false);
            nextRun -= dt;
            if (nextRun <= 0) {
                // now and then the heaviest resting drop lets go
                nextRun = rr(6, 11);
                let best = null;
                for (const d of D)
                    if (d.state === 'rest' && (!best || d.r > best.r))
                        best = d;
                if (best)
                    run(best);
            }
            let moving = false;
            for (let i = D.length - 1; i >= 0; i--) {
                const d = D[i];
                if (d.state === 'form') {
                    d.g += d.grow * dt;
                    if (d.g >= 1) {
                        d.g = 1;
                        d.state = 'rest';
                    }
                }
                else if (d.state === 'slide') {
                    moving = true;
                    d.vy += (70 + d.r * 14 - d.vy) * (1 - Math.exp(-dt * 1.4));
                    d.y += d.vy * (0.55 + 0.45 * Math.sin(t * 6 + d.ph)) * dt; // stick-slip, as on real glass
                    if (d.y > b.H * 0.96)
                        d.state = 'gone';
                }
                if (d.sx) { // m1: a finger's sideways push, damped
                    d.x = Math.min(b.W * 0.97, Math.max(b.W * 0.03, d.x + d.sx * dt));
                    d.sx *= Math.exp(-dt * 4);
                    if (Math.abs(d.sx) < 1)
                        d.sx = 0;
                    else
                        moving = true;
                }
                if (d.state === 'gone') {
                    d.fade -= dt * 0.5;
                    if (d.fade <= 0) {
                        D[i] = D[D.length - 1];
                        D.pop();
                    }
                }
            }
            return moving;
        },
        /** m1: a finger moving at vx px/s past x,y pushes the drops within r sideways; a hard flick sets one running. */
        push(x, y, vx, r = 90) {
            for (const d of D) {
                if (d.state === 'gone')
                    continue;
                const q = Math.hypot(d.x - x, d.y - y);
                if (q > r)
                    continue;
                d.sx = (d.sx || 0) + vx * 0.5 * (1 - q / r);
                if (d.state === 'rest' && Math.abs(vx) > 900 && q < r * 0.5)
                    run(d, 40);
            }
        },
        /** A finger at x,y: the nearest drop that is not already running lets go. */
        runNearest(x, y) {
            let best = null;
            let bd = Infinity;
            for (const d of D) {
                if (d.state !== 'rest' && d.state !== 'form')
                    continue;
                const q = Math.hypot(d.x - x, d.y - y);
                if (q < bd) {
                    bd = q;
                    best = d;
                }
            }
            if (best) {
                best.g = 1;
                run(best, 60);
            }
            nextRun = rr(6, 11);
        },
    };
}
let DROP = null; // one pre-rendered droplet, scaled per drop
const DS = 64, DR = 22, DK = DS / (2 * DR); // sprite size, drop radius inside it, sprite half-size per unit of radius
function dropSprite() {
    if (DROP)
        return DROP;
    const c = (DROP = document.createElement('canvas'));
    c.width = c.height = DS;
    const g = c.getContext('2d');
    const m = DS / 2, R = DR;
    const disc = () => { g.beginPath(); g.arc(m, m, R, 0, TAU); };
    // a drop is a small lens standing off the glass. No outline (an outlined circle reads as a soap bubble):
    // 1. the shadow it casts on the glass, below it
    const sh = g.createRadialGradient(m + 1, m + 4, R * 0.55, m + 1, m + 4, R * 1.3);
    sh.addColorStop(0, 'rgba(12,5,4,.42)');
    sh.addColorStop(1, 'rgba(12,5,4,0)');
    g.fillStyle = sh;
    g.fillRect(0, 0, DS, DS);
    g.globalCompositeOperation = 'destination-out'; // not under the water itself
    g.fillStyle = '#000';
    disc();
    g.fill();
    g.globalCompositeOperation = 'source-over';
    // 2. the lens turns the scene over: the dark above gathers in its top, the light below in its bottom
    const body = g.createLinearGradient(0, m - R, 0, m + R);
    body.addColorStop(0, 'rgba(14,6,4,.5)');
    body.addColorStop(0.42, 'rgba(14,6,4,.1)');
    body.addColorStop(0.62, 'rgba(255,240,214,.07)');
    body.addColorStop(1, 'rgba(255,240,214,.6)');
    g.fillStyle = body;
    disc();
    g.fill();
    g.save();
    disc();
    g.clip();
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(255,247,232,.6)'; // the bright crescent along the lower edge
    g.lineWidth = 3.2;
    g.beginPath();
    g.arc(m, m, R - 2.4, Math.PI * 0.2, Math.PI * 0.8);
    g.stroke();
    g.restore();
    // 3. the lamp, reflected
    g.fillStyle = 'rgba(255,255,255,.95)';
    g.beginPath();
    g.ellipse(m - R * 0.34, m - R * 0.4, R * 0.21, R * 0.13, -0.6, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,.6)';
    g.beginPath();
    g.arc(m - R * 0.05, m - R * 0.58, R * 0.06, 0, TAU);
    g.fill();
    return c;
}
/** Drops on the glass of the photo that covers `canvas`'s parent; the canvas places itself over the glass. start() → tap() → destroy(). */
export function cold(canvas, glass) {
    const ctx = canvas.getContext('2d');
    const frame = canvas.parentElement;
    const spr = dropSprite();
    const sim = drops();
    const b = { W: 0, H: 0, unit: 0 };
    let dpr = 1;
    let lp = null;
    let running = false;
    function resize() {
        const m = cover(frame.clientWidth, frame.clientHeight);
        const W = glass.w * m.w, H = glass.h * m.h;
        if (!W || !H)
            return;
        Object.assign(canvas.style, { left: `${m.ox + glass.x * m.w}px`, top: `${m.oy + glass.y * m.h}px`, width: `${W}px`, height: `${H}px` });
        dpr = Math.min(2, window.devicePixelRatio || 1);
        const cw = Math.round(W * dpr), ch = Math.round(H * dpr);
        if (b.W === W && b.H === H && canvas.width === cw && canvas.height === ch)
            return; // same box: keep the drops where they are
        canvas.width = cw;
        canvas.height = ch;
        Object.assign(b, { W, H, unit: m.w });
        sim.D.length = 0; // drops in px of the old box would sit off the glass
        if (running) {
            sim.fill(b);
            if (!lp)
                settle();
        }
    }
    function settle() {
        for (const d of sim.D)
            Object.assign(d, { g: 1, state: 'rest' });
        draw();
    }
    function draw() {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, b.W, b.H);
        for (const d of sim.D) {
            const r = d.r * (0.35 + 0.65 * d.g);
            if (d.state === 'slide' || d.state === 'gone') {
                // the wet trail: a wet path, not a light bar
                const tr = ctx.createLinearGradient(0, d.y0, 0, d.y);
                tr.addColorStop(0, 'rgba(255,244,226,0)');
                tr.addColorStop(1, `rgba(255,244,226,${0.2 * d.fade})`);
                ctx.globalAlpha = 1;
                ctx.strokeStyle = tr;
                ctx.lineCap = 'round';
                ctx.lineWidth = r * 0.8;
                ctx.beginPath();
                ctx.moveTo(d.x, d.y0);
                ctx.lineTo(d.x, d.y);
                ctx.stroke();
                ctx.lineWidth = r * 0.18; // its lit edge
                ctx.beginPath();
                ctx.moveTo(d.x - r * 0.3, d.y0);
                ctx.lineTo(d.x - r * 0.3, d.y);
                ctx.stroke();
            }
            if (d.state === 'gone')
                continue;
            ctx.globalAlpha = d.g;
            const sy = d.state === 'slide' ? 1.3 : 1.08;
            ctx.drawImage(spr, d.x - r * DK, d.y - r * DK * sy, r * 2 * DK, r * 2 * DK * sy);
        }
        ctx.globalAlpha = 1;
    }
    const ro = new ResizeObserver(resize);
    ro.observe(frame);
    resize();
    const run = () => {
        lp = loop(canvas, (dt) => {
            if (sim.step(dt, b))
                lp?.boost(250); // a sliding drop is crisp and quick: it gets every frame
            draw();
        }, 30);
    };
    // «Меньше движения» flipped while it runs: settle the drops, or let them live again
    function onRm() {
        if (!running)
            return;
        if (reduced()) { lp?.stop(); lp = null; settle(); }
        else if (!lp) { draw(); run(); }
    }
    addEventListener('reducedchange', onRm);
    return {
        start() {
            if (running)
                return;
            running = true;
            sim.fill(b);
            if (reduced())
                return settle();
            draw();
            run();
        },
        /** m1 (additive): a finger moving past clientX/Y at vx (client px/s) pushes the drops sideways. */
        push(clientX, clientY, vx) {
            if (!lp)
                return;
            const r = canvas.getBoundingClientRect();
            if (!r.width)
                return;
            const k = b.W / r.width;
            sim.push((clientX - r.left) * k, (clientY - r.top) * k, vx * k, 90);
            lp.boost(1500);
        },
        /** A tap at clientX/Y: the nearest drop runs. */
        tap(clientX, clientY) {
            if (!lp)
                return;
            const r = canvas.getBoundingClientRect();
            if (!r.width)
                return;
            sim.runNearest(((clientX - r.left) / r.width) * b.W, ((clientY - r.top) / r.height) * b.H);
            lp.boost(2500);
        },
        destroy() {
            running = false;
            lp?.stop();
            lp = null;
            ro.disconnect();
            removeEventListener('reducedchange', onRm);
            sim.D.length = 0;
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, canvas.width, canvas.height);
        },
    };
}
