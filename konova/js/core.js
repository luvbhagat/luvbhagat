// Konova core: scene format, effect recipes, poses, presets' compiler.
// Everything high level (an "effect") compiles here into 8 low-level primitives. The browser
// preview (view.js) and the Roblox runtime (roblox/Runtime.luau) both play those same primitives,
// so what you see is what Studio gets, and a new effect only has to be written once.
//   pt particles   ln glowing lines   pr solid part   li light
//   sc screen      sh shake           wd world        sn sound
// Curves are flat arrays [t0,v0,t1,v1,...] with t from 0 to 1 over the primitive's life.
'use strict';
const Core = (() => {
  const D = Math.PI / 180, TAU = Math.PI * 2;
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const Ease = {
    linear: x => x, in: x => x * x * x, out: x => 1 - (1 - x) ** 3, inout: x => x * x * (3 - 2 * x),
    back: x => 1 + 2.7 * (x - 1) ** 3 + 1.7 * (x - 1) ** 2, expo: x => x >= 1 ? 1 : 1 - 2 ** (-10 * x),
    bounce: x => { const n = 7.5625; return x < .3636 ? n * x * x : x < .7273 ? n * (x -= .5455) * x + .75 : x < .9091 ? n * (x -= .8182) * x + .9375 : n * (x -= .9545) * x + .984375; },
    cut: x => x >= 1 ? 1 : 0,
  };
  const curve = (c, u) => {
    if (typeof c === 'number') return c;
    if (u <= c[0]) return c[1];
    for (let i = 2; i < c.length; i += 2) if (u <= c[i]) { const a = c[i - 2]; return c[i - 1] + (c[i + 1] - c[i - 1]) * (c[i] > a ? (u - a) / (c[i] - a) : 1); }
    return c[c.length - 1];
  };
  // Sample an easing into a curve, between times t0 and t1.
  const ez = (name, a, b, t0 = 0, t1 = 1, n = 6) => { const o = []; for (let i = 0; i <= n; i++) o.push(R3(t0 + (t1 - t0) * i / n), R3(a + (b - a) * Ease[name](i / n))); return o; };
  const R3 = x => Math.round(x * 1000) / 1000;
  const FADE = [0, 0, .12, 1, .7, 1, 1, 0], OUT = [0, 1, .4, .85, 1, 0], POP = [0, 1, 1, 0];
  const rgb = h => { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const mix = (a, b, k) => '#' + rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * k).toString(16).padStart(2, '0')).join('');
  const hot = c => mix(c, '#ffffff', .72), dark = (c, k = .75) => mix(c, '#000000', k);
  const RNG = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const add = (a, b) => a.map((v, i) => R3(v + b[i]));
  const circle = (r, n = 36, y = 0, a0 = 0, a1 = 360) => { const o = []; for (let i = 0; i <= n; i++) { const a = (a0 + (a1 - a0) * i / n) * D; o.push(R3(Math.sin(a) * r), y, R3(-Math.cos(a) * r)); } return o; };

  const TEX = ['glow', 'spark', 'star', 'smoke', 'flame', 'ring', 'shard', 'feather', 'square', 'glyph', 'petal', 'bubble', 'flare', 'fire', 'puff', 'blaze', 'splash'];

  // ------------------------------------------------------------------ parameters
  // n(default,min,max,step,help) number | c colour | v vector | b boolean | e enum | s text | j raw JSON
  const n = (d, a, b, s, h) => ({ k: 'n', d, a, b, s, h }), c = (d, h) => ({ k: 'c', d, h }), v = (d, h) => ({ k: 'v', d, h });
  const b = (d, h) => ({ k: 'b', d, h }), e = (d, o, h) => ({ k: 'e', d, o, h }), s = (d, h) => ({ k: 's', d, h }), j = (d, h) => ({ k: 'j', d, h });
  const FX = {}, fx = (type, group, dur, help, params, build) => { FX[type] = { type, group, dur, help, params, build }; };
  const col = (a, z) => ({ color: c(a, 'main colour'), color2: c(z, 'second colour') });

  const lum = h => (parseInt(h.slice(1, 3), 16) * .3 + parseInt(h.slice(3, 5), 16) * .59 + parseInt(h.slice(5, 7), 16) * .11) / 255;
  const grounded = o => !o.at && o.pos[1] < 4.5;
  // Energy
  fx('charge', 'Energy', 1.2, 'Energy pulled into a point: growing core, inward streaks, closing rings. Put it before a big release.', { size: n(4, .5, 30, .5), ...col('#8b5cff', '#e6d8ff') }, (o, X) => {
    const z = o.size, low = grounded(o);
    X.pr({ sh: 'ball', s: [1, 1, 1], c: hot(o.color), mat: 'neon', sc: ez('in', .05, z * .2, 0, .9).concat(1, 0), jit: .12 });
    X.pt({ tex: 'glow', n: 1, life: [o.dur, o.dur], speed: [0, 0], size: [0, 0, .85, z * 1.7, 1, 0], alpha: [0, .1, .8, .7, 1, 0], cols: [o.color] });
    X.pt({ tex: 'flare', t: o.dur * .35, n: 1, life: [o.dur * .65, o.dur * .65], speed: [0, 0], size: [0, 0, .9, z * 3.2, 1, 0], alpha: [0, 0, .9, 1, 1, 0], cols: [hot(o.color)] });
    X.pt({ tex: 'spark', d: o.dur * .8, rate: 90, life: [.3, .55], speed: [z * 2.2, z * 2.8], shape: 'sphere', rad: z * 1.1, inward: 1, size: [0, 0, .3, z * .13, 1, .04], alpha: [0, 0, .3, 1, 1, .6], cols: [o.color, o.color2], orient: 'vel' });
    for (let i = 0; i < 4; i++) X.pr({ t: o.dur * i * .16, d: o.dur * (.95 - i * .16), sh: 'arcs' + i % 3, s: [z, z, z], c: i % 2 ? o.color2 : o.color, c2: dark(o.color, .3), mat: 'neon', sc: ez('in', 1.15, .12), ac: [0, 0, .35, .85, .9, 1, 1, 0], r: [X.r(-40, 40), X.r(0, 360), X.r(-40, 40)], ry: [0, 0, 1, 420 + i * 90] });
    X.pr({ sh: 'swirl', s: [z * 1.5, z * 2, z * 1.5], p: low ? add(o.pos, [0, .2 - o.pos[1], 0]) : o.pos, r: low ? [0, 0, 0] : [70, 0, 15], c: o.color, c2: dark(o.color), mat: 'neon', sc: ez('in', 1, .35), ac: [0, 0, .3, .8, .85, .9, 1, 0], ry: [0, 0, 1, 520] });
    if (low) X.lift(7, z * 1.1, '#3a3640', o.color);
    X.li({ c: o.color, b: 6, range: z * 5, ac: [0, 0, .9, 1, 1, 0] });
  });
  fx('orb', 'Energy', 1, 'Energy ball. Flies to "to" when travel is on, leaving a trail.', { size: n(2, .2, 40, .2), travel: b(true, 'fly from pos to "to"'), to: v([0, 3, -22], 'end point'), arc: n(0, -20, 40, .5, 'height of the flight arc'), ...col('#ff8a2b', '#ffe08a') }, (o, X) => {
    const z = o.size, p0 = o.pos, mv = [0, 0, 0, 0]; if (o.travel) { mv.length = 0; for (let i = 0; i <= 8; i++) { const k = i / 8, h = Math.sin(k * Math.PI) * o.arc; mv.push(k, ...o.to.map((q, a) => R3((q - p0[a]) * Ease.in(k) * .5 + (q - p0[a]) * k * .5 + (a == 1 ? h : 0)))); } }
    const m = { mv }, on = [0, 0, .1, 1, .92, 1, 1, 0], back = o.travel ? p0.map((q, a) => q - o.to[a]) : [0, 1, 0];
    X.pr({ ...m, sh: 'ball', s: [1, 1, 1], c: hot(o.color), mat: 'neon', sc: on.map((x, i) => i % 2 ? x * z * .78 : x), jit: .06 });
    X.pr({ ...m, sh: 'ball', s: [z * 1.5, z * 1.5, z * 1.5], c: o.color, mat: 'force', sc: on, ac: .9 });
    for (let i = 0; i < 3; i++) X.pr({ ...m, sh: ['dome0', 'arcs0', 'arcs2'][i], s: [1, 1, 1].map(() => z * [.62, .95, 1.2][i]), c: i ? o.color2 : o.color, c2: i ? o.color : dark(o.color, .5), mat: 'neon', sc: on, ac: [0, .7, .9, .8, 1, 0], r: [90 * i, 40 * i, 30], ry: [0, 0, 1, [900, -1100, 700][i] * o.dur] });
    X.pt({ ...m, tex: 'blaze', rate: 34, life: [.22, .42], speed: [z * 1.5, z * 5], dir: back, spread: 16, size: [0, z * 1.5, .5, z * 1.7, 1, z * .4], alpha: [0, .8, .6, .6, 1, 0], cols: [o.color2, o.color, dark(o.color, .4)], emis: .7, orient: 'vel' });
    X.pt({ ...m, tex: 'puff', rate: 20, life: [.5, .95], speed: [.5, 2], spread: 180, size: [0, z * .7, 1, z * 1.9], alpha: [0, 0, .25, .34, 1, 0], cols: [mix(o.color, '#555060', .6), '#3a3640'], emis: 0, spin: 60 });
    X.pt({ ...m, tex: 'glow', rate: 24, life: [.14, .22], speed: [0, .5], size: z * 3.2, alpha: [0, .36, 1, 0], cols: [o.color] });
    X.pt({ ...m, tex: 'spark', rate: 80, life: [.3, .8], speed: [2, 9], spread: 180, drag: 2, acc: [0, -10, 0], size: [0, z * .24, 1, 0], alpha: POP, cols: [hot(o.color2), o.color], orient: 'vel' });
    X.li({ ...m, c: o.color, b: 6, range: z * 8, ac: FADE });
  });
  fx('beam', 'Energy', 1.6, 'Huge energy beam from pos to "to", with spirals, lightning, muzzle rings and a hit spray.', { width: n(2.4, .2, 20, .2), to: v([0, 3, -40], 'where it hits, in scene space'), spiral: b(true), bolts: n(3, 0, 8, 1), ...col('#8b3dff', '#160628') }, (o, X) => {
    const W = [0, 0, .05, 1.35, .13, 1, .5, 1.06, .82, 1, 1, 0], w = o.width, aim = o.to, sl = [0, 0, .08, 1], hitLow = o.to[1] < 5, face = { aim, aimScale: 0 };
    X.pr({ aim, sh: 'cyl', s: [w * .85, 1, w * .85], c: hot(o.color), mat: 'neon', sx: W, sy: sl, jit: .08 });
    X.pr({ aim, sh: 'cyl', s: [w * 1.5, 1, w * 1.5], c: o.color, mat: 'force', sx: W, sy: sl, ac: .9 });
    X.pr({ aim, sh: 'cyl', s: [w * 2.4, 1, w * 2.4], c: mix(o.color, o.color2, .4), mat: 'force', sx: W, sy: sl, ac: .45, jit: .1 });
    for (let q = 0; q < 4; q++) X.pr({ aim, sh: 'stream' + q % 2, s: [w * (.9 + q * .3), 1, w * (.9 + q * .3)], c: q % 2 ? hot(o.color) : o.color, c2: q > 1 ? o.color2 : dark(o.color, .3), mat: 'neon', sx: W, sy: sl, ac: [0, 0, .08, [1, .8, .7, .5][q], .85, .7, 1, 0], rz: [0, 90 * q, 1, 90 * q + (q % 2 ? -1 : 1) * (700 - q * 90) * o.dur] });
    if (o.spiral) for (let q = 0; q < 2; q++) { const p = []; for (let i = 0; i <= 36; i++) { const a = i / 36 * TAU * 3 + q * TAU / 2; p.push(R3(Math.cos(a) * w * 1.15), R3(Math.sin(a) * w * 1.15), -R3(i / 36)); } X.ln({ aim, L: [p], w: w * .14, wp: 'head', c: q ? hot(o.color) : o.color, d1: sl, ac: FADE, rz: [0, 0, 1, 900], glow: .5 }); }
    for (let q = 0; q < o.bolts; q++) { const p = []; for (let i = 0; i <= 16; i++) p.push(0, 0, -i / 16); X.ln({ aim, L: [p], w: w * .07, c: hot(o.color), jit: w * 1.5, jf: 16 + q * 3, ac: [0, 0, .1, 1, .8, 1, 1, 0], sd: q * 31, glow: .4 }); }
    for (let q = 0; q < 5; q++) X.pr({ ...face, t: o.dur * .15 * q, d: .5, sh: q % 2 ? 'halo' : 'wave1', s: [w, w * (q % 2 ? 2 : 2.6), w], c: o.color, c2: dark(o.color, .4), mat: 'neon', sc: ez('out', .5, 2.5), ac: OUT, rz: [0, 0, 1, 120] });
    X.pr({ ...face, sh: 'swirl', s: [w * 2.1, w * 2, w * 2.1], c: hot(o.color), c2: o.color2, mat: 'neon', sc: W, ac: [0, 0, .1, .9, .85, .8, 1, 0], rz: [0, 0, 1, 620 * o.dur] });
    X.pt({ tex: 'flare', rate: 22, life: [.1, .16], speed: [0, 0], size: [0, w * 5.5, 1, w * 4], alpha: [0, .7, 1, 0], cols: [hot(o.color), o.color] });
    const H = { abs: 1, p: o.to };
    for (let q = 0; q < 3; q++) X.pr({ ...H, t: o.dur * .08, sh: ['dome0', 'dome1', 'spikes'][q], s: [1, 1, 1].map(() => w * [1.9, 2.4, 2.6][q]), c: q == 1 ? o.color2 : o.color, c2: dark(o.color, .3), mat: 'neon', sc: [0, 0, .08, 1.15, .2, 1, .85, 1.1, 1, 0], jit: q == 2 ? .16 : .05, ac: [0, .9, .85, .75, 1, 0], r: hitLow ? [0, q * 60, 0] : [90, q * 60, 0], ry: [0, 0, 1, (q % 2 ? -500 : 420) * o.dur] });
    if (hitLow) X.ground([o.to[0], 0, o.to[2]], w * 4.5, o.color, { rocks: 7, abs: 1, t: o.dur * .08 });
    X.pt({ ...H, tex: 'fire', rate: 24, life: [.35, .7], speed: [w * 2, w * 7], spread: 180, drag: 3, size: [0, w * 1.4, 1, w * 3.6], alpha: [0, .9, .7, .7, 1, 0], cols: [hot(o.color), o.color], emis: .55, spin: 80 });
    X.pt({ ...H, tex: 'spark', rate: 150, life: [.3, .8], speed: [w * 8, w * 22], spread: 180, drag: 3, acc: [0, -30, 0], size: [0, w * .32, 1, 0], alpha: POP, cols: [hot(o.color), o.color], orient: 'vel' });
    X.pt({ ...H, tex: 'puff', rate: 14, life: [.9, 1.7], speed: [4, 12], spread: 90, drag: 2, size: [0, w * 1.4, 1, w * 5], alpha: [0, .55, .6, .4, 1, 0], cols: [mix(o.color, '#4a4654', .7), '#2a2630'], emis: 0, spin: 40 });
    X.li({ c: o.color, b: 8, range: w * 14, ac: FADE }); X.li({ ...H, c: o.color, b: 10, range: w * 14, ac: FADE });
  });
  fx('lightning', 'Energy', .6, 'Jagged electric arcs from pos to "to".', { to: v([0, 0, -12], 'end point'), count: n(4, 1, 10, 1), jag: n(2.5, 0, 12, .1), width: n(.35, .05, 3, .05), ...col('#7fd8ff', '#ffffff') }, (o, X) => {
    const E = o.to, low = E[1] < 3, f = [0, 1, .18, .35, .3, 1, .55, .5, .7, .9, 1, 0];
    for (let q = 0; q < o.count; q++) { const p = []; for (let i = 0; i <= 22; i++) p.push(0, 0, -i / 22); X.ln({ aim: E, L: [p], w: o.width * (q ? .45 : 1.1), c: q % 2 ? o.color : o.color2, jit: o.jag * (1 + q * .3), jf: 14 + q, sd: q * 17 + 5, ac: f, glow: .7 }); }
    // forks that leave the main bolt and die out
    const d = E.map((x, i) => x - (o.at && !o.abs ? 0 : o.pos[i])), L = Math.hypot(...d) || 1, fork = []; for (let q = 0; q < o.count * 2; q++) { const k = X.r(.15, .8), l = L * X.r(.12, .3), a = X.r(0, TAU), p = []; for (let i = 0; i <= 6; i++) { const s = i / 6; p.push(R3(Math.cos(a) * l * s * .8 + X.r(-1, 1) * l * .1), R3(Math.sin(a) * l * s * .8 + X.r(-1, 1) * l * .1), R3(-k - s * l / L * .7)); } fork.push(p); }
    X.ln({ aim: E, L: fork, w: o.width * .4, wp: 'tail', c: o.color, ac: [0, .9, .25, .2, .35, .8, .6, 0], glow: .6 });
    X.pr({ abs: 1, p: E, d: Math.min(o.dur, .4), sh: 'spikes', s: [1, 1, 1].map(() => 3 + o.jag * 1.3), c: o.color, c2: dark(o.color, .2), mat: 'neon', sc: ez('expo', .2, 1), ac: POP, ry: 40 });
    X.pt({ abs: 1, p: E, tex: 'flare', n: 1, life: [.32, .32], speed: [0, 0], size: [0, 16, 1, 6], alpha: POP, cols: [o.color2] }); X.pt({ abs: 1, p: E, tex: 'glow', n: 1, life: [.4, .4], speed: [0, 0], size: [0, 14, 1, 8], alpha: [0, .7, 1, 0], cols: [o.color] });
    if (low) X.ground([E[0], 0, E[2]], 4 + o.jag * 1.6, o.color, { rocks: 6, abs: 1 });
    X.pt({ abs: 1, p: E, tex: 'spark', n: 46, life: [.2, .7], speed: [12, 38], spread: 180, drag: 3, acc: [0, -30, 0], size: [0, .7, 1, 0], alpha: POP, cols: [o.color2, o.color], orient: 'vel' });
    X.pt({ abs: 1, p: E, tex: 'puff', n: 5, life: [.7, 1.3], speed: [2, 7], spread: 90, drag: 2, size: [0, 2, 1, 6.5], alpha: [0, .4, 1, 0], cols: [mix(o.color, '#565260', .7)], emis: 0, spin: 30 });
    X.li({ abs: 1, p: E, c: o.color, b: 9, range: 30, ac: f });
  });
  fx('aura', 'Energy', 2, 'Power-up aura around a character: rising flame, spirals, floor glow.', { size: n(4, 1, 30, .5), height: n(8, 1, 60, .5), flames: b(true), ...col('#ff3b3b', '#5a1cff') }, (o, X) => {
    const z = o.size, H = o.height, foot = add(o.pos, [0, .15, 0]);
    if (o.flames) { X.pt({ tex: 'blaze', rate: 30, life: [.45, .8], speed: [H * .35, H * .8], shape: 'disc', rad: z * .55, size: [0, z * .8, .4, H * .72, 1, H * .5], alpha: [0, 0, .18, .6, .7, .45, 1, 0], cols: [hot(o.color), o.color, o.color2], emis: .85, orient: 'vel' });
      for (let i = 0; i < 6; i++) { const a = i / 6 * TAU, t = o.dur * i * .09; X.pr({ t, sh: 'flame' + i % 2, p: add(foot, [Math.cos(a) * z * .62, 0, Math.sin(a) * z * .62]), s: [z * .9, H * X.r(.4, .7), z * .9], c: o.color, c2: o.color2, mat: 'neon', sy: [0, 0, .08, 1, .2, .75, .33, 1.05, .46, .8, .6, 1, .74, .78, .88, 1, 1, 0], ac: [0, 0, .1, .75, .85, .6, 1, 0], ry: [0, X.r(0, 360), 1, 360 * o.dur] }); } }
    for (let q = 0; q < 2; q++) X.pr({ sh: 'funnel' + q, p: foot, s: [z * (1.05 - q * .2), H * 1.1, z * (1.05 - q * .2)], c: q ? o.color2 : o.color, c2: dark(q ? o.color2 : o.color, .4), mat: 'neon', sy: ez('out', 0, 1, 0, .15), ac: [0, 0, .12, .7, .8, .55, 1, 0], ry: [0, 0, 1, (q ? -430 : 620) * o.dur] });
    if (!o.at || /Root|Torso/.test(o.at)) { X.pr({ sh: 'cracks0', p: foot, s: [z * 1.5, 1, z * 1.5], c: o.color, c2: dark(o.color, .6), mat: 'neon', sc: ez('out', .2, 1, 0, .12), ac: [0, 1, .3, .7, .5, .95, .75, .6, 1, 0] }); X.lift(9, z * 1.2, '#3a3640', o.color); }
    for (let i = 0; i < 3; i++) X.pr({ t: o.dur * i * .26, d: Math.min(.8, o.dur * .5), sh: i ? 'halo' : 'wave0', p: foot, s: [z, z * (i ? 1.6 : 1.3), z], c: o.color, c2: o.color2, mat: 'neon', sc: ez('expo', .4, 2.3), ac: POP });
    X.pt({ tex: 'spark', rate: 60, life: [.5, 1.1], speed: [H * .8, H * 2], shape: 'disc', rad: z, size: [0, .5, 1, 0], alpha: POP, cols: [hot(o.color), o.color], orient: 'vel' });
    X.pt({ tex: 'puff', rate: 9, life: [.9, 1.5], speed: [z * .8, z * 1.6], spread: 85, drag: 1.5, size: [0, z * .5, 1, z * 1.5], alpha: [0, 0, .2, .32, 1, 0], cols: [mix(o.color2, '#4a4654', .7)], emis: 0, spin: 30 });
    X.pt({ tex: 'glow', n: 1, p: foot, orient: 'flat', life: [o.dur, o.dur], speed: [0, 0], size: z * 4.4, alpha: [0, 0, .15, .5, .8, .42, 1, 0], cols: [o.color] });
    X.li({ p: add(o.pos, [0, 3, 0]), c: o.color, b: 5, range: z * 6, ac: FADE });
  });
  // Melee
  fx('slash', 'Melee', .45, 'Sword arc. tilt rolls it, yaw turns it, sweep is how far it goes round.', { radius: n(6, 1, 60, .5), width: n(1.8, .1, 14, .1), sweep: n(200, 30, 360, 5), tilt: n(20, -180, 180, 5, 'roll in degrees; 90 is vertical'), yaw: n(0, -180, 180, 5), reverse: b(false), ...col('#ff3636', '#ffd36b') }, (o, X) => {
    const R = o.radius, fl = o.reverse ? 180 : 0, r = [0, o.yaw, o.tilt], N = Math.ceil(o.sweep / 9), two = o.sweep > 270, w = clamp(o.width / R / .3, .5, 2.2);
    let a = -o.sweep / 2, z = o.sweep / 2; if (o.reverse) [a, z] = [z, a]; const d1 = ez('out', 0, 1, 0, .35), d0 = ez('inout', 0, 1, .3, 1);
    // the soft glow underneath, then the solid blades
    X.ln({ r, L: [circle(R * .93, N, 0, a, z)], w: o.width * .9, wp: 'taper', c: o.color, d0, d1, ac: [0, .4, .5, .26, 1, 0], glow: .3 });
    X.ln({ alt: 1, r, L: [circle(R * 1.03, N, 0, a, z)], w: o.width * .34, wp: 'taper', emis: .5, c: hot(o.color2), d0, d1, ac: [0, 1, .6, 1, 1, 0] });
    for (let k = 0; k < (two ? 2 : 1); k++) for (let q = 0; q < 3; q++) { const S = R * [1.03, .9, 1.16][q], from = -(o.sweep * .42 + 40), to = [10, 34, 62][q]; X.pr({ t: q * .03, d: o.dur - q * .03, r: [0, o.yaw, o.tilt + fl], sh: 'slash', s: [S, S * [2, 1, 1][q] * w, S], c: q == 1 ? o.color2 : o.color, c2: q == 2 ? dark(o.color, .85) : q ? o.color : dark(o.color, .45), mat: 'neon', sc: [0, .75, .25, 1, 1, 1.1], sz: q == 2 ? .97 : undefined, ry: ez('out', k * 180 - from, k * 180 - to, 0, .62).concat(1, k * 180 - to - 12), ac: [[0, .2, .08, 1, .45, .95, 1, 0], [0, 0, .15, .8, .5, .5, 1, 0], [0, 0, .2, .55, .5, .3, 1, 0]][q] }); }
    const tip = [Math.sin(z * D), 0, -Math.cos(z * D)].map(x => x * R), side = o.reverse ? -1 : 1;
    X.pt({ tex: 'spark', r, n: 40, life: [.2, .65], speed: [R * 2, R * 6], dir: [side, .1, -1], spread: 60, drag: 4, size: [0, o.width * .3, 1, 0], alpha: POP, cols: [hot(o.color2), o.color], orient: 'vel' });
    // embers and torn air left hanging along the cut
    for (let i = 0; i < 7; i++) { const k = (i + .5) / 7, q = (a + (z - a) * k) * D, m = [Math.sin(q), 0, -Math.cos(q)], t = R3(o.dur * k * .28), go = [m[2] * -side, .06, -m[0] * -side].map(R3); X.pt({ t, tex: 'spark', n: 8, r, off: m.map(x => R3(x * R)), life: [.16, .5], speed: [R * .8, R * 3], dir: go, spread: 26, drag: 4, size: [0, o.width * .16, 1, 0], alpha: POP, cols: [hot(o.color2), o.color], orient: 'vel' }); X.pt({ t, tex: 'puff', n: 1, r, off: m.map(x => R3(x * R * .95)), life: [.3, .5], speed: [R * .2, R * .6], dir: go, spread: 20, size: [0, o.width * .7, 1, o.width * 2], alpha: [0, .22, 1, 0], cols: [mix(o.color, '#6a6470', .5)], emis: .1, spin: 40 }); }
    X.pt({ tex: 'flare', t: o.dur * .2, n: 1, r, off: tip.map((x, i) => i == 2 ? -R * .92 : x * .25), life: [.22, .22], speed: [0, 0], size: [0, R * 1.6, 1, R * .5], alpha: POP, cols: [hot(o.color2)] });
    for (let i = 0; i < 7; i++) { const q = X.r(-60, 60) * D; X.pr({ r, sh: 'shard', p: o.pos, off: [Math.sin(q) * R * X.r(.9, 1.3), X.r(-1, 1), -Math.cos(q) * R * X.r(.9, 1.3)].map(R3), s: [.4, X.r(.4, 1), .4].map(R3), c: o.color2, c2: o.color, mat: 'neon', sc: [0, 1, .5, 1, 1, .2], ac: POP, sy: [0, 1, 1, 2] }); }
    X.li({ c: o.color, b: 6, range: R * 3, ac: POP });
  });
  fx('blade', 'Melee', 3, 'Oversized energy sword held in a hand. Set at to "A.RightHand"; it follows the animation.', { length: n(14, 2, 80, .5), width: n(2.2, .2, 16, .1), flames: b(true), angle: n(90, -180, 180, 5, 'pitch away from the arm'), ...col('#e0141e', '#ffb347') }, (o, X) => {
    const L = o.length, w = o.width, A = { ar: 1, r: [o.angle, 0, 0] }, grow = ez('back', 0, 1, 0, Math.min(.5, .25 / o.dur)).concat(1 - Math.min(.3, .15 / o.dur), 1, 1, 0);
    X.pr({ ...A, sh: 'blade', s: [w * 1.7, L * .98, w], p: o.pos, off: [0, 1, 0], c: o.color, c2: dark(o.color, .7), mat: 'neon', sc: grow });
    X.pr({ ...A, sh: 'blade', s: [w * 2.1, L * .8, w * .42], p: o.pos, off: [0, 1.3, 0], c: hot(o.color2), c2: o.color2, mat: 'neon', sc: grow });
    X.pr({ ...A, sh: 'blade', s: [w * 1.2, L * 1.1, w * 1.7], p: o.pos, off: [0, .9, 0], c: o.color, c2: dark(o.color, .3), mat: 'neon', sc: grow, ac: .22, jit: .05 });
    X.pr({ ...A, sh: 'stream1', s: [w * 1.1, L * .95, w * 1.3], p: o.pos, off: [0, L * .5 + 1, 0], c: o.color2, c2: o.color, mat: 'neon', sc: grow, ac: .8, ry: [0, 0, 1, 420 * o.dur] });
    X.pr({ ...A, sh: 'box', s: [.7, .5, w * 1.7], p: o.pos, off: [0, 1, 0], c: '#1a0d10', mat: 'metal', sc: grow });
    X.pr({ ...A, sh: 'shard', s: [1.4, 1.6, 1.6], p: o.pos, off: [0, 1.1, 0], c: o.color2, c2: o.color, mat: 'neon', sc: grow });
    X.pr({ ...A, sh: 'cyl', s: [.35, 2.2, .35], p: o.pos, off: [0, 0, 0], c: '#1a0d10', mat: 'metal', sc: grow });
    X.ln({ ...A, L: [[0, 1, 0, 0, L * .5, 0, 0, L, 0].map(R3)], w: w * 1.3, wp: 'tail', c: o.color, sc: grow, ac: .22 });
    if (o.flames) for (let k = .12; k < .95; k += .11) X.pt({ ...A, off: [0, R3(1 + L * k), 0], tex: 'blaze', rate: 11, life: [.18, .42], speed: [1, 5], spread: 30, acc: [0, 9, 0], size: [0, w * .5, .4, w * 1.05, 1, w * .4], alpha: [0, 0, .2, .42, 1, 0], cols: [o.color2, o.color, dark(o.color)], emis: .6, orient: 'vel' });
    X.pt({ ...A, off: [0, L * .7, 0], tex: 'spark', rate: 30, life: [.3, .8], speed: [2, 9], spread: 180, size: [0, .45, 1, 0], alpha: POP, cols: [hot(o.color2), o.color], orient: 'vel' });
    X.li({ ...A, off: [0, L / 2, 0], c: o.color, b: 5, range: L * 1.6, ac: FADE });
  });
  // Impact
  fx('explosion', 'Impact', 2, 'Layered blast: flash, spikes, shockwave, fireball, smoke, embers, light.', { size: n(10, 1, 80, .5), smoke: b(true), pillar: b(false, 'column of light'), ...col('#ff7a1f', '#ffe9a8') }, (o, X) => {
    const z = o.size, d = o.dur, low = grounded(o), B = low ? [o.pos[0], .1, o.pos[2]] : o.pos;
    X.pr({ d: .14, sh: 'ball', s: [1, 1, 1], c: hot(o.color2), mat: 'neon', sc: ez('out', z * .1, z * .4), ac: [0, .9, .5, .6, 1, 0] });
    X.pt({ tex: 'flare', n: 1, life: [.3, .3], speed: [0, 0], size: [0, z * 3, .4, z * 2.4, 1, z], alpha: [0, .6, 1, 0], cols: [o.color2, o.color] });
    X.pt({ tex: 'glow', n: 1, life: [.7, .7], speed: [0, 0], size: [0, z * 2.6, 1, z * 3.4], alpha: [0, .26, 1, 0], cols: [o.color] });
    X.pr({ d: .5, sh: 'ball', s: [1, 1, 1], c: mix(o.color2, o.color, .5), mat: 'force', sc: ez('expo', z * .3, z * 3.4), ac: [0, .4, 1, 0] });
    // torn shells opening round the blast, mostly hidden by the fire they throw out
    for (let i = 0; i < 2; i++) X.pr({ t: i * .05, d: [.42, .6][i], p: B, sh: 'dome' + i, s: [1, 1, 1].map(() => z * [1, 1.25][i]), c: i ? o.color2 : o.color, c2: dark(o.color, [.3, .55][i]), mat: 'neon', sc: ez('expo', .25, 1), ac: [0, .85, .35, .6, 1, 0], r: low ? undefined : [X.r(-50, 50), 0, X.r(-50, 50)], ry: ez('out', i * 70, i * 70 + (i ? -150 : 190)) });
    X.pr({ d: .3, p: B, sh: 'spikes', s: [1, 1, 1].map(() => z * 1.6), c: o.color2, c2: o.color, mat: 'neon', sc: ez('expo', .15, 1), ac: [0, .9, .4, .6, 1, 0], ry: X.r(0, 360) }); if (!low) X.pr({ d: .3, sh: 'spikes', s: [1, 1, 1].map(() => z * 1.6), r: [180, 40, 0], c: o.color2, c2: o.color, mat: 'neon', sc: ez('expo', .15, 1), ac: [0, .9, .4, .6, 1, 0] });
    X.pr({ d: .7, p: B, sh: low ? 'wave0' : 'halo', s: [z, z * 1.5, z], c: o.color, c2: dark(o.color, .6), mat: 'neon', sc: ez('expo', .2, 2.1), sy: [0, 1, .4, .8, 1, .1], ac: [0, .9, .35, .55, 1, 0] });
    // jets of flame thrown out of the middle, and dust racing along the floor
    X.pt({ tex: 'blaze', n: 12, life: [.3, .65], speed: [z * 1.6, z * 4.4], spread: low ? 86 : 180, drag: 3.4, size: [0, z * .5, .4, z * 1.5, 1, z * .9], alpha: [0, .9, .6, .8, 1, 0], cols: [o.color2, o.color, dark(o.color, .5)], emis: .5, orient: 'vel' });
    if (low) X.pt({ p: add(B, [0, z * .09, 0]), t: .03, tex: 'puff', n: 22, life: [.7, 1.5], speed: [z * 2.2, z * 4.6], shape: 'disc', rad: z * .2, dir: [0, .05, 0], spread: 89, drag: 3.2, size: [0, z * .25, .3, z * .7, 1, z * 1.3], alpha: [0, .5, .5, .34, 1, 0], cols: [mix(o.color, '#7d7270', .7), '#4c474c'], emis: 0, spin: 30 });
    // fire that boils, cools and turns to smoke
    X.pt({ tex: 'fire', n: 13, life: [d * .32, d * .62], speed: [z * .9, z * 2.8], dir: [0, 1, 0], spread: low ? 88 : 180, drag: 4, acc: [0, 5, 0], size: [0, z * .8, .25, z * 1.7, 1, z * 2.5], alpha: [0, 1, .75, .95, 1, 0], cols: [hot(o.color2), o.color2, o.color, o.color], emis: .3, spin: 34 });
    X.pt({ tex: 'fire', n: 8, life: [d * .22, d * .4], speed: [z * .2, z], spread: 180, drag: 3, size: [0, z, 1, z * 2.2], alpha: [0, 1, .8, .8, 1, 0], cols: [hot(o.color2), o.color], emis: .5, spin: 50 });
    if (o.smoke) X.pt({ t: .14, tex: 'puff', n: 14, life: [d * .6, d], speed: [z * .5, z * 1.7], spread: low ? 80 : 180, drag: 2.4, acc: [0, 3.5, 0], size: [0, z * .9, .4, z * 2, 1, z * 2.9], alpha: [0, 0, .12, .42, .55, .3, 1, 0], cols: [mix(o.color, '#4b4244', .7), '#46424a', '#38353e'], emis: 0, spin: 18 });
    if (low) X.ground(B, z * 1.25, o.color, { rocks: Math.min(20, 9 + z * .5 | 0), hot: 1, dust: 0 });
    X.pt({ tex: 'spark', n: 90, life: [.4, d * .8], speed: [z * 2, z * 7], spread: low ? 95 : 180, drag: 2.4, acc: [0, -26, 0], size: [0, z * .085, 1, 0], alpha: [0, 1, .7, 1, 1, 0], cols: [hot(o.color2), o.color], orient: 'vel' });
    X.pt({ t: .2, tex: 'glow', n: 26, life: [d * .5, d], speed: [z * .3, z * 1.4], spread: 120, drag: 1.4, acc: [0, 2, 0], size: [0, z * .06, 1, 0], alpha: OUT, cols: [o.color2, o.color] });
    if (o.pillar) FX.pillar.build({ ...o, radius: z * .22, height: z * 9, dur: d * .5 }, X);
    X.li({ d: d * .55, c: o.color, b: 14, range: Math.min(60, z * 5), ac: POP }); X.sh({ d: .6, amp: z * .06 });
  });
  fx('ring', 'Impact', .7, 'Expanding shockwave ring.', { radius: n(16, 1, 120, 1), width: n(1, .05, 12, .05), rings: n(1, 1, 8, 1), gap: n(.12, 0, 1, .01, 'seconds between rings'), upright: b(false, 'stand up and face the camera axis'), ...col('#ffffff', '#7fd8ff') }, (o, X) => {
    for (let i = 0; i < o.rings; i++) { const R = o.radius * (1 - i * .12), r = o.upright ? [90, 0, 0] : [0, 0, 0], c1 = i % 2 ? o.color2 : o.color, c2 = i % 2 ? o.color : o.color2, th = clamp(o.width / 1, .4, 3); X.pr({ t: i * o.gap, r, sh: 'halo', s: [R, R * .7 * th, R], c: c1, c2, mat: 'neon', sc: ez('expo', .05, 1), sy: [0, 1.4, 1, .15], ac: OUT }); X.pr({ t: i * o.gap, r, sh: i % 2 ? 'wave1' : 'wave0', s: [R * .92, R * .55 * th, R * .92], c: c1, c2, mat: 'neon', sc: ez('expo', .05, 1), sy: [0, 1.2, .5, .7, 1, .05], ac: [0, .8, .5, .55, 1, 0], ry: ez('out', 0, 50) });
      X.ln({ t: i * o.gap, L: [circle(1, 44)], r, w: o.width * 1.4, wc: [0, 1, 1, .15], c: c1, sc: ez('expo', R * .05, R), ac: [0, .7, 1, 0], glow: .35 }); }
    if (!o.upright && grounded(o)) X.pt({ d: .1, p: [o.pos[0], .4, o.pos[2]], tex: 'puff', n: 16, life: [o.dur * .8, o.dur * 1.4], speed: [o.radius * .8, o.radius * 1.9], shape: 'disc', rad: 1, dir: [0, .1, 0], spread: 88, drag: 2.6, size: [0, o.radius * .12, 1, o.radius * .42], alpha: [0, .4, 1, 0], cols: [mix(o.color, '#6a6672', .75)], emis: 0, spin: 30 });
  });
  fx('smash', 'Impact', 3, 'Ground slam: glowing cracks, thrown rock, dust, shockwave, shake.', { radius: n(12, 2, 80, 1), rocks: n(18, 0, 60, 1), burn: b(true, 'cracks glow'), ...col('#ff5a1f', '#ffd36b') }, (o, X) => {
    const R = o.radius;
    X.ground(o.pos, R, o.burn ? o.color : null, { rocks: o.rocks, slabs: 1, hot: o.burn, dust: 1, c2: o.color2 });
    X.pt({ tex: 'glow', n: 1, life: [.35, .35], p: add(o.pos, [0, 1, 0]), speed: [0, 0], size: [0, R * 1.9, 1, R], alpha: [0, .5, 1, 0], cols: [o.color2, o.color] }); X.pt({ tex: 'flare', n: 1, life: [.24, .24], p: add(o.pos, [0, 1, 0]), speed: [0, 0], size: [0, R * 2, 1, R], alpha: [0, .6, 1, 0], cols: [o.color2] });
    // earth blown upwards, heavy at the bottom
    X.pt({ tex: 'puff', n: 12, life: [.8, 1.7], speed: [R * .8, R * 2.4], shape: 'disc', rad: R * .3, spread: 24, drag: 2.4, acc: [0, -R * .7, 0], size: [0, R * .3, .35, R * .75, 1, R * 1.1], alpha: [0, .85, .5, .6, 1, 0], cols: [mix(o.color, '#5a5052', .72), '#3c373c'], emis: 0, spin: 40 });
    X.pt({ tex: 'splash', n: 5, life: [.7, 1.1], p: add(o.pos, [0, R * .5, 0]), shape: 'disc', rad: R * .4, speed: [0, R * .2], size: [0, R * .9, 1, R * 1.5], alpha: [0, .95, .8, .8, 1, 0], cols: ['#5d5355', '#3a3539'], emis: 0 });
    X.pr({ d: .4, sh: 'spikes', s: [R * .7, R * .8, R * .7], c: o.color2, c2: o.color, mat: 'neon', sc: ez('expo', .1, 1), ac: POP, ry: 50 });
    X.pr({ d: .7, sh: 'wave0', s: [R, R * .9, R], c: o.color2, c2: o.color, mat: 'neon', sc: ez('expo', .1, 1.5), sy: [0, 1.3, .5, .7, 1, .05], ac: [0, 1, .5, .7, 1, 0], ry: ez('out', 0, 40) }); X.pr({ t: .05, d: .8, p: add(o.pos, [0, .25, 0]), sh: 'halo', s: [R, R * .6, R], c: hot(o.color2), c2: o.color, mat: 'neon', sc: ez('expo', .1, 2.1), ac: OUT });
    X.pt({ tex: 'spark', n: 60, life: [.4, 1.2], speed: [16, 54], spread: 70, drag: 1.5, acc: [0, -55, 0], size: [0, .65, 1, 0], alpha: POP, cols: [hot(o.color2), o.color], orient: 'vel' });
    X.li({ d: 1.4, p: add(o.pos, [0, 3, 0]), c: o.color, b: 10, range: Math.min(60, R * 3), ac: POP }); X.sh({ d: .7, amp: .9 });
  });
  fx('debris', 'Impact', 1.8, 'Chunks of rock thrown on arcs.', { count: n(16, 1, 80, 1), radius: n(8, 1, 60, .5), color: c('#4b4346', 'rock colour') }, (o, X) => { X.rocks(o.count, o.radius, o.color); X.pt({ tex: 'puff', n: 10, life: [.8, 1.7], speed: [o.radius * .5, o.radius * 1.4], spread: 75, drag: 2.4, size: [0, o.radius * .2, 1, o.radius * .7], alpha: [0, .45, 1, 0], cols: [mix(o.color, '#85797a', .5)], emis: 0, spin: 26 }); });
  fx('crystals', 'Impact', 2.6, 'Spikes of ice, stone or crystal bursting out of the ground.', { count: n(16, 3, 50, 1), radius: n(8, 1, 60, .5), height: n(8, 1, 60, .5), line: b(false, 'grow in a line forward instead of a cluster'), ...col('#58d8ff', '#e8fbff') }, (o, X) => {
    for (let i = 0; i < o.count; i++) {
      const k = i / o.count, a = i * 2.4, q = o.line ? 0 : Math.sqrt(k) * o.radius, h = o.height * X.r(.6, 1.15) * (o.line ? .5 + k * .8 : 1.1 - k * .65), w = h * X.r(.75, 1.15);
      const px = o.line ? X.r(-1, 1) * o.radius * .18 : Math.cos(a) * q, pz = o.line ? -k * o.radius * 2 : Math.sin(a) * q, lean = o.line ? 25 : 12 + k * 34;
      const r = (o.line ? [-lean, X.r(-30, 30), X.r(-15, 15)] : [Math.sin(a) * lean, X.r(0, 90), -Math.cos(a) * lean]).map(R3), gt = .04 + k * (o.line ? .3 : .16), p = add(o.pos, [px, 0, pz]);
      const sy = [0, 0, gt, 0, gt + .04, 1.18, gt + .08, .96, gt + .12, 1, .86, 1, 1, 0], S = (x, y) => [w * x, h * y, w * x].map(R3), sh = 'spike' + i % 3;
      X.pr({ p, r, sh, s: S(1, 1), c: i % 3 ? o.color : o.color2, c2: dark(o.color, .45), mat: 'glass', sy, ac: [0, 1, .9, 1, 1, .4] });
      if (i % 2 == 0) X.pr({ p, r, sh, s: S(.45, .8), c: o.color2, c2: o.color, mat: 'neon', sy, ac: [0, 1, gt + .2, .9, .85, .35, 1, 0] });
      if (i % 3 == 0) for (let m = 0; m < 2; m++) { const b = X.r(0, TAU), l = h * X.r(.25, .45); X.pr({ p: add(p, [Math.cos(b) * w * .28, 0, Math.sin(b) * w * .28]), r: [Math.sin(b) * 38, X.r(0, 90), -Math.cos(b) * 38].map(R3), sh: 'spike' + (i + m) % 3, s: [l, l, l].map(R3), c: o.color2, c2: o.color, mat: 'glass', sy: sy.map((v, j) => j % 2 || v < gt || v > .8 ? v : Math.min(.8, v + .03)), ac: [0, 1, 1, .6] }); }
    }
    const R = o.radius, M = o.line ? add(o.pos, [0, .1, -R]) : add(o.pos, [0, .1, 0]);
    X.pr({ p: M, sh: 'cracks1', s: [o.line ? R * .6 : R * 1.3, 1, R * 1.3], c: o.color, c2: dark(o.color, .4), mat: 'neon', sc: ez('out', .2, 1, 0, .12), ac: [0, 1, .4, .7, .85, .4, 1, 0] });
    if (!o.line) X.pr({ d: .7, p: M, sh: 'wave0', s: [R, R * .8, R], c: o.color2, c2: o.color, mat: 'neon', sc: ez('expo', .15, 1.6), sy: [0, 1.2, 1, .05], ac: OUT });
    for (let i = 0; i < 14; i++) { const a = X.r(0, TAU), v = X.r(.3, 1) * R * 1.3, z = X.r(.4, 1.2) * (o.height / 8) ** .5; X.pr({ t: o.line ? X.r(0, .3) * o.dur : 0, d: Math.min(o.dur, 1.5), p: o.line ? add(o.pos, [0, .3, -X.r(0, 2) * R]) : add(o.pos, [Math.cos(a) * R * .3, .3, Math.sin(a) * R * .3]), sh: 'shard', s: [z * 2, z * 1.3, z * 2].map(R3), vel: [Math.cos(a) * v, X.r(14, 34), Math.sin(a) * v].map(R3), g: 60, tum: [X.r(-600, 600), X.r(-600, 600), 0].map(R3), c: o.color2, c2: o.color, mat: 'glass', ac: [0, 1, .7, 1, 1, 0], sc: [0, 1, .8, 1, 1, 0] }); }
    X.pt({ tex: 'star', p: M, n: 40, life: [.8, o.dur * .8], speed: [2, 12], shape: 'disc', rad: R * .9, spread: 70, drag: 1.5, size: [0, 0, .2, .8, 1, 0], alpha: OUT, cols: [hot(o.color2), o.color], spin: 90 });
    X.pt({ tex: 'puff', p: M, n: 16, life: [o.dur * .4, o.dur * .9], speed: [3, 11], shape: 'disc', rad: R * .8, spread: 85, drag: 2, size: [0, R * .3, 1, R * .95], alpha: [0, .42, 1, 0], cols: [mix(o.color2, '#8fa0b8', .4), mix(o.color, '#59647a', .6)], emis: 0, spin: 20 });
    X.li({ p: add(o.pos, [0, o.height * .5, 0]), c: o.color, b: 7, range: R * 4, ac: [0, 0, .1, 1, 1, 0] });
  });
  fx('splash', 'Impact', 1.6, 'Crown of water or energy thrown up out of a surface.', { radius: n(8, 1, 60, .5), height: n(12, 1, 80, .5), ...col('#29a8ff', '#c9f6ff') }, (o, X) => {
    const R = o.radius, H = o.height, up = [0, .05, .14, .8, .32, 1.05, .55, .82, .85, .22, 1, 0], foam = mix(o.color2, '#ffffff', .55), mist = mix(o.color2, '#dfeaf2', .5), W = (x, y, m) => X.pt({ tex: 'splash', speed: [0, 0], alpha: [0, .9, .8, .9, 1, 0], cols: [mix(o.color2, o.color, .35), mix(o.color2, o.color, .15)], emis: .12, ...m });
    // the wall of water, with bursts of spray in front of and behind it
    for (let i = 0; i < 2; i++) X.pr({ t: o.dur * i * .06, d: o.dur * .86, sh: 'crown' + i, s: [R * [.95, .6][i], H * [.72, 1][i], R * [.95, .6][i]], c: mix(o.color, o.color2, i * .4), c2: dark(o.color, .45), mat: 'glass', sy: up, sx: ez('out', .45, 1.12), sz: ez('out', .45, 1.12), ac: [0, .95, .35, .8, .7, .4, 1, 0], ry: [0, i * 47, 1, i * 47 + 12] });
    W(0, 0, { n: 1, p: add(o.pos, [0, H * .72, 0]), life: [o.dur * .8, o.dur * .8], size: H * 1.75 });
    for (let i = 0; i < 7; i++) { const a = i / 7 * TAU + X.r(-.2, .2), z = H * X.r(.7, 1.1), l = o.dur * X.r(.55, .85); W(0, 0, { t: o.dur * X.r(0, .08), n: 1, p: add(o.pos, [Math.cos(a) * R * .55, z * .42, Math.sin(a) * R * .55]).map(R3), life: [l, l], speed: [R * .3, R * .45], dir: [Math.cos(a), .15, Math.sin(a)].map(R3), size: [0, z * .8, 1, z * 1.35].map(R3) }); }
    // drops, spray and mist
    X.pt({ tex: 'glow', n: 90, life: [.6, 1.4], speed: [H * 1.1, H * 2.9], shape: 'disc', rad: R * .6, spread: 28, acc: [0, -H * 3.4, 0], size: [0, R * .045, 1, R * .012], alpha: OUT, cols: [foam, o.color2], emis: .35, orient: 'vel' });
    X.pt({ tex: 'puff', n: 14, life: [.8, 1.6], speed: [H * .3, H * 1.1], shape: 'disc', rad: R * .5, spread: 40, drag: 1.6, acc: [0, -H * .4, 0], size: [0, R * .5, 1, R * 1.7], alpha: [0, .34, 1, 0], cols: [foam, mist], emis: .1, spin: 25 });
    X.pt({ p: add(o.pos, [0, R * .08, 0]), tex: 'puff', n: 24, life: [.6, 1.3], speed: [R * 1.8, R * 3], shape: 'disc', rad: R * .4, dir: [0, .04, 0], spread: 89, drag: 2.6, size: [0, R * .16, 1, R * .7], alpha: [0, .55, 1, 0], cols: [foam, mist], emis: .1, spin: 40 });
    for (let i = 0; i < 2; i++) X.pr({ t: i * .16, d: o.dur * .7, p: add(o.pos, [0, .08, 0]), sh: 'wave1', s: [R, R * [.95, .5][i], R], c: i ? o.color : o.color2, c2: dark(o.color, .3), mat: 'glass', sc: ez('out', .35, 2.3 - i * .7), sy: [0, 1, .5, .6, 1, .05], ac: [0, .75, .5, .5, 1, 0], ry: i * 80 });
    X.li({ p: add(o.pos, [0, 4, 0]), c: o.color, b: 6, range: R * 4, ac: POP });
  });
  // Magic
  fx('pillar', 'Magic', 1.2, 'Column of light.', { radius: n(3, .3, 40, .1), height: n(60, 4, 300, 1), ...col('#ffb347', '#fff2c9') }, (o, X) => {
    const H = o.height, R = o.radius, y = [0, H / 2, 0], W = [0, 0, .08, 1.4, .18, 1, .7, .85, 1, 0], low = grounded(o);
    X.pr({ sh: 'cyl', s: [R * 1.05, H, R * 1.05], off: y, c: hot(o.color), mat: 'neon', sx: W, jit: .06 });
    X.pr({ sh: 'cyl', s: [R * 2, H, R * 2], off: y, c: o.color, mat: 'force', sx: W, ac: .9 }); X.pr({ sh: 'cyl', s: [R * 3, H, R * 3], off: y, c: o.color, mat: 'force', sx: W, ac: .4 });
    for (let q = 0; q < 4; q++) X.pr({ sh: 'stream' + q % 2, s: [R * (1.3 + q * .4), H, R * (1.3 + q * .4)], off: y, c: q % 2 ? o.color2 : o.color, c2: dark(o.color, .35), mat: 'neon', sx: W, sz: W, ac: [0, 0, .1, [1, .8, .7, .5][q], .7, .6, 1, 0], ry: [0, 90 * q, 1, 90 * q + (q % 2 ? -520 : 640)] });
    X.pr({ sh: 'dome1', s: [R * 2.3, R * 1.8, R * 2.3], c: o.color, c2: dark(o.color, .4), mat: 'neon', sc: ez('out', .3, 1.2), ac: [0, .9, .6, .6, 1, 0], ry: [0, 0, 1, 260] });
    for (let i = 0; i < 3; i++) X.pr({ t: o.dur * i * .18, d: o.dur * .5, p: add(o.pos, [0, .2, 0]), sh: i % 2 ? 'halo' : 'wave0', s: [R * 2, R * 2, R * 2], c: o.color2, c2: o.color, mat: 'neon', sc: ez('expo', .4, 2.4), ac: OUT });
    if (low) X.ground([o.pos[0], 0, o.pos[2]], R * 3.4, o.color, { rocks: 6, hot: 1, dust: 1 });
    X.pt({ tex: 'spark', rate: 90, life: [.4, .9], speed: [30, 80], shape: 'disc', rad: R * 1.8, size: [0, 1, 1, 0], alpha: POP, cols: [hot(o.color2), o.color], orient: 'vel' });
    X.pt({ tex: 'flare', n: 1, p: add(o.pos, [0, R * .6, 0]), life: [o.dur, o.dur], speed: [0, 0], size: [0, 0, .1, R * 9, .7, R * 6, 1, 0], alpha: .8, cols: [hot(o.color)] });
    X.li({ p: add(o.pos, [0, 5, 0]), c: o.color, b: 10, range: 50, ac: FADE });
  });
  fx('circle', 'Magic', 2.5, 'Magic circle with rings, star and runes, drawn on the floor or standing.', { radius: n(7, 1, 80, .5), points: n(7, 3, 12, 1, 'star points'), upright: b(false), spin: n(60, -720, 720, 10, 'degrees per second'), ...col('#ffb03a', '#fff0c2') }, (o, X) => {
    const R = o.radius, r = o.upright ? [90, 0, 0] : [0, 0, 0], g = Math.min(.3, .5 / o.dur), d1 = ez('out', 0, 1, 0, g), A = { r, ac: [0, 1, .8, 1, 1, 0], d1, p: add(o.pos, [0, o.upright ? 0 : .12, 0]) }, k = o.points % 2 ? (o.points - 1) / 2 : Math.max(1, o.points / 2 - 1), star = [];
    for (let i = 0; i <= o.points * (o.points % 2 ? 1 : 2); i++) { const a = i * k / o.points * TAU + (i > o.points ? TAU / o.points : 0); star.push(R3(Math.sin(a) * R * .74), 0, R3(-Math.cos(a) * R * .74)); }
    const runes = []; for (let i = 0; i < 20; i++) { const a = i / 20 * TAU, p = []; for (let q = 0; q < 4; q++) { const m = R * [.8, .86, .92][Math.floor(X.r(0, 3))], z = a + X.r(-.08, .08); p.push(R3(Math.sin(z) * m), 0, R3(-Math.cos(z) * m)); } runes.push(p); }
    X.ln({ ...A, L: [circle(R, 48), circle(R * .76, 40)], w: R * .035, c: o.color, ry: [0, 0, 1, o.spin * o.dur], glow: .35 });
    X.ln({ ...A, L: [star, circle(R * .3, 24)], w: R * .025, c: o.color2, ry: [0, 0, 1, -o.spin * o.dur], glow: .35 });
    X.ln({ ...A, L: runes, w: R * .018, c: o.color2, ry: [0, 0, 1, o.spin * o.dur] });
    X.pt({ tex: 'spark', rate: 20, life: [.6, 1.4], speed: [2, 6], shape: 'disc', rad: R, r, size: [0, .5, 1, 0], alpha: POP, cols: [o.color2, o.color], orient: 'vel' });
    X.li({ c: o.color, b: 3, range: R * 3, ac: FADE });
  });
  fx('shield', 'Magic', 2, 'Energy barrier. Hits land on it if you add "hitAt" seconds.', { radius: n(6, 1, 60, .5), hitAt: n(0, 0, 20, .1, '0 for no hit; seconds after start'), shatter: b(false, 'break into shards at the end'), ...col('#3cd6ff', '#e4fbff') }, (o, X) => {
    const R = o.radius, sc = ez('back', 0, 1, 0, .15).concat(.92, 1, 1, 1.12), ac = [0, 0, .1, 1, .92, 1, 1, 0], L = [];
    X.pr({ sh: 'ball', s: [R * 2, R * 2, R * 2], c: o.color, mat: 'force', sc, ac: .8 });
    for (let i = 1; i < 6; i++) { const f = i / 6 * Math.PI; L.push(circle(R * Math.sin(f), 24, R3(Math.cos(f) * R))); }
    for (let i = 0; i < 6; i++) { const p = [], a = i / 6 * Math.PI; for (let m = 0; m <= 24; m++) { const f = m / 24 * TAU; p.push(R3(Math.cos(a) * Math.sin(f) * R), R3(Math.cos(f) * R), R3(Math.sin(a) * Math.sin(f) * R)); } L.push(p); }
    X.ln({ L, w: .07, c: o.color2, sc, ac: ac.map((x, i) => i % 2 ? x * .55 : x), ry: [0, 0, 1, 50 * o.dur], glow: .4 });
    for (let i = 0; i < 3; i++) X.pr({ sh: 'arcs' + i, s: [R * 1.03, R * 1.03, R * 1.03], c: i ? o.color : o.color2, c2: dark(o.color, .4), mat: 'neon', sc, ac: ac.map((x, j) => j % 2 ? x * .8 : x), r: [i * 40, 0, i * 25], ry: [0, i * 120, 1, i * 120 + (i % 2 ? -200 : 240) * o.dur] });
    X.pr({ d: Math.min(.7, o.dur), sh: 'dome0', s: [R * 1.05, R * 1.05, R * 1.05], p: grounded(o) ? [o.pos[0], .1, o.pos[2]] : o.pos, c: o.color2, c2: o.color, mat: 'neon', sy: ez('out', .05, 1, 0, .6), ac: [0, 1, .5, .6, 1, 0], ry: ez('out', 0, 160) });
    X.pt({ tex: 'glow', n: 1, life: [o.dur, o.dur], speed: [0, 0], size: R * 3, alpha: [0, 0, .1, .16, .9, .16, 1, 0], cols: [o.color] });
    X.li({ c: o.color, b: 4, range: R * 3, ac });
    if (o.hitAt > 0) { const p = add(o.pos, [0, 0, -R]); X.ln({ t: o.hitAt, d: .5, p, r: [90, 0, 0], L: [circle(1, 32)], w: .5, c: '#ffffff', sc: ez('expo', .3, R * 1.1), ac: OUT }); X.pt({ t: o.hitAt, p, tex: 'spark', n: 40, life: [.2, .6], speed: [14, 40], dir: [0, 0, -1], spread: 80, drag: 3, size: [0, 1, 1, 0], alpha: POP, cols: ['#ffffff', o.color], orient: 'vel' }); }
    if (o.shatter) for (let i = 0; i < 26; i++) { const e = X.r(-.2, 1.2), a = X.r(0, TAU), n = [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)], z = R * X.r(.1, .26); X.pr({ t: o.dur * .93, d: 1.3, p: add(o.pos, n.map(x => R3(x * R))), sh: 'shard', s: [z * 2.4, z * 1.3, z * 1.6].map(R3), r: [X.r(0, 360), X.r(0, 360), 0].map(R3), vel: [n[0] * X.r(8, 26), n[1] * 12 + X.r(4, 14), n[2] * X.r(8, 26)].map(R3), g: 46, tum: [X.r(-500, 500), X.r(-500, 500), 0].map(R3), c: o.color2, c2: o.color, mat: 'glass', ac: [0, 1, .7, .9, 1, 0], sc: [0, 1, .8, 1, 1, 0] }); }
  });
  fx('vortex', 'Magic', 2.5, 'Tornado of spinning lines and particles.', { radius: n(7, 1, 60, .5), height: n(22, 2, 150, 1), strands: n(8, 2, 16, 1), ...col('#7fe8c8', '#ffffff') }, (o, X) => {
    const R = o.radius, H = o.height, n = Math.max(3, Math.round(o.strands / 2)), G = [0, 0, .12, 1, .85, 1, 1, 0];
    for (let q = 0; q < n; q++) { const m = R * [1, .78, 1.15, .6, .9, 1.05, .7, .85][q]; X.pr({ sh: 'funnel' + q % 2, s: [m, H * X.r(.85, 1.08), m].map(R3), c: q % 3 == 1 ? o.color2 : o.color, c2: dark(o.color, X.r(.2, .6)), mat: 'neon', sy: ez('out', .1, 1, 0, .14), sc: [0, .4, .12, 1, 1, 1.15], ac: G.map((x, i) => i % 2 ? x * [.95, .8, .6, .9][q % 4] : x), ry: [0, q * 77, 1, q * 77 - (360 + 130 * (q % 3)) * o.dur], rx: [0, 0, .3, 3, .6, -3, 1, 2] }); }
    X.pr({ p: add(o.pos, [0, .2, 0]), sh: 'swirl', s: [R * 1.3, 2, R * 1.3], c: o.color2, c2: dark(o.color, .4), mat: 'neon', ac: G, ry: [0, 0, 1, -500 * o.dur] });
    X.pt({ tex: 'puff', rate: 22, life: [.8, 1.5], speed: [H * .3, H * .75], shape: 'disc', rad: R * .5, spread: 18, size: [0, R * .5, 1, R * 1.9], alpha: [0, 0, .25, .42, 1, 0], cols: [mix(o.color, '#5b6068', .55), mix(o.color, '#3c3f48', .6)], emis: 0, spin: 160 });
    X.pt({ p: add(o.pos, [0, .5, 0]), tex: 'puff', rate: 14, life: [.6, 1.1], speed: [R * .8, R * 1.8], shape: 'disc', rad: R * .4, spread: 84, drag: 2, size: [0, R * .3, 1, R * .9], alpha: [0, .4, 1, 0], cols: ['#6a675f'], emis: 0, spin: 60 });
    X.pt({ tex: 'spark', rate: 50, life: [.4, .9], speed: [H * .8, H * 1.6], shape: 'disc', rad: R * .7, spread: 14, size: [0, .55, 1, 0], alpha: POP, cols: [hot(o.color2), o.color], orient: 'vel' });
    for (let i = 0; i < 12; i++) { const mv = [], a0 = X.r(0, TAU), y0 = X.r(0, .5), z = X.r(.4, 1.4) * (R / 8) ** .5, tw = X.r(2, 3.4) * o.dur; for (let k = 0; k <= 16; k++) { const s = k / 16, y = Math.min(1, y0 + s * .5), m = R * (.3 + .85 * y ** 1.4); mv.push(s, R3(Math.cos(a0 - tw * s) * m), R3(y * H * .9), R3(Math.sin(a0 - tw * s) * m)); } X.pr({ mv, sh: 'rock' + i % 4, s: [z, z, z].map(R3), c: mix('#5b565c', '#2a282e', X.r(0, 1)), mat: 'rock', sc: G, rx: [0, 0, 1, 700], ry: [0, 0, 1, 900] }); }
    X.li({ p: add(o.pos, [0, H * .3, 0]), c: o.color, b: 4, range: R * 4, ac: FADE });
  });
  fx('blackhole', 'Magic', 4, 'Black hole with glowing disc, photon ring and infalling stars; becomes a galaxy at large sizes.', { size: n(5, .5, 60, .5), disc: n(4, 1.5, 12, .5, 'disc radius, times size'), tilt: n(16, -90, 90, 1), ...col('#ffb066', '#4a4dff') }, (o, X) => {
    const z = o.size, sc = ez('back', 0, 1, 0, .16).concat(.9, 1, 1, 0), G = z * o.disc, T = [o.tilt, 0, 8], on = [0, 0, .16, 1, .9, 1, 1, 0];
    X.pr({ sh: 'ball', s: [z * 2, z * 2, z * 2], c: '#000000', mat: 'black', sc });
    X.pr({ sh: 'ball', s: [z * 2.5, z * 2.5, z * 2.5], c: o.color, mat: 'force', sc, ac: .9 });
    for (let i = 0; i < 2; i++) X.pr({ bb: 1, sh: 'halo', s: [z * (1.13 + i * .16), z * (1.6 - i * .9), z * (1.13 + i * .16)], c: i ? o.color : hot(o.color), c2: o.color, mat: 'neon', sc, rx: 90, ac: i ? .5 : 1, jit: .02 });
    for (let i = 0; i < 4; i++) { const S = G * [.5, .72, 1, 1.25][i]; X.pr({ r: add(T, [i * 2 - 3, 0, 0]), sh: 'swirl', s: [S, z * 1.2, S], c: [hot(o.color), o.color, mix(o.color, o.color2, .5), o.color2][i], c2: i > 1 ? dark(o.color2, .4) : o.color2, mat: 'neon', sc, ac: on.map((x, j) => j % 2 ? x * [1, .9, .75, .55][i] : x), ry: [0, i * 40, 1, i * 40 + (420 - i * 80) * o.dur] }); }
    for (let i = 0; i < 3; i++) X.pr({ sh: 'arcs' + i, s: [z * 1.9, z * 1.9, z * 1.9], c: i == 1 ? o.color2 : o.color, c2: o.color2, mat: 'neon', sc, ac: on.map((x, j) => j % 2 ? x * .7 : x), r: [i * 60, 0, i * 30], ry: [0, 0, 1, (i % 2 ? -300 : 360) * o.dur] });
    for (let i = 0; i < 14; i++) { const mv = [], a0 = X.r(0, TAU), h = X.r(-.4, .6) * z, b = X.r(.35, .75), t = X.r(0, .45), s0 = z * X.r(.15, .45); for (let k = 0; k <= 12; k++) { const s = k / 12, m = G * 1.3 * (1 - s) ** .7 + z * .3; mv.push(s, R3(Math.cos(a0 + s * 4) * m), R3(h * (1 - s)), R3(Math.sin(a0 + s * 4) * m)); } X.pr({ t: t * o.dur, d: b * o.dur * .9, mv, sh: 'rock' + i % 4, s: [s0, s0, s0].map(R3), c: '#55505c', c2: o.color, mat: 'rock', sc: [0, 0, .1, 1, .8, .9, 1, .05], rx: [0, 0, 1, 500], ry: [0, 0, 1, 400] }); }
    X.pt({ r: T, d: o.dur * .85, tex: 'spark', rate: 110, life: [.8, 1.4], speed: [G * .55, G * .7], shape: 'ringin', rad: G * 1.25, size: [0, 0, .3, z * .16, 1, .05], alpha: [0, 0, .3, 1, 1, 0], cols: [o.color2, hot(o.color)], orient: 'vel' });
    X.pt({ tex: 'glow', n: 1, life: [o.dur, o.dur], speed: [0, 0], size: [0, 0, .16, z * 8, .9, z * 8, 1, 0], alpha: .14, cols: [o.color] }); X.pt({ tex: 'flare', n: 1, life: [o.dur, o.dur], speed: [0, 0], size: [0, 0, .16, z * 9, .9, z * 9, 1, 0], alpha: .2, cols: [o.color] });
    X.li({ c: o.color, b: 7, range: Math.min(60, G * 2), ac: FADE });
  });
  // Summons
  const pathLen = p => { let l = 0; for (let i = 3; i < p.length; i += 3) l += Math.hypot(p[i] - p[i - 3], p[i + 1] - p[i - 2], p[i + 2] - p[i - 1]); return l || 1; };
  const smooth = P => { // Catmull-Rom through the control points, resampled to roughly even spacing
    const o = [], N = 10, g = i => P[clamp(i, 0, P.length - 1)]; for (let i = 0; i < P.length - 1; i++) for (let q = 0; q < N; q++) { const t = q / N; o.push(...[0, 1, 2].map(a => { const [w, x, y, z] = [g(i - 1)[a], g(i)[a], g(i + 1)[a], g(i + 2)[a]]; return .5 * (2 * x + (y - w) * t + (2 * w - 5 * x + 4 * y - z) * t * t + (3 * x - w - 3 * y + z) * t ** 3); })); } o.push(...P[P.length - 1]);
    const len = pathLen(o), M = 40, out = o.slice(0, 3); let acc = 0, nx = len / M; for (let i = 3; i < o.length; i += 3) { const d = Math.hypot(o[i] - o[i - 3], o[i + 1] - o[i - 2], o[i + 2] - o[i - 1]); while (d > 0 && acc + d >= nx - 1e-6 && out.length < (M + 1) * 3) { const k = (nx - acc) / d; for (let a = 0; a < 3; a++) out.push(o[i - 3 + a] + (o[i + a] - o[i - 3 + a]) * k); nx += len / M; } acc += d; } return out.map(R3);
  };
  const BODY = {
    whale(S) { // points are [along body 0..1, up, side]
      const r = s => S * (s < .32 ? .16 + .84 * Math.sin(clamp(s / .32) * Math.PI / 2) ** .7 : Math.max(.07, Math.cos((s - .32) / .68 * Math.PI / 2) ** 1.1)), main = [], fine = [], fins = [];
      for (let i = 0; i < 12; i++) { const a = i / 12 * TAU, p = []; for (let q = 0; q <= 18; q++) { const s = q / 18 * .95; p.push(R3(s), R3(r(s) * Math.sin(a) * (Math.sin(a) < 0 ? .8 : .9)), R3(r(s) * Math.cos(a) * .92)); } (i % 3 ? fine : main).push(p); }
      for (let i = 0; i < 6; i++) { const p = [], z = (i / 5 - .5) * 1.1; for (let q = 0; q <= 9; q++) { const s = q / 9 * .42; p.push(R3(s), R3(-r(s) * .8 * Math.sqrt(Math.max(0, 1 - z * z * .8))), R3(z * r(s) * .9)); } fine.push(p); }
      for (const s of [.08, .2, .34, .5, .66, .8]) { const p = []; for (let q = 0; q <= 14; q++) { const a = q / 14 * TAU; p.push(s, R3(r(s) * Math.sin(a) * (Math.sin(a) < 0 ? .8 : .9)), R3(r(s) * Math.cos(a) * .92)); } fine.push(p); }
      for (const g of [1, -1]) { fins.push([.3, -.35, .8 * g, .36, -.6, 1.5 * g, .45, -.75, 2.2 * g, .52, -.75, 2.3 * g, .47, -.6, 1.6 * g, .4, -.4, .75 * g].map((q, i) => i % 3 ? q * S : q)); fins.push([.9, 0, 0, .95, .12, .7 * g, 1.04, .2, 1.5 * g, 1.08, .2, 1.6 * g, 1.02, .1, .8 * g, .99, .05, 0].map((q, i) => i % 3 ? q * S : q)); }
      fins.push([.64, .55, 0, .7, .85, 0, .74, .4, 0].map((q, i) => i % 3 ? q * S : q));
      return { long: 6.2 * S, main, fine, fins, eyes: [[.17, -.12 * S, .76 * S], [.17, -.12 * S, -.76 * S]] };
    },
    phoenix(S) {
      const main = [], fine = [], fins = [], q = (p, m) => p.map((x, i) => R3(i % 3 ? x * S : x));
      for (let i = 0; i < 8; i++) { const a = i / 8 * TAU, p = []; for (let m = 0; m <= 10; m++) { const s = m / 10, r = .5 * Math.sin(clamp(s * 1.05 + .06) * Math.PI) ** .8 * (s < .22 ? .62 : 1); p.push(s, r * Math.sin(a), r * Math.cos(a)); } main.push(q(p)); }
      main.push(q([-.14, -.12, 0, -.02, .1, 0, .06, .28, 0])); for (let i = 0; i < 4; i++) fine.push(q([.02, .25, 0, .12 + i * .04, .6 + i * .12, 0, .26 + i * .08, .7 + i * .1, (i % 2 ? .1 : -.1)]));
      for (const g of [1, -1]) { fins.push(q([.24, .2, .3 * g, .1, .75, 1.3 * g, .14, .9, 2.4 * g, .34, .7, 3.6 * g])); for (let i = 0; i < 13; i++) { const k = i / 12, z = .4 + 3.2 * k, s0 = .2 - .1 * Math.sin(k * 3), y = .3 + .55 * Math.sin(k * 2.4), l = .45 + .55 * Math.sin(k * 2.6 + .3); (i % 2 ? fins : fine).push(q([s0, y, z * g, s0 + l * .5, y - .12, (z + .22 * k) * g, s0 + l, y - .35, (z + .55 * k) * g])); } }
      for (let i = 0; i < 7; i++) { const z = (i - 3) * .16; fins.push(q([.92, 0, z * .3, 1.3, -.1, z * 1.6, 1.75, .05, z * 3, 2.15 - Math.abs(z) * .6, .25, z * 4])); }
      return { long: 2.4 * S, main, fine, fins, flap: 1, eyes: [[.05, .16 * S, .2 * S], [.05, .16 * S, -.2 * S]] };
    },
    dragon(S) {
      const r = s => S * .5 * (s < .1 ? .75 : 1 - (s - .1) ** 1.6 * .95), main = [], fine = [], fins = [], q = p => p.map((x, i) => R3(i % 3 ? x * S : x));
      for (let i = 0; i < 6; i++) { const a = i / 6 * TAU, p = []; for (let m = 0; m <= 34; m++) { const s = .06 + m / 34 * .94; p.push(R3(s), R3(r(s) * Math.sin(a)), R3(r(s) * Math.cos(a))); } main.push(p); }
      for (let m = 0; m < 20; m++) { const s = .08 + m / 20 * .88, p = []; for (let i = 0; i <= 8; i++) { const a = i / 8 * TAU; p.push(R3(s), R3(r(s) * Math.sin(a)), R3(r(s) * Math.cos(a))); } fine.push(p); fins.push([s, r(s), 0, s + .012, r(s) * 2, 0, s + .03, r(s), 0].map(R3)); }
      for (const g of [1, -1]) { fins.push(q([.05, .45, .3 * g, .1, 1, .55 * g, .17, 1.3, .7 * g])); fins.push(q([.0, .05, .22 * g, .05, .6, .5 * g, .14, .4, 1.4 * g])); main.push(q([-.07, .1, .12 * g, .0, .32, .3 * g, .07, .42, .42 * g])); main.push(q([-.05, -.35, .1 * g, .01, -.32, .28 * g, .07, -.3, .4 * g])); }
      return { long: 15 * S, main, fine, fins, wave: .9 * S, eyes: [[.03, .3 * S, .36 * S], [.03, .3 * S, -.36 * S]] };
    },
  };
  fx('creature', 'Summon', 3, 'Giant creature drawn in light that swims or flies along a path of points.', { kind: e('whale', ['whale', 'phoenix', 'dragon']), size: n(5, .5, 40, .5, 'body radius'), path: j([[-26, -8, -26], [-12, 14, -26], [12, 14, -26], [26, -8, -26]], 'points the head passes through, in order'), linger: n(0, 0, .9, .05, 'share of the time it holds at the middle'), ...col('#1f7bff', '#b9f1ff') }, (o, X) => {
    const B = BODY[o.kind](o.size), pts = smooth(o.path), len = pathLen(pts), bl = B.long / len, tail = o.kind == 'phoenix' ? 2.2 : 1.1;
    const u = o.linger ? [0, 0, (1 - o.linger) / 2, .5 + bl * .5, (1 + o.linger) / 2, .56 + bl * .5, 1, 1 + bl * tail] : [0, 0, 1, 1 + bl * tail];
    const sp = { path: pts, u, len: R3(bl) }; if (B.flap) sp.flap = 1; if (B.wave) sp.wave = R3(B.wave);
    const m = { sp, abs: 1, p: [0, 0, 0] }, w = o.size * .055, F = [0, 0, .06, 1, .92, 1, 1, 0];
    X.ln({ ...m, L: B.main, w: w * (o.kind == 'phoenix' ? 1 : 1.5), c: o.kind == 'phoenix' ? o.color2 : hot(o.color2), ac: F, glow: .5 });
    X.ln({ ...m, L: B.fine, w, c: o.color, ac: F, glow: .4 });
    X.ln({ ...m, emis: o.kind == 'phoenix' ? .25 : 1, L: B.fins, w: w * (o.kind == 'phoenix' ? 6 : 2), wp: o.kind == 'phoenix' ? 'taper' : 'flat', c: o.kind == 'phoenix' ? o.color : o.color2, ac: F, glow: .3 });
    if (o.kind == 'phoenix') X.ln({ ...m, L: B.fins, w: w * 1.2, wp: 'taper', c: o.color2, ac: F });
    X.ln({ ...m, L: B.eyes.map(q => [q[0] - .012, q[1], q[2], q[0], q[1], q[2], q[0] + .012, q[1], q[2]].map(R3)), w: o.size * .16, c: '#ffffff', ac: F, glow: .5 });
    const mv = []; for (let i = 0; i <= 12; i++) { const k = clamp(curve(u, i / 12) - bl * .4, 0, 1) * (pts.length / 3 - 1), a = Math.floor(k) * 3, f = k % 1; mv.push(R3(i / 12), ...[0, 1, 2].map(z => R3(pts[a + z] + ((pts[a + 3 + z] ?? pts[a + z]) - pts[a + z]) * f))); }
    X.pt({ abs: 1, p: [0, 0, 0], mv, tex: 'glow', rate: 50, life: [.6, 1.4], speed: [1, 5], shape: 'sphere', rad: o.size, acc: [0, o.kind == 'phoenix' ? 5 : -4, 0], size: [0, o.size * .14, 1, 0], alpha: [0, 0, .2, .6, 1, 0], cols: [o.color2, o.color], spin: 60 });
    X.li({ abs: 1, p: [0, 0, 0], mv, c: o.color, b: 7, range: Math.min(60, o.size * 8), ac: FADE });
  });
  fx('drawing', 'Summon', 3, 'Any line art you describe: a constellation, a sigil, a skull, a weapon. Lines draw themselves on.', { lines: j([[[-1, 0, 0], [0, 1, 0], [1, 0, 0], [0, -1, 0], [-1, 0, 0]]], 'list of polylines; each is a list of [x,y,z] in about -1..1'), size: n(6, .2, 80, .5), width: n(.25, .02, 5, .01), drawTime: n(.35, .01, 1, .01, 'share of the life spent drawing'), face: b(false, 'always face the camera'), spin: n(0, -360, 360, 5, 'degrees per second'), stars: b(true, 'bright star at each corner'), ...col('#7fd8ff', '#ffffff') }, (o, X) => {
    const L = o.lines.map(l => l.flat().map(x => R3(x * o.size)));
    X.ln({ L, bb: o.face ? 1 : 0, w: o.width, c: o.color, d1: ez('inout', 0, 1, 0, o.drawTime), ac: [0, 1, .85, 1, 1, 0], ry: [0, 0, 1, o.spin * o.dur], glow: .5 });
    if (o.stars && !o.face && !o.spin) for (const p of o.lines.flat().slice(0, 24)) X.pt({ t: X.r(0, o.drawTime) * o.dur, p: add(o.pos, p.map(x => x * o.size)), tex: 'star', n: 1, life: [o.dur * .6, o.dur * .65], speed: [0, 0], size: [0, 0, .08, o.width * 9, .2, o.width * 5, 1, 0], alpha: 1, cols: [o.color2], abs: o.abs });
    X.li({ c: o.color, b: 3, range: Math.min(60, o.size * 3), ac: FADE });
  });
  fx('moon', 'Summon', 5, 'Moon or sun hanging in the scene.', { size: n(16, 1, 200, 1), rise: n(0, -80, 80, 1, 'studs it climbs'), ...col('#ffd9b0', '#ff9a62') }, (o, X) => {
    const mv = [0, 0, 0, 0, 1, 0, o.rise, 0], ac = [0, 0, .15, 1, .88, 1, 1, 0];
    X.pr({ mv, sh: 'ball', s: [o.size, o.size, o.size], c: mix(o.color, '#000000', .38), mat: 'neon', ac });
    X.pt({ tex: 'glow', n: 1, life: [o.dur, o.dur], speed: [Math.abs(o.rise) / o.dur, Math.abs(o.rise) / o.dur], dir: [0, Math.sign(o.rise) || 1, 0], size: o.size * 3.4, alpha: ac.map((x, i) => i % 2 ? x * .4 : x), cols: [o.color2] });
  });
  // Particles
  const P = { tex: e('spark', TEX), size: n(1, .05, 40, .05), size2: n(0, 0, 40, .05, 'size at the end'), speed: n(16, 0, 200, 1), life: n(1, .05, 8, .05), spread: n(180, 0, 180, 5, '180 is every direction'), gravity: n(0, -120, 120, 1, 'studs/s², negative falls'), drag: n(2, 0, 10, .1), area: n(0, 0, 120, .5, 'spawn radius'), glow: n(1, 0, 1, .05, '0 is solid, 1 adds light'), dir: v([0, 1, 0], 'direction'), ...col('#ffd36b', '#ff5a1f') };
  // Plain "flame" and "smoke" play the baked fire and smoke sheets, which are bigger inside their frames
  const part = (o, X, m) => { const fl = o.tex == 'flame', sm = o.tex == 'smoke', k = fl ? 1.7 : sm ? 1.4 : 1, a = fl ? .75 : sm ? .7 : 1; X.pt({ tex: fl ? 'blaze' : sm ? 'puff' : o.tex, life: [o.life * .6, o.life], speed: [o.speed * .5, o.speed], spread: o.spread, dir: o.dir, acc: [0, o.gravity, 0], drag: o.drag, shape: o.area ? 'disc' : 'point', rad: o.area, size: [0, o.size * (fl ? 1 : k), ...(fl ? [.4, o.size * k] : []), 1, o.size2 * k].map(R3), alpha: fl || sm ? [0, 0, .15, a, .6, a * .8, 1, 0] : [0, 1, .6, .9, 1, 0], cols: fl ? [o.color, o.color2, dark(o.color2, .5)] : [o.color, o.color2], emis: fl ? o.glow * .55 : sm ? o.glow * .3 : o.glow, orient: o.tex == 'spark' || fl ? 'vel' : 'cam', spin: o.tex == 'spark' || fl ? 0 : 120, ...m }); };
  fx('burst', 'Particles', 1.2, 'One-shot particle burst. The general-purpose building block.', { count: n(40, 1, 400, 1), ...P }, (o, X) => part(o, X, { n: o.count }));
  fx('stream', 'Particles', 2, 'Continuous particles: embers, petals, snow, sparks from a hand.', { rate: n(40, 1, 300, 1), ...P }, (o, X) => part(o, X, { rate: o.rate }));
  fx('rain', 'Particles', 4, 'Falling glyphs or streaks filling the background: code rain, snow, ash.', { area: n(60, 5, 200, 1), height: n(50, 5, 150, 1), tex: e('glyph', TEX), rate: n(140, 10, 300, 1), size: n(1.4, .1, 10, .1), speed: n(24, 1, 120, 1), ...col('#2dff7a', '#0b8f3f') }, (o, X) => X.pt({ p: add(o.pos, [0, o.height, 0]), tex: o.tex, rate: o.rate, life: [o.height / o.speed * .7, o.height / o.speed], speed: [o.speed * .8, o.speed * 1.2], dir: [0, -1, 0], spread: 0, shape: 'disc', rad: o.area, size: o.size, alpha: [0, 0, .1, 1, .8, .7, 1, 0], cols: [o.color, o.color2] }));
  fx('grid', 'Particles', 4, 'Glowing circuit lines running across the floor.', { radius: n(50, 5, 200, 1), lines: n(16, 3, 40, 1), ...col('#22ff77', '#d5ffe5') }, (o, X) => {
    const L = []; for (let i = 0; i < o.lines; i++) { const a = i / o.lines * TAU, p = []; let q = 3, z = a; while (q < o.radius) { p.push(R3(Math.cos(z) * q), .1, R3(Math.sin(z) * q)); q += o.radius * X.r(.06, .16); if (X.r(0, 1) < .5) { z += X.r(-.14, .14); p.push(R3(Math.cos(z) * q), .1, R3(Math.sin(z) * q)); } } if (p.length > 3) L.push(p); }
    X.ln({ L, w: .28, c: o.color, d1: ez('out', 0, 1, 0, .25), ac: [0, .9, .85, .9, 1, 0], glow: .35, flat: 1 });
    for (let i = 0; i < 3; i++) X.ln({ t: o.dur * i * .27, d: o.dur * .35, L, w: .5, wp: 'head', c: o.color2, d1: ez('linear', 0, 1), d0: ez('linear', -.15, .85), glow: .5, flat: 1 });
  });
  // Screen and world
  fx('world', 'Scene', 4, 'Swaps the whole world for a coloured void with stars and a mirror floor, then swaps back.', { sky: c('#07051c'), horizon: c('#3f2bd0'), floor: c('#05040d'), stars: n(1, 0, 3, .1), fade: n(.25, .01, 3, .01, 'seconds to blend in and out') }, (o, X) => X.wd({ top: o.sky, hor: o.horizon, gr: o.floor, stars: o.stars, ac: [0, 0, Math.min(.49, o.fade / o.dur), 1, 1 - Math.min(.49, o.fade / o.dur), 1, 1, 0] }));
  fx('flash', 'Scene', .3, 'Full-screen colour flash. Keep below strength 0.8 for photosensitive players.', { color: c('#ffffff'), strength: n(.6, 0, 1, .05) }, (o, X) => X.sc({ m: 'flash', c: o.color, ac: [0, o.strength, 1, 0] }));
  fx('impact', 'Scene', .14, 'Black and white impact frame. Use one, right on the hit.', { invert: b(false, 'dark on light') }, (o, X) => X.sc({ m: 'bw', inv: o.invert ? 1 : 0, ac: 1 }));
  fx('grade', 'Scene', 2, 'Tints and adjusts the picture.', { tint: c('#ffd9c0'), contrast: n(.15, -1, 1, .05), saturation: n(.1, -1, 1, .05) }, (o, X) => X.sc({ m: 'grade', c: o.tint, con: o.contrast, sat: o.saturation, ac: FADE }));
  fx('fade', 'Scene', .8, 'Fade to a colour and back.', { color: c('#000000') }, (o, X) => X.sc({ m: 'flash', c: o.color, ac: [0, 0, .4, 1, .6, 1, 1, 0] }));
  fx('bars', 'Scene', 4, 'Cinema bars.', { size: n(.11, .02, .3, .01) }, (o, X) => X.sc({ m: 'bars', size: o.size, ac: [0, 0, .08, 1, .92, 1, 1, 0] }));
  fx('title', 'Scene', 1.8, 'Move name or subtitle on screen.', { text: s('Leviathan'), color: c('#ffffff'), low: b(true, 'bottom of the screen'), style: e('plain', ['plain', 'impact', 'ko'], 'impact and ko slam in big at the centre') }, (o, X) => X.sc({ m: 'text', text: o.text, c: o.color, low: o.low && o.style == 'plain' ? 1 : 0, st: o.style == 'plain' ? undefined : o.style, sc: o.style == 'plain' ? undefined : [0, 3, .07, .92, .11, 1.08, .16, 1, 1, 1.06], ac: o.style == 'plain' ? FADE : [0, 0, .04, 1, .86, 1, 1, 0] }));
  fx('shake', 'Scene', .6, 'Camera shake.', { amount: n(.8, .05, 5, .05) }, (o, X) => X.sh({ amp: o.amount }));
  fx('light', 'Scene', 1, 'A moving light.', { color: c('#ffd36b'), brightness: n(5, 0, 20, .5), range: n(30, 1, 60, 1) }, (o, X) => X.li({ c: o.color, b: o.brightness, range: o.range, ac: FADE }));
  fx('sound', 'Sound', 1, 'A sound effect: a ready-made one, your own file, or one described to AI.', { kind: e('explosion', [...Sfx.NAMES, 'custom', 'file']), volume: n(.8, 0, 3, .05), pitch: n(1, .25, 4, .05), recipe: { k: 'x', h: 'only for kind custom' }, file: s('', 'imported file name'), soundId: s('', 'Roblox sound id, if you have one') }, (o, X) => X.sn({ id: String(o.soundId).replace(/\D/g, ''), v: o.volume, sp: o.pitch, key: Sfx.key(o) }));
  // Anime and fighting game extras
  fx('afterimage', 'Movement', .9, 'Glowing copies of a character left behind along its motion. Set "at" to that character, such as "A.HumanoidRootPart".', { count: n(4, 1, 8, 1), drift: v([0, 0, 1.6], 'extra studs between copies, behind the character'), ...col('#7c5cff', '#c9b8ff') }, (o, X, scene, anim) => {
    const a = scene.actors.find(q => q.id == (o.at || 'A').split('.')[0]) || scene.actors[0], q = new THREE.Vector3(), r = new THREE.Quaternion(), z = new THREE.Vector3(), eu = new THREE.Euler(), back = new THREE.Vector3(...o.drift).applyAxisAngle(new THREE.Vector3(0, 1, 0), a.yaw * D);
    for (let i = 0; i < o.count; i++) { const t = o.dur * .5 * i / o.count, w = Rig.fk(a, anim[a.id], o.t + t); for (const n in w) { if (/RootPart|Hand|Foot/.test(n) || !RIGS[a.rig][n]) continue; w[n].decompose(q, r, z); eu.setFromQuaternion(r, 'XYZ'); const sz = Rig.table(a)[n][1]; X.pr({ abs: 1, t, d: o.dur - t, sh: n == 'Head' ? 'ball' : 'box', s: (n == 'Head' && !a.model ? [1.25, 1.25, 1.25].map(k => k * (a.scale || 1)) : sz).map(k => R3(k * 1.03)), p: [q.x + back.x * (o.count - i), q.y + back.y * (o.count - i), q.z + back.z * (o.count - i)].map(R3), r: [eu.x, eu.y, eu.z].map(k => R3(k / D)), c: mix(o.color, o.color2, i / o.count), mat: 'neon', ac: [0, .34 + .1 * i / o.count, .3, .28, 1, 0] }); } }
  });
  fx('dribble', 'Movement', 1.8, 'A ball dribbled in a zigzag from pos to "to", with trail, bounce rings and sparks.', { to: v([0, 0, -16], 'where it ends'), size: n(1.5, .3, 10, .1), bounces: n(5, 1, 14, 1), height: n(3, .5, 20, .5), weave: n(3.5, 0, 15, .5, 'how far it swings to each side'), ...col('#ff8a2b', '#fff0c2') }, (o, X) => {
    const M = o.bounces * 8, d = o.to.map((k, i) => k - o.pos[i]), L = Math.hypot(d[0], d[2]) || 1, sx = -d[2] / L, sz = d[0] / L, mv = [], path = [], at = k => { const w = Math.sin(k * o.bounces * Math.PI) * o.weave * (Math.floor(k * o.bounces * .999) % 2 ? 1 : 1), h = Math.abs(Math.sin(k * o.bounces * Math.PI)); return [d[0] * k + sx * w, o.size / 2 + h * o.height + d[1] * k, d[2] * k + sz * w].map(R3); };
    for (let i = 0; i <= M; i++) { const q = at(i / M); mv.push(R3(i / M), ...q); path.push(...q); }
    X.pr({ mv, sh: 'ball', s: [o.size, o.size, o.size], c: o.color, mat: 'neon', sc: [0, .3, .05, 1, .95, 1, 1, 0] }); X.pr({ mv, sh: 'ball', s: [o.size, o.size, o.size], c: o.color2, mat: 'neon', sc: 1.5, ac: .2 });
    X.ln({ mv, L: [circle(o.size * .52, 20), circle(o.size * .52, 20).map((k, i, a) => i % 3 == 1 ? a[i + 1] : i % 3 == 2 ? 0 : k)], w: o.size * .1, c: '#241008', emis: 0, rx: [0, 0, 1, 900], ry: 40 });
    X.ln({ L: [path], w: o.size * .7, wp: 'head', c: o.color, d1: [0, 0, 1, 1], d0: [0, -.28, 1, .72], ac: .8, glow: .5 }); X.ln({ L: [path], w: o.size * .22, wp: 'head', c: o.color2, d1: [0, 0, 1, 1], d0: [0, -.2, 1, .8] });
    X.pt({ mv, tex: 'spark', rate: 60, life: [.2, .5], speed: [2, 7], spread: 180, size: [0, .5, 1, 0], alpha: POP, cols: [o.color2, o.color], orient: 'vel' });
    for (let i = 0; i <= o.bounces; i++) { const q = at(i / o.bounces), p = [o.pos[0] + q[0], o.pos[1] + .12, o.pos[2] + q[2]].map(R3), t = o.dur * i / o.bounces * .985; X.ln({ t, d: .4, p, L: [circle(1, 28)], w: o.size * .22, c: o.color2, sc: ez('out', .4, o.size * 2.4), ac: POP, flat: 1, glow: .4 }); X.pt({ t, d: .1, p, tex: 'spark', n: 12, life: [.2, .45], speed: [6, 14], spread: 70, acc: [0, -30, 0], size: [0, .5, 1, 0], alpha: POP, cols: [o.color2, o.color], orient: 'vel' }); }
    X.li({ mv, c: o.color, b: 4, range: 16, ac: FADE });
  });
  fx('telegraph', 'Impact', 1.4, 'Warning zone on the floor before an attack lands. The fill reaches the edge when the time is up.', { kind: e('circle', ['circle', 'line', 'cone', 'zones', 'cross']), size: n(9, 1, 80, .5, 'radius, or half the length for line and cone'), damage: n(1, 0, 10, .1, 'boss fights: hit strength when the zone fills'), ...col('#ff2a3d', '#ffb0a0') }, (o, X) => {
    const AC = [0, 0, .08, .95, .85, 1, 1, 0], fill = [0, .3, .9, .42, 1, 0], P = p => add(o.pos, p), z = o.size, disc = (p, r) => { X.pr({ p: P([p[0], .08, p[2]]), sh: 'cyl', s: [r * 2, .06, r * 2], c: o.color, mat: 'neon', sx: ez('linear', .05, 1, 0, .92), ac: fill }); X.ln({ p: P([p[0], .16, p[2]]), L: [circle(r, 48), circle(r * .93, 48)], w: .3, c: o.color2, ac: AC, flat: 1, glow: .8 }); X.ln({ p: P([p[0], .15, p[2]]), L: [circle(r * .55, 36)], w: .22, c: o.color, ac: AC, flat: 1 }); };
    const lane = (yaw, len, w) => { const h = w / 2, r = [0, yaw, 0]; X.ln({ p: P([0, .1, 0]), r, L: [[0, 0, 0, 0, 0, -len]], w, c: o.color, d1: ez('linear', .02, 1, 0, .92), ac: fill, flat: 1 }); X.ln({ p: P([0, .16, 0]), r, L: [[-h, 0, 0, -h, 0, -len, h, 0, -len, h, 0, 0, -h, 0, 0]], w: .3, c: o.color2, ac: AC, flat: 1, glow: .8 }); const ch = []; for (let q = 1; q < 6; q++) { const y = -len * q / 6; ch.push([-h * .5, 0, y + h * .5, 0, 0, y, h * .5, 0, y + h * .5]); } X.ln({ p: P([0, .15, 0]), r, L: ch, w: .4, c: o.color2, ac: AC, flat: 1 }); };
    if (o.kind == 'circle') disc([0, 0, 0], z); if (o.kind == 'line') lane(0, z * 2, z * .55); if (o.kind == 'cross') for (let i = 0; i < 4; i++) lane(i * 90, z, z * .35);
    if (o.kind == 'zones') [[0, 0, 0], [-1.1, 0, .7], [1.1, 0, .7], [0, 0, -1.3]].forEach(p => disc(p.map(k => k * z * .7), z * .42));
    if (o.kind == 'cone') { const l = z * 2, h = l * .5; const rays = []; for (let i = 0; i < 11; i++) { const x = (i - 5) / 5.5 * h; rays.push([0, 1, 2, 3, 4, 5].flatMap(q => [x * q / 5, 0, -l * q / 5].map(R3))); } X.ln({ p: P([0, .1, 0]), L: rays, w: h * .17, wp: 'head', c: o.color, d1: ez('linear', .05, 1, 0, .92), ac: fill.map((k, i) => i % 2 ? Math.min(1, k * 1.5) : k), flat: 1 }); X.ln({ p: P([0, .16, 0]), L: [[0, 0, 0, -h, 0, -l, h, 0, -l, 0, 0, 0]], w: .3, c: o.color2, ac: AC, flat: 1, glow: .8 }); }
    X.li({ p: P([0, 2, 0]), c: o.color, b: 3, range: z * 3, ac: AC });
  });
  fx('speedlines', 'Scene', .5, 'Anime speed lines rushing in from the edges of the screen.', { count: n(46, 8, 90, 1), hole: n(.5, .1, .95, .05, 'size of the clear middle'), color: c('#ffffff') }, (o, X) => X.sc({ m: 'lines', n: o.count, hole: o.hole, c: o.color, ac: [0, 0, .1, 1, .8, .9, 1, 0] }));

  // ------------------------------------------------------------------ characters
  // Bones only some imported bodies have, and what each hangs on
  const EXTRA = { Jaw: 'Head', RightWing: 'UpperTorso', LeftWing: 'UpperTorso', Tail1: 'LowerTorso', Tail2: 'Tail1', Tail3: 'Tail2' };
  const J = ['LowerTorso', 'UpperTorso', 'Head', 'RightUpperArm', 'RightLowerArm', 'RightHand', 'LeftUpperArm', 'LeftLowerArm', 'LeftHand', 'RightUpperLeg', 'RightLowerLeg', 'RightFoot', 'LeftUpperLeg', 'LeftLowerLeg', 'LeftFoot'];
  // part: [parent, size, joint in parent space, joint in own space, joint name, colour slot]
  const R15 = { HumanoidRootPart: [null, [2, 2, 1]], LowerTorso: ['HumanoidRootPart', [2, .4, 1], [0, -.8, 0], [0, 0, 0], 'Root', 'torso'], UpperTorso: ['LowerTorso', [2, 1.6, 1], [0, .2, 0], [0, -.8, 0], 'Waist', 'torso'], Head: ['UpperTorso', [1.2, 1.2, 1.2], [0, .8, 0], [0, -.6, 0], 'Neck', 'skin'] };
  const R6 = { HumanoidRootPart: [null, [2, 2, 1]], Torso: ['HumanoidRootPart', [2, 2, 1], [0, 0, 0], [0, 0, 0], 'RootJoint', 'torso'], Head: ['Torso', [2, 1, 1], [0, 1, 0], [0, -.5, 0], 'Neck', 'skin'] };
  for (const [g, S] of [[1, 'Right'], [-1, 'Left']]) {
    R15[S + 'UpperArm'] = ['UpperTorso', [1, 1, 1], [g, .4, 0], [-.5 * g, .1, 0], S + 'Shoulder', 'arms']; R15[S + 'LowerArm'] = [S + 'UpperArm', [1, .8, 1], [0, -.5, 0], [0, .4, 0], S + 'Elbow', 'arms']; R15[S + 'Hand'] = [S + 'LowerArm', [1, .3, 1], [0, -.4, 0], [0, .15, 0], S + 'Wrist', 'hands'];
    R15[S + 'UpperLeg'] = ['LowerTorso', [1, .9, 1], [.5 * g, -.2, 0], [0, .45, 0], S + 'Hip', 'legs']; R15[S + 'LowerLeg'] = [S + 'UpperLeg', [1, .8, 1], [0, -.45, 0], [0, .4, 0], S + 'Knee', 'legs']; R15[S + 'Foot'] = [S + 'LowerLeg', [1, .3, 1], [0, -.4, 0], [0, .15, 0], S + 'Ankle', 'shoes'];
    R6[S + ' Arm'] = ['Torso', [1, 2, 1], [g, .5, 0], [-.5 * g, .5, 0], S + ' Shoulder', 'arms']; R6[S + ' Leg'] = ['Torso', [1, 2, 1], [g, -1, 0], [.5 * g, 1, 0], S + ' Hip', 'legs'];
  }
  const RIGS = { R15, R6 };
  // Built-in joint rotations of a real R6 rig, as degrees (rows of C0's rotation come from these).
  const R6ROT = { RootJoint: [-90, 0, 180], Neck: [-90, 0, 180], 'Right Shoulder': [0, 90, 0], 'Right Hip': [0, 90, 0], 'Left Shoulder': [0, -90, 0], 'Left Hip': [0, -90, 0] };
  const R6PART = { LowerTorso: ['Torso', 0], UpperTorso: ['Torso', 0], Head: ['Head', 0], RightUpperArm: ['Right Arm', .5], RightLowerArm: ['Right Arm', -.4], RightHand: ['Right Arm', -1], LeftUpperArm: ['Left Arm', .5], LeftLowerArm: ['Left Arm', -.4], LeftHand: ['Left Arm', -1], RightUpperLeg: ['Right Leg', .5], RightLowerLeg: ['Right Leg', -.4], RightFoot: ['Right Leg', -.9], LeftUpperLeg: ['Left Leg', .5], LeftLowerLeg: ['Left Leg', -.4], LeftFoot: ['Left Leg', -.9], HumanoidRootPart: ['HumanoidRootPart', 0] };

  // Pose shorthand: T torso, W waist, H head, RA/LA upper arm, RE/LE elbow, RL/LL upper leg, RK/LK knee, RF/LF foot, Rh/Lh hand, root offset
  const SH = { T: 'LowerTorso', W: 'UpperTorso', H: 'Head', RA: 'RightUpperArm', RE: 'RightLowerArm', Rh: 'RightHand', LA: 'LeftUpperArm', LE: 'LeftLowerArm', Lh: 'LeftHand', RL: 'RightUpperLeg', RK: 'RightLowerLeg', RF: 'RightFoot', LL: 'LeftUpperLeg', LK: 'LeftLowerLeg', LF: 'LeftFoot', root: 'root' };
  const pose = q => { const o = { root: [0, 0, 0] }; J.forEach(k => o[k] = [0, 0, 0]); for (const k in q) o[SH[k]] = q[k]; return o; };
  const POSES = {
    idle: pose({ T: [0, 5, 0], W: [1, -3, 0], H: [2, -2, 0], RA: [-3, 0, 8], LA: [3, 0, -8], RE: [16, 0, 0], LE: [12, 0, 0], RL: [-5, 0, 5], RK: [-4, 0, 0], LL: [7, 0, -4], LK: [-8, 0, 0] }),
    stance: pose({ root: [0, -.35, 0], T: [0, -24, 0], W: [-12, -8, 0], H: [6, 30, 0], RA: [38, 16, 8], RE: [112, 0, 0], LA: [60, -10, -6], LE: [86, 0, 0], RL: [-24, 0, 8], RK: [-32, 0, 0], RF: [20, 0, 0], LL: [28, 0, -8], LK: [-38, 0, 0], LF: [12, 0, 0] }),
    charge: pose({ root: [0, -.55, 0], W: [-14, 38, 0], H: [6, -34, 0], RA: [-20, 0, 32], RE: [95, 0, 0], LA: [30, 30, -10], LE: [95, 0, 0], RL: [-26, 0, 12], RK: [-40, 0, 0], RF: [30, 0, 0], LL: [38, 0, -10], LK: [-55, 0, 0], LF: [18, 0, 0] }),
    blast: pose({ root: [0, -.45, -.4], W: [-12, -8, 0], H: [8, 4, 0], RA: [98, -12, 0], RE: [4, 0, 0], Rh: [40, 0, 0], LA: [98, 12, 0], LE: [4, 0, 0], Lh: [40, 0, 0], RL: [-34, 0, 8], RK: [-14, 0, 0], RF: [22, 0, 0], LL: [42, 0, -8], LK: [-46, 0, 0] }),
    raise: pose({ W: [10, 0, 0], H: [22, 0, 0], RA: [172, 0, 10], RE: [8, 0, 0], LA: [-10, 0, -22], LE: [18, 0, 0], RL: [0, 0, 5], LL: [0, 0, -5] }),
    summon: pose({ W: [14, 0, 0], H: [20, 0, 0], RA: [120, 0, 48], RE: [28, 0, 0], LA: [120, 0, -48], LE: [28, 0, 0], RL: [-8, 0, 8], RK: [-8, 0, 0], LL: [10, 0, -8], LK: [-14, 0, 0] }),
    wide: pose({ W: [12, 0, 0], H: [14, 0, 0], RA: [0, 0, 80], RE: [16, 0, 0], LA: [0, 0, -80], LE: [16, 0, 0], RL: [0, 0, 10], LL: [0, 0, -10] }),
    windup: pose({ root: [0, -.35, 0], T: [0, -30, 0], W: [6, -45, 0], H: [0, 58, 0], RA: [120, -40, 60], RE: [70, 0, 0], LA: [70, -40, 0], LE: [60, 0, 0], RL: [-24, 0, 10], RK: [-26, 0, 0], LL: [30, 0, -8], LK: [-40, 0, 0] }),
    slash: pose({ root: [0, -.6, -1], T: [-6, 35, 0], W: [-20, 50, 0], H: [10, -60, 0], RA: [70, 55, -10], RE: [8, 0, 0], LA: [-30, 0, -40], LE: [30, 0, 0], RL: [-46, 0, 8], RK: [-18, 0, 0], RF: [30, 0, 0], LL: [58, 0, -6], LK: [-66, 0, 0] }),
    overhead: pose({ root: [0, .2, 0], W: [24, 0, 0], H: [-4, 0, 0], RA: [195, -8, 0], RE: [30, 0, 0], LA: [195, 8, 0], LE: [30, 0, 0], RL: [-20, 0, 6], RK: [-34, 0, 0], LL: [24, 0, -6], LK: [-30, 0, 0] }),
    slam: pose({ root: [0, -1.05, -.6], W: [-46, 0, 0], H: [30, 0, 0], RA: [62, -8, 0], RE: [6, 0, 0], LA: [62, 8, 0], LE: [6, 0, 0], RL: [-20, 0, 12], RK: [-84, 0, 0], RF: [10, 0, 0], LL: [84, 0, -10], LK: [-88, 0, 0] }),
    punch: pose({ root: [0, -.4, -.8], T: [0, 30, 0], W: [-12, 38, 0], H: [4, -58, 0], RA: [95, 25, 0], RE: [2, 0, 0], LA: [-30, 0, -20], LE: [110, 0, 0], RL: [-40, 0, 6], RK: [-10, 0, 0], LL: [44, 0, -8], LK: [-52, 0, 0] }),
    crouch: pose({ root: [0, -1.1, 0], W: [-30, 0, 0], H: [18, 0, 0], RA: [20, 0, 24], RE: [30, 0, 0], LA: [20, 0, -24], LE: [30, 0, 0], RL: [66, 0, 8], RK: [-112, 0, 0], RF: [46, 0, 0], LL: [66, 0, -8], LK: [-112, 0, 0], LF: [46, 0, 0] }),
    leap: pose({ root: [0, 9, -4], W: [14, 0, 0], H: [-12, 0, 0], RA: [180, 0, 14], RE: [40, 0, 0], LA: [30, 0, -50], LE: [30, 0, 0], RL: [-18, 0, 0], RK: [-60, 0, 0], LL: [46, 0, 0], LK: [-80, 0, 0] }),
    float: pose({ root: [0, 4, 0], W: [8, 0, 0], H: [16, 0, 0], RA: [-14, 0, 34], RE: [18, 0, 0], LA: [-14, 0, -34], LE: [18, 0, 0], RL: [-6, 0, 3], RK: [-24, 0, 0], RF: [-30, 0, 0], LL: [10, 0, -3], LK: [-40, 0, 0], LF: [-30, 0, 0] }),
    hit: pose({ root: [0, -.2, 1], W: [28, 14, 0], H: [30, 0, 0], RA: [40, 0, 50], RE: [30, 0, 0], LA: [50, 0, -46], LE: [30, 0, 0], RL: [14, 0, 6], RK: [-18, 0, 0], LL: [-16, 0, -6], LK: [-20, 0, 0] }),
    launched: pose({ root: [0, 8, 6], T: [60, 10, 0], W: [20, 0, 0], H: [20, 0, 0], RA: [100, 0, 60], RE: [20, 0, 0], LA: [80, 0, -70], LE: [30, 0, 0], RL: [30, 0, 14], RK: [-30, 0, 0], LL: [10, 0, -14], LK: [-50, 0, 0] }),
    down: pose({ root: [0, -2.45, 5], T: [90, 0, 0], H: [-10, 20, 0], RA: [20, 0, 60], RE: [20, 0, 0], LA: [10, 0, -70], LE: [30, 0, 0], RL: [6, 0, 12], RK: [-10, 0, 0], LL: [16, 0, -12], LK: [-24, 0, 0] }),
    block: pose({ root: [0, -.4, 0], W: [-8, 0, 0], H: [6, 0, 0], RA: [80, 40, 0], RE: [70, 0, 0], LA: [80, -40, 0], LE: [70, 0, 0], RL: [-20, 0, 10], RK: [-26, 0, 0], LL: [30, 0, -10], LK: [-44, 0, 0] }),
    dash: pose({ root: [0, -.45, 0], T: [-26, 0, 0], W: [-16, 8, 0], H: [30, -8, 0], RA: [-52, 0, 20], RE: [22, 0, 0], LA: [-40, 0, -26], LE: [34, 0, 0], RL: [-32, 0, 4], RK: [-26, 0, 0], RF: [-30, 0, 0], LL: [84, 0, -4], LK: [-74, 0, 0] }),
    kick: pose({ root: [0, -.15, -.6], T: [16, 34, 0], W: [6, -14, 0], H: [-10, -20, 0], RA: [-30, 0, 44], RE: [40, 0, 0], LA: [56, 0, -30], LE: [84, 0, 0], RL: [82, -10, 12], RK: [-6, 0, 0], RF: [-14, 0, 0], LL: [-18, 0, -4], LK: [-18, 0, 0] }),
    uppercut: pose({ root: [0, .1, -.6], T: [4, 32, 0], W: [16, 26, -8], H: [14, -44, 0], RA: [158, 14, 0], RE: [44, 0, 0], LA: [-26, 0, -24], LE: [98, 0, 0], RL: [-24, 0, 4], RK: [-8, 0, 0], RF: [-24, 0, 0], LL: [26, 0, -8], LK: [-30, 0, 0] }),
    land: pose({ root: [0, -1.5, 0], T: [-14, -14, 0], W: [-26, -10, 0], H: [36, 18, 0], RA: [62, 0, 12], RE: [8, 0, 0], LA: [-52, 0, -48], LE: [14, 0, 0], RL: [2, 0, 22], RK: [-96, 0, 0], RF: [-30, 0, 0], LL: [92, 0, -20], LK: [-96, 0, 0] }),
    kneel: pose({ root: [0, -1.1, 0], T: [-4, 0, 0], W: [-20, 0, 0], H: [-16, 0, 0], RA: [30, 0, 10], RE: [40, 0, 0], LA: [44, 0, -10], LE: [50, 0, 0], RL: [-4, 0, 6], RK: [-86, 0, 0], RF: [-40, 0, 0], LL: [88, 0, -8], LK: [-88, 0, 0] }),
    roar: pose({ root: [0, -.4, 0], T: [4, 0, 0], W: [22, 0, 0], H: [30, 0, 0], RA: [-24, 0, 62], RE: [62, 0, 0], LA: [-24, 0, -62], LE: [62, 0, 0], RL: [-14, 0, 16], RK: [-26, 0, 0], LL: [22, 0, -16], LK: [-34, 0, 0] }),
    victory: pose({ T: [0, -10, 0], W: [5, -8, 4], H: [12, 14, 0], RA: [176, 0, 26], RE: [6, 0, 0], LA: [-24, 0, -34], LE: [84, 0, 0], RL: [-6, 0, 8], RK: [-4, 0, 0], LL: [12, 0, -8], LK: [-16, 0, 0] }),
    hold: pose({ W: [4, 0, 0], H: [-16, -8, 0], RA: [62, -18, 0], RE: [70, 0, 0], Rh: [20, 0, 0], LA: [0, 0, -8], LE: [12, 0, 0], RL: [0, 0, 4], LL: [0, 0, -4] }),
  };
  const g = (part, shape, size, pos, color, extra = {}) => ({ part, shape, size, pos, rot: [0, 0, 0], color, ...extra });
  const wing = (c, n = 1) => [1, -1].flatMap(q => [0, 1, 2, 3].map(i => g('UpperTorso', 'wedge', [.12, 2.6 - i * .4, .8], [q * (1 + i * .55), 1.1 - i * .35, .85], c, { rot: [20, q * 14, -q * (38 + i * 22)], neon: n })));
  const LOOKS = {
    hero: { colors: { skin: '#f2c9a1', torso: '#26233a', arms: '#26233a', hands: '#f2c9a1', legs: '#191826', shoes: '#e9e6f2' }, gear: [g('Head', 'box', [1.36, .5, 1.36], [0, .5, .04], '#3a2417'), g('Head', 'box', [1.36, .8, .4], [0, .2, .52], '#3a2417'), g('Head', 'wedge', [.5, .5, .6], [.3, .8, -.35], '#4a2f1f', { rot: [0, 160, 12] }), g('Head', 'wedge', [.5, .6, .6], [-.25, .82, -.2], '#4a2f1f', { rot: [0, 200, -10] }), g('UpperTorso', 'box', [.5, 1.3, .1], [0, .05, -.5], '#2d6bff')] },
    armored: { colors: { skin: '#17161c', torso: '#23222b', arms: '#1c1b22', hands: '#2c2a33', legs: '#1c1b22', shoes: '#121117' }, gear: [g('Head', 'box', [1.4, 1.35, 1.35], [0, .08, .06], '#15141a'), g('Head', 'box', [1, .18, .1], [0, .05, -.63], '#ff2a2a', { neon: 1 }), ...[1, -1].flatMap(q => [g('UpperTorso', 'box', [.9, .5, 1.3], [q * 1.15, .75, 0], '#2f2d38', { rot: [0, 0, -q * 14] }), g(q > 0 ? 'RightLowerArm' : 'LeftLowerArm', 'box', [1.14, .5, 1.14], [0, 0, 0], '#35323f'), g(q > 0 ? 'RightLowerLeg' : 'LeftLowerLeg', 'box', [1.12, .6, 1.12], [0, 0, 0], '#35323f')]), g('UpperTorso', 'box', [.3, .7, .1], [0, .2, -.52], '#ff2a2a', { neon: 1 })] },
    winged: { colors: { skin: '#e8b48c', torso: '#1c3fd6', arms: '#1c3fd6', hands: '#e8b48c', legs: '#111322', shoes: '#0b0c16' }, gear: [g('Head', 'box', [1.4, .55, 1.4], [0, .5, .02], '#141833'), g('Head', 'box', [1.2, .3, .12], [0, .1, -.6], '#0a0a12'), g('UpperTorso', 'box', [1.5, .35, 1.2], [0, .7, 0], '#16309c'), ...wing('#101a5c', 0)] },
    dummy: { colors: { skin: '#ffd84a', torso: '#e2502e', arms: '#ffd84a', hands: '#ffd84a', legs: '#e9e6df', shoes: '#e9e6df' }, gear: [] },
    mage: { colors: { skin: '#e9c3a4', torso: '#3b1f63', arms: '#3b1f63', hands: '#e9c3a4', legs: '#241340', shoes: '#160b28' }, gear: [g('Head', 'box', [1.45, 1.1, .5], [0, .2, .5], '#2a1548'), g('Head', 'box', [1.45, .4, 1.3], [0, .62, .1], '#2a1548'), g('UpperTorso', 'box', [2.1, .3, 1.15], [0, .72, 0], '#ffc24a'), g('UpperTorso', 'box', [1.8, 3.4, .12], [0, -1, .62], '#2a1548', { rot: [-8, 0, 0] })] },
  };

  // ------------------------------------------------------------------ validation: any JSON in, a safe scene out
  const num = (x, d, a = -1e4, b = 1e4) => { x = typeof x === 'string' ? parseFloat(x) : x; return Number.isFinite(x) ? clamp(x, a, b) : d; };
  const vec = (x, d) => Array.isArray(x) && x.length >= 3 ? [0, 1, 2].map(i => num(x[i], d[i])) : d.slice();
  const hex = (x, d) => /^#[0-9a-f]{6}$/i.test(x) ? x.toLowerCase() : /^#[0-9a-f]{3}$/i.test(x) ? '#' + [...x.slice(1)].map(q => q + q).join('').toLowerCase() : d;
  const copy = o => JSON.parse(JSON.stringify(o));
  const COMMON = { t: 0, pos: [0, 0, 0] };
  function cleanParam(spec, x) {
    switch (spec.k) {
      case 'n': { const q = num(x, spec.d, spec.a, spec.b); return spec.s === 1 ? Math.round(q) : q; }
      case 'c': return hex(x, spec.d); case 'v': return vec(x, spec.d); case 'b': return x === undefined ? spec.d : !!x && x !== 'false';
      case 'e': return spec.o.includes(x) ? x : spec.d; case 's': return x === undefined ? spec.d : String(x).slice(0, 120);
      case 'x': return Sfx.clean(x) || copy(Sfx.LIB.explosion[1]);
      case 'j': { // list of points, or list of lists of points
        const deep = Array.isArray(spec.d[0][0]); if (!Array.isArray(x)) return copy(spec.d);
        const pts = l => (Array.isArray(l) ? l : []).filter(p => Array.isArray(p) && p.length >= 2).map(p => [num(p[0], 0), num(p[1], 0), num(p[2], 0)]).slice(0, 60);
        const o = deep ? x.map(pts).filter(l => l.length > 1).slice(0, 80) : pts(x); return o.length >= (deep ? 1 : 2) ? o : copy(spec.d);
      }
    }
  }
  const okAt = (a, scene) => { const m = /^([A-Za-z0-9_]+)\.(\w+)$/.exec(a || ''); return m && scene.actors.some(q => q.id === m[1]) && (R6PART[m[2]]) ? a : ''; };
  function cleanEffect(x, scene) {
    const F = FX[x?.type]; if (!F) return null;
    const o = { type: F.type, t: num(x.t, 0, 0, 60), dur: num(x.dur, F.dur, .03, 60), pos: vec(x.pos, [0, 0, 0]) }; const at = okAt(x.at, scene); if (at) o.at = at; if (x.off) o.off = true;
    for (const k in F.params) if (k != 'recipe' || o.kind == 'custom') o[k] = cleanParam(F.params[k], x[k]); return o;
  }
  function cleanPose(p) {
    let o = {}; if (typeof p === 'string') return copy(POSES[p] || POSES.idle); if (!p || typeof p !== 'object') return copy(POSES.idle);
    if (POSES[p.base]) o = copy(POSES[p.base]); for (const k in p) { const q = SH[k] || k; if ((J.includes(q) || q == 'root' || EXTRA[q]) && Array.isArray(p[k])) o[q] = vec(p[k], [0, 0, 0]); } return o;
  }
  function clean(x) {
    x = x && typeof x === 'object' ? x : {}; const o = { v: 1, name: String(x.name || 'Untitled').slice(0, 60), dur: num(x.dur, 6, .5, 60), ...(/^[a-z0-9]{1,16}$/.test(x.move) ? { move: x.move } : {}) };
    o.actors = (Array.isArray(x.actors) && x.actors.length ? x.actors : [{ id: 'A' }]).slice(0, 8).map((a, i) => {
      const L = LOOKS[a.look] || LOOKS[i ? 'dummy' : 'hero'], q = { id: /^[A-Za-z]\w{0,11}$/.test(a.id) ? a.id : String.fromCharCode(65 + i), rig: a.rig === 'R6' ? 'R6' : 'R15', ...(num(a.scale, 1, .2, 10) != 1 ? { scale: num(a.scale, 1, .2, 10) } : {}), ...(/^[a-z0-9]{1,24}$/.test(a.model) ? { model: a.model } : {}), ...(/^\w{3,20}$/.test(a.user) ? { user: a.user } : {}), ...(/^(snappy|exact)$/.test(a.motion) ? { motion: a.motion } : {}), pos: vec(a.pos, i ? [0, 0, -22] : [0, 0, 0]), yaw: num(a.yaw, i ? 180 : 0), colors: {}, gear: [] };
      for (const k in L.colors) q.colors[k] = hex(a.colors?.[k], L.colors[k]);
      q.gear = (Array.isArray(a.gear) ? a.gear : L.gear).slice(0, 60).filter(h => h && J.includes(h.part)).map(h => ({ part: h.part, shape: ['box', 'ball', 'wedge', 'cyl'].includes(h.shape) ? h.shape : 'box', size: vec(h.size, [1, 1, 1]).map(z => clamp(Math.abs(z), .05, 20)), pos: vec(h.pos, [0, 0, 0]), rot: vec(h.rot, [0, 0, 0]), color: hex(h.color, '#888888'), ...(h.neon ? { neon: 1 } : {}) }));
      return q;
    });
    const seen = new Set(); o.actors.forEach((a, i) => { if (seen.has(a.id)) a.id = 'P' + (i + 1); seen.add(a.id); });
    o.anim = {}; for (const a of o.actors) o.anim[a.id] = (Array.isArray(x.anim?.[a.id]) ? x.anim[a.id] : []).filter(k => k && typeof k === 'object').slice(0, 200).map(k => ({ t: num(k.t, 0, 0, 60), ease: Ease[k.ease] ? k.ease : 'inout', pose: cleanPose(k.pose), ...(Number.isFinite(k.auto) ? { auto: k.auto } : {}) })).sort((p, q) => p.t - q.t);
    o.camera = (Array.isArray(x.camera) ? x.camera : []).filter(k => k && typeof k === 'object').slice(0, 200).map(k => ({ t: num(k.t, 0, 0, 60), pos: vec(k.pos, [10, 6, 14]), look: vec(k.look, [0, 3, 0]), fov: num(k.fov, 60, 10, 110), roll: num(k.roll, 0, -180, 180), ease: Ease[k.ease] ? k.ease : 'inout' })).sort((p, q) => p.t - q.t);
    o.effects = (Array.isArray(x.effects) ? x.effects : []).map(k => cleanEffect(k, o)).filter(Boolean).slice(0, 200); return o;
  }

  // ------------------------------------------------------------------ compile
  // A bigger character crouches and falls further, but travels the distance you typed
  const sink = (r, s) => [r[0], r[1] < 0 ? R3(r[1] * s) : r[1], r[2]], GROW = ['radius', 'size', 'height', 'length', 'width'];
  // Effects fixed to a scaled character grow with it
  const grown = (o, scene) => { const s = o.at && scene.actors.find(a => a.id == o.at.split('.')[0])?.scale; if (!s) return o; o = { ...o, pos: o.pos.map(x => R3(x * s)) }; for (const k of GROW) if (typeof o[k] == 'number') o[k] = R3(o[k] * s); return o; };
  // The keys go through Motion (motion.js), which turns them into believable movement. raw keeps the keys as typed
  function compile(scene, opt) {
    const prims = [], anim = {}, raw = {}; for (const a of scene.actors) { const tr = {}, all = scene.anim[a.id] || [], keys = self.adapt ? self.adapt(a, all) : all, own = typeof Rig != 'undefined' && Rig.custom[Rig.key(a)], more = Object.keys(EXTRA).filter(j => own?.[j] && keys.some(k => k.pose[j])); for (const k of keys) for (const q of [...Object.keys(k.pose).filter(q => !EXTRA[q]), ...more]) if (!k.pose[q]) tr[q] = [...tr[q] || [], [k.t, 0, 0, 0, k.ease]]; else (tr[q] ||= []).push([k.t, ...(q == 'root' && a.scale ? sink(k.pose[q], a.scale) : k.pose[q]), k.ease]); raw[a.id] = tr; anim[a.id] = self.polish ? self.polish(a, tr, scene.dur, opt) : tr; }
    scene.effects.forEach((o, idx) => {
      if (o.off) return; o = grown(o, scene); const rnd = RNG(idx * 977 + 13), base = { at: o.at };
      const push = (k, q) => { const r = { k, ...base, ...q, t: R3(o.t + (q.t || 0)), d: R3(q.d ?? Math.max(.03, o.dur - (q.t || 0))), p: q.p || o.pos, fx: idx }; if (r.abs || !r.at) delete r.at; delete r.abs; if (k === 'pt') { r.sd = Math.floor(rnd() * 9999); if (!r.rate) delete r.rate; } for (const z in r) if (r[z] === undefined || r[z] === 0 && !['ac', 'emis', 't', 'n', 'alpha', 'aimScale'].includes(z)) delete r[z]; if (r.c2 && r.mat == 'neon' && lum(r.c2) > .7 && lum(r.c) > .55) r.c2 = dark(o.color, .4); prims.push(r); };
      const X = { r: (a, z) => a + (z - a) * rnd() }; for (const k of ['pt', 'ln', 'pr', 'li', 'sc', 'sh', 'wd', 'sn']) X[k] = q => push(k, q);
      X.rocks = (count, R, color = '#4b4650', glow, m = {}) => { const p0 = m.p || o.pos; for (let i = 0; i < count; i++) { const a = X.r(0, TAU), q = X.r(.3, 1) * R, z = X.r(.45, 1) ** 2 * 2.6 * (R / 12) ** .6, d = Math.min(o.dur - (m.t || 0), X.r(1.3, 2.4)); push('pr', { ...m, d, sh: 'rock' + i % 4, s: [z, z, z].map(R3), p: add(p0, [Math.cos(a) * q * .5, .2, Math.sin(a) * q * .5]), r: [X.r(0, 360), X.r(0, 360), 0].map(R3), vel: [Math.cos(a) * q * 1.1, X.r(14, 44), Math.sin(a) * q * 1.1].map(R3), g: 64, tum: [X.r(-420, 420), X.r(-420, 420), 0].map(R3), c: mix(color, '#17151a', X.r(0, .5)), c2: glow && i % 3 == 0 ? glow : undefined, mat: 'rock', sc: [0, 1, .8, 1, 1, 0] }); } };
      // Pebbles drifting up off the floor, as heavy energy gathers
      X.lift = (count, R, color, glow) => { for (let i = 0; i < count; i++) { const a = X.r(0, TAU), q = R * X.r(.55, 1.25), z = X.r(.25, .8) * (R / 5) ** .5, h = X.r(2, 6) * (R / 5) ** .5, y = o.at ? 0 : -o.pos[1]; push('pr', { t: X.r(0, .3) * o.dur, p: add(o.pos, [Math.cos(a) * q, y, Math.sin(a) * q]), mv: [0, 0, -.3, 0, .5, 0, h * .6, 0, .9, 0, h, 0, 1, 0, h * .8, 0].map(R3), sh: 'rock' + i % 4, s: [z, z, z].map(R3), c: mix(color, '#17151a', X.r(0, .4)), c2: i % 2 ? glow : undefined, mat: 'rock', sc: [0, 0, .12, 1, .85, 1, 1, 0], rx: [0, X.r(0, 360), 1, X.r(-200, 400)].map(R3), ry: [0, 0, 1, X.r(-300, 300)].map(R3) }); } };
      // Broken floor: glowing cracks, tipped-up plates, flying rock, rolling dust
      X.ground = (p0, R, c1, m = {}) => { const b = { p: add(p0, [0, .06, 0]), abs: m.abs, t: m.t || 0 }, at = y => ({ ...b, p: add(p0, [0, y, 0]) }), gl = c1 || '#2a272e', turn = X.r(0, 360);
        push('pr', { ...at(.04), sh: 'cracks0', s: [R * 1.08, 1, R * 1.08], ry: turn + 2, c: '#0c090c', c2: '#0c090c', mat: 'black', sc: ez('out', .15, 1, 0, .06), ac: [0, .9, .85, .8, 1, 0] });
        if (c1) { push('pr', { ...at(.08), sh: 'cracks0', s: [R, 2, R], ry: turn, c: c1, c2: dark(c1, .55), mat: 'neon', sc: ez('out', .1, 1, 0, .08), ac: [0, 1, .25, 1, .4, .7, .5, .85, .8, .35, 1, 0] }); push('pr', { ...at(.1), sh: 'cracks1', s: [R * .55, 2, R * .55], c: m.c2 || c1, c2: c1, mat: 'neon', sc: ez('out', .1, 1, 0, .05), ac: [0, 1, .4, .8, .7, .2, 1, 0] }); push('pt', { ...at(.14), tex: 'glow', n: 1, orient: 'flat', life: [o.dur - b.t, o.dur - b.t], speed: [0, 0], size: [0, R * 1.2, .08, R * 2.5, 1, R * 2.1], alpha: [0, .9, .4, .5, 1, 0], cols: [c1] }); }
        if (m.slabs) { const n = Math.round(clamp(R * .9, 7, 16)); for (let i = 0; i < n; i++) { const a = i / n * TAU + X.r(-.15, .15), q = R * X.r(.34, .62), z = R * X.r(.2, .36), tl = X.r(16, 46), gt = .015 + X.r(0, .03); push('pr', { ...b, p: add(p0, [Math.cos(a) * q, 0, Math.sin(a) * q]), sh: 'slab' + i % 2, s: [z, z * .9, z].map(R3), r: [0, R3(-a / D - 90), 0], rx: [0, 0, gt, 0, gt + .03, -tl * 1.25, gt + .07, -tl, .9, -tl, 1, 0].map(R3), mv: [0, 0, -z * .6, 0, gt, 0, -z * .6, 0, gt + .03, 0, z * .2, 0, gt + .07, 0, z * .08, 0, .88, 0, z * .06, 0, 1, 0, -z * .7, 0].map(R3), c: mix('#5a5561', '#2c2a31', X.r(0, 1)), c2: c1 && i % 2 ? c1 : undefined, mat: 'rock' }); } }
        if (m.rocks) X.rocks(m.rocks, R, '#4b4650', m.hot ? c1 : null, { p: p0, abs: m.abs, t: m.t });
        if (m.dust !== 0) push('pt', { ...at(.6), d: .12, tex: 'puff', n: 20, life: [.9, 2], speed: [R * .8, R * 2.2], dir: [0, 1, 0], shape: 'disc', rad: Math.min(3, R * .2), spread: 86, drag: 3, size: [0, R * .22, .4, R * .55, 1, R * .95], alpha: [0, .55, .5, .42, 1, 0], cols: [mix(gl, '#7a7074', .78), '#4c474e'], emis: 0, spin: 26 }); };
      FX[o.type].build(o, X, scene, anim);
    });
    return { name: scene.name, dur: scene.dur, actors: scene.actors, anim, raw, camera: scene.camera, prims };
  }
  // Index of the last key at or before t, and eased progress to the next one.
  const seg = (keys, t, time, ease) => { let i = -1, n = keys.length; while (n - i > 1) { const m = (i + n) >> 1; if (time(keys[m]) <= t) i = m; else n = m; } if (i < 0) return [keys[0], keys[0], 0]; const a = keys[i], z = keys[i + 1]; return z ? [a, z, Ease[ease(z)]((t - time(a)) / (time(z) - time(a)))] : [a, a, 0]; };

  // The floor area each warning covers, exactly as telegraph draws it: used for damage in boss fights.
  // Shapes: {c:[x,z],r} circle, {l:[x,z],yaw,len,w} lane towards -Z, {k:[x,z],len} cone as wide as it is long
  const HITS = scene => scene.effects.filter(o => o.type == 'telegraph' && !o.off).map(o => { const [x, , y] = o.pos, z = o.size, s = []; if (o.kind == 'circle') s.push({ c: [x, y], r: z }); if (o.kind == 'line') s.push({ l: [x, y], yaw: 0, len: z * 2, w: R3(z * .55) }); if (o.kind == 'cross') for (let i = 0; i < 4; i++) s.push({ l: [x, y], yaw: i * 90, len: z, w: R3(z * .35) }); if (o.kind == 'cone') s.push({ k: [x, y], len: z * 2 }); if (o.kind == 'zones') [[0, 0], [-1.1, .7], [1.1, .7], [0, -1.3]].forEach(p => s.push({ c: [R3(x + p[0] * z * .7), R3(y + p[1] * z * .7)], r: R3(z * .42) })); return { t: R3(o.t + o.dur * .9), dmg: o.damage, s }; }).sort((a, b) => a.t - b.t);

  // ------------------------------------------------------------------ what the AI is told
  function aiSpec() {
    const f = Object.values(FX).map(F => `${F.type} (${F.group}, dur ${F.dur}): ${F.help} {${Object.entries(F.params).map(([k, p]) => `${k}: ${p.k == 'e' ? p.o.join('|') : p.k == 'n' ? `${p.a}..${p.b}=${p.d}` : p.k == 'c' ? '#hex' : p.k == 'v' ? '[x,y,z]' : p.k == 'b' ? 'bool=' + p.d : p.k == 's' ? 'text' : p.k == 'x' ? 'recipe' : 'json'}${p.h ? ' ' + p.h : ''}`).join('; ')}}`).join('\n');
    return `SCENE FORMAT (JSON). Units are studs and seconds. Y is up, ground is y=0. Actor "A" is the caster at the origin facing -Z; targets stand around z=-20 with yaw 180 so they face A. A character is about 5 studs tall; its right side is +X.
{"name":str,"dur":seconds,
"actors":[{"id":"A","rig":"R15"|"R6","pos":[x,y,z],"yaw":deg,"scale":0.2-10 (optional body size),"look":"${Object.keys(LOOKS).join('|')}","colors":{"skin","torso","arms","hands","legs","shoes"},"gear":[{"part":joint,"shape":"box|ball|wedge|cyl","size":[x,y,z],"pos":[x,y,z] from the part centre (front is -Z),"rot":[deg],"color":"#hex","neon":0|1}]}],
"anim":{"A":[{"t":s,"ease":ease,"pose":"poseName" or {"base":"poseName","root":[x,y,z] studs,"RightUpperArm":[x,y,z] degrees,...}}]},
"camera":[{"t":s,"pos":[x,y,z],"look":[x,y,z],"fov":deg,"roll":deg,"ease":ease or "cut"}],
"effects":[{"type":...,"t":start,"dur":s,"pos":[x,y,z],"at":"A.RightHand" (optional; pos is then an offset from that part), ...params}]}
Joints: ${J.join(', ')}. Sizes: torso 2x2x1, head 1.2, arms and legs 1 wide and 2 long.
Rotation signs: arm x=+90 points it forward, x=180 straight up; right arm z=+90 straight out to its side, left arm z=-90; elbow bends with +x; knee bends with -x; leg x=+ lifts it forward; torso x=- leans forward; y=+ turns left.
Eases: ${Object.keys(Ease).join(', ')}. An ease applies on the way INTO its key. A camera key with "cut" jumps there.
Poses: ${Object.keys(POSES).join(', ')}.
A motion engine fills in the rest: footsteps and running legs whenever root travels, feet locked to the floor, wind-up, follow-through, landings, breathing. So write few, strong, extreme key poses and the root path; never key walk cycles, footsteps or idle wobble. Optional on an actor: "motion":"snappy" for arcade-quick moves.
${Sfx.SPEC}
EFFECTS (param: range=default):
${f}`;
  }
  const self = { D, Ease, curve, clamp, RNG, FX, TEX, POSES, LOOKS, RIGS, R6ROT, R6PART, J, EXTRA, clean, cleanEffect, cleanParam, cleanPose, compile, seg, aiSpec, copy, hex, mix, R3, HITS }; return self;
})();
if (typeof module !== 'undefined') module.exports = Core;
