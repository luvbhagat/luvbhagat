// Sound effects as data. A recipe is a short list of layers (noise or tones with a pitch sweep, filter and envelope);
// render() turns it into samples, so every sound can be edited, written by AI, previewed, and saved as WAV for Roblox.
'use strict';
const Sfx = (() => {
  const SR = 44100, lim = (x, d, a, b) => { x = parseFloat(x); return Number.isFinite(x) ? Math.min(b, Math.max(a, x)) : d; }, WAVES = ['noise', 'sine', 'saw', 'square', 'tri', 'crackle'];
  // N noise, S sine, W any wave: (start pitch or cutoff, end, start time, attack, decay, volume, extras)
  const L = (w, f0, f1, t, a, d, v, x = {}) => ({ w, f0, f1, t, a, d, v, ...x }), N = (...q) => L('noise', ...q), S = (...q) => L('sine', ...q), R = (layers, x = {}) => ({ layers, ...x });
  const LIB = {
    slash: ['Melee', R([N(900, 7200, 0, .03, .16, 1, { k: 'bp', q: 2 }), N(5200, 1800, .05, .02, .22, .5, { k: 'bp', q: 4 }), L('tri', 3100, 2300, .05, .005, .3, .12, { fm: 2.7 })])],
    heavySlash: ['Melee', R([N(300, 5200, 0, .06, .3, 1, { k: 'bp', q: 1.6 }), S(170, 45, .08, .01, .4, .8), L('tri', 2100, 1500, .1, .005, .7, .16, { fm: 3.4 })], { rev: .25 })],
    unsheathe: ['Melee', R([N(2600, 8800, 0, .12, .25, .6, { k: 'bp', q: 5 }), L('tri', 2600, 3900, .12, .01, .9, .28, { fm: 2.1 })], { rev: .3 })],
    punch: ['Melee', R([S(210, 48, 0, .002, .16, 1), N(2600, 300, 0, .001, .08, .9), N(700, 200, .01, .002, .12, .5)], { drive: 2 })],
    koHit: ['Melee', R([S(190, 30, 0, .002, .7, 1), N(4200, 160, 0, .001, .28, 1), L('square', 95, 32, 0, .002, .35, .35), N(9000, 2500, .02, .001, .5, .25, { k: 'hp' })], { drive: 3.5, rev: .5 })],
    bell: ['Melee', R([L('sine', 830, 828, 0, .002, 1.6, .8, { fm: 1.41 }), L('sine', 1246, 1244, 0, .002, 1.1, .4), L('sine', 830, 828, .28, .002, 1.7, .8, { fm: 1.41 })], { rev: .3 })],
    explosion: ['Impact', R([N(3800, 90, 0, .004, 1.3, 1), S(110, 26, 0, .004, .9, 1), N(700, 120, .1, .05, 1.6, .6), L('crackle', 2400, 600, .15, .05, 1.2, .5)], { drive: 3, rev: .45 })],
    deepBoom: ['Impact', R([S(85, 22, 0, .006, 1.8, 1), N(400, 60, 0, .01, 1.1, .7)], { drive: 2.4, rev: .6 })],
    rockBreak: ['Impact', R([N(1500, 130, 0, .002, .5, 1), L('crackle', 1300, 380, .02, .01, 1.1, 1), S(95, 34, 0, .003, .5, .8), N(2600, 700, .12, .01, .35, .4)], { drive: 2.2, rev: .2 })],
    landing: ['Impact', R([S(130, 38, 0, .002, .35, 1), N(1200, 180, 0, .002, .3, .8), L('crackle', 900, 500, .05, .01, .4, .4)], { drive: 1.8 })],
    bounce: ['Impact', R([S(260, 120, 0, .002, .13, 1), S(520, 240, 0, .001, .05, .4), N(1400, 400, 0, .001, .04, .4)])],
    thunder: ['Elements', R([N(8500, 500, 0, .001, .22, 1), L('crackle', 5200, 900, 0, .002, .5, .9), N(520, 70, .1, .08, 2.2, 1), S(70, 30, .1, .05, 1.6, .7)], { drive: 2.6, rev: .6 })],
    zap: ['Elements', R([L('saw', 1700, 160, 0, .002, .22, .5, { trem: 62 }), L('crackle', 6500, 2600, 0, .002, .35, 1), N(5200, 2200, 0, .002, .2, .5, { k: 'bp', q: 3 })], { drive: 1.6 })],
    fire: ['Elements', R([N(380, 2600, 0, .08, .6, 1), N(900, 300, .15, .1, .8, .6), L('crackle', 1800, 900, .1, .1, .9, .35)], { drive: 1.4 })],
    ice: ['Elements', R([L('crackle', 7200, 3400, 0, .003, .6, .8), L('tri', 2900, 4300, 0, .003, .5, .22, { fm: 1.8 }), L('sine', 3700, 5200, .09, .003, .6, .18), N(6500, 2600, 0, .004, .3, .5, { k: 'hp' })], { rev: .5 })],
    wind: ['Elements', R([N(300, 900, 0, .4, 1.5, 1, { k: 'bp', q: 3, trem: 2.5 }), N(1500, 500, .1, .5, 1.3, .4, { k: 'bp', q: 4 })], { rev: .2 })],
    splash: ['Elements', R([N(900, 3600, 0, .03, .5, 1), N(5200, 1300, .1, .04, .9, .5, { k: 'bp' }), S(180, 60, 0, .01, .4, .6), L('sine', 500, 1500, .22, .01, .12, .2)], { rev: .25 })],
    charge: ['Energy', R([L('saw', 60, 420, 0, .9, .3, .32, { trem: 18 }), S(110, 880, 0, 1, .25, .5), N(500, 5200, 0, 1, .2, .45, { k: 'bp', q: 3 })], { rev: .3 })],
    beam: ['Energy', R([L('saw', 95, 82, 0, .03, 1.5, .5, { trem: 31 }), L('square', 190, 150, 0, .04, 1.2, .2), N(2600, 1300, 0, .03, 1.4, .7), S(60, 40, 0, .02, 1.4, .8)], { drive: 2.6, rev: .3 })],
    aura: ['Energy', R([N(260, 1500, 0, .25, 1.2, .9, { trem: 11 }), S(75, 95, 0, .2, 1.3, .8, { trem: 7 }), L('saw', 150, 190, 0, .3, 1, .16)], { drive: 1.6, rev: .2 })],
    energyShot: ['Energy', R([L('saw', 1300, 170, 0, .003, .28, .5), S(620, 90, 0, .003, .3, .9), N(4200, 900, 0, .002, .2, .5)], { rev: .2 })],
    shield: ['Energy', R([S(330, 495, 0, .05, .9, .6, { fm: .5 }), L('tri', 660, 990, .04, .06, .8, .25), N(1200, 3800, 0, .06, .4, .3, { k: 'bp', q: 4 })], { rev: .5 })],
    dash: ['Movement', R([N(500, 4200, 0, .04, .2, 1, { k: 'bp', q: 1.5 }), N(3000, 700, .06, .03, .25, .5, { k: 'bp' })])],
    teleport: ['Movement', R([S(300, 2400, 0, .02, .18, .5), N(900, 7000, 0, .1, .12, .6, { k: 'bp', q: 3 }), S(1900, 240, .2, .004, .3, .5), N(5000, 700, .2, .002, .25, .5)], { rev: .4 })],
    magic: ['Magic', R([L('sine', 523, 523, 0, .01, .7, .4, { fm: 2 }), L('sine', 784, 784, .08, .01, .7, .4), L('sine', 1047, 1047, .16, .01, .9, .4), L('sine', 1568, 1568, .24, .01, 1.1, .3), N(5200, 8200, 0, .2, .6, .12, { k: 'hp' })], { rev: .6 })],
    heal: ['Magic', R([S(440, 660, 0, .08, .9, .5), S(660, 990, .15, .08, .9, .4), S(880, 1320, .3, .08, 1, .3), N(6000, 9000, .1, .3, .8, .1, { k: 'hp' })], { rev: .6 })],
    holy: ['Magic', R([L('tri', 392, 392, 0, .15, 1.6, .35), L('tri', 494, 494, 0, .2, 1.6, .3), L('tri', 587, 587, 0, .25, 1.6, .3), L('sine', 1175, 1175, .1, .02, 1.4, .3), N(3000, 7000, 0, .3, 1, .15, { k: 'hp' })], { rev: .7 })],
    darkDrone: ['Magic', R([L('saw', 55, 41, 0, .3, 1.8, .5, { trem: 5 }), S(82, 58, 0, .2, 1.9, .8), N(240, 500, 0, .4, 1.5, .5, { k: 'bp', q: 5 })], { drive: 1.8, rev: .7 })],
    roar: ['Magic', R([L('saw', 92, 58, 0, .12, 1.3, .8, { trem: 27, fm: .5 }), N(420, 260, 0, .1, 1.3, 1, { k: 'bp', q: 2, trem: 23 }), S(60, 38, 0, .1, 1.2, .7)], { drive: 3.4, rev: .6 })],
    warning: ['Screen', R([L('square', 740, 740, 0, .005, .12, .3), L('square', 740, 740, .2, .005, .12, .3), L('square', 988, 988, .4, .005, .25, .3)], { rev: .15 })],
    riser: ['Screen', R([N(300, 9000, 0, 1.5, .1, .8, { k: 'bp', q: 2 }), L('saw', 110, 880, 0, 1.5, .1, .25, { trem: 14 })], { rev: .3 })],
    victory: ['Screen', R([L('square', 523, 523, 0, .005, .16, .3), L('square', 659, 659, .14, .005, .16, .3), L('square', 784, 784, .28, .005, .16, .3), L('square', 1047, 1047, .42, .005, .8, .35), L('tri', 523, 523, .42, .005, .8, .4)], { rev: .35 })],
  };
  const NAMES = Object.keys(LIB);
  function clean(r) {
    const l = (Array.isArray(r?.layers) ? r.layers : []).filter(q => q && typeof q == 'object').slice(0, 8).map(q => { const o = { w: WAVES.includes(q.w) ? q.w : 'noise', f0: lim(q.f0, 800, 15, 16000), f1: lim(q.f1, lim(q.f0, 800, 15, 16000), 15, 16000), t: lim(q.t, 0, 0, 4), a: lim(q.a, .01, .001, 3), d: lim(q.d, .4, .02, 4), v: lim(q.v, .7, 0, 1) }; if (['bp', 'hp'].includes(q.k)) o.k = q.k; if (q.q) o.q = lim(q.q, 1, .5, 12); if (q.trem) o.trem = lim(q.trem, 0, 0, 100); if (q.fm) o.fm = lim(q.fm, 0, 0, 8); return o; });
    if (!l.length) return null; const o = { layers: l }; if (r.drive) o.drive = lim(r.drive, 1, 1, 8); if (r.rev) o.rev = lim(r.rev, 0, 0, 1); return o;
  }
  const len = r => Math.min(8, Math.max(...r.layers.map(q => q.t + q.a + q.d)) + (r.rev ? .15 + r.rev * .7 : .02));
  function render(r) {
    const n = Math.ceil(len(r) * SR), out = new Float32Array(n);
    r.layers.forEach((q, qi) => {
      const i0 = Math.floor(q.t * SR), m = Math.min(n - i0, Math.ceil((q.a + q.d) * SR)), T = q.a + q.d, tone = !['noise', 'crackle'].includes(q.w); let ph = 0, s1 = 0, s2 = 0, seed = 1234567 + qi * 7919, g = 0, h = 0, pop = 0; const k = 1 / (q.q || .8), ratio = Math.log(q.f1 / q.f0);
      for (let i = 0; i < m; i++) {
        const t = i / SR, f = q.f0 * Math.exp(ratio * t / T); let e = t < q.a ? t / q.a : Math.exp(-4.6 * (t - q.a) / q.d) * Math.min(1, (T - t) * 200); if (q.trem) e *= .55 + .45 * Math.sin(6.2832 * q.trem * t); let x;
        if (tone) { ph += f / SR; const p = ph % 1; x = q.w == 'sine' ? Math.sin(6.2832 * ph + (q.fm ? 1.6 * Math.sin(6.2832 * ph * q.fm) : 0)) : q.w == 'saw' ? 2 * p - 1 : q.w == 'square' ? (p < .5 ? 1 : -1) : Math.sin(6.2832 * ph + (q.fm ? 2.2 * Math.sin(6.2832 * ph * q.fm) : 0)) * .8; }
        else {
          seed = Math.imul(seed ^ seed >>> 15, 2246822519) + 0x6D2B79F5 | 0; const w = (seed >>> 0) / 2147483648 - 1; if (q.w == 'crackle') { if (Math.abs(w) > .9975) pop = w * 6; pop *= .986; x = pop * (((Math.imul(seed, 48271) >>> 0) / 2147483648) - 1); } else x = w;
          if (!(i & 15)) { g = Math.tan(Math.PI * Math.min(.45, f / SR)); h = 1 / (1 + g * (g + k)); } const hp = (x - (g + k) * s1 - s2) * h, bp = g * hp + s1, lp = g * bp + s2; s1 = g * hp + bp; s2 = g * bp + lp; x = q.k == 'hp' ? hp : q.k == 'bp' ? bp * k * 1.6 : lp;
        }
        out[i0 + i] += x * e * q.v;
      }
    });
    const peak = () => { let p = 1e-6; for (const x of out) if (Math.abs(x) > p) p = Math.abs(x); return p; };
    if (r.drive) { const p = r.drive / peak(); for (let i = 0; i < n; i++) out[i] = Math.tanh(out[i] * p); }
    if (r.rev) { const dry = out.slice(); for (const [d, g] of [[.0297, .74], [.0371, .71], [.0411, .69], [.0437, .67]]) { const D = Math.floor(d * SR), b = new Float32Array(D); let j = 0, lp = 0; for (let i = 0; i < n; i++) { const y = b[j]; lp += (y - lp) * .45; b[j] = dry[i] + lp * g * (.6 + r.rev * .4); j = (j + 1) % D; out[i] += y * r.rev * .3; } } const f = Math.min(n, 3000); for (let i = 0; i < f; i++) out[n - 1 - i] *= i / f; }
    const p = .89 / peak(); for (let i = 0; i < n; i++) out[i] *= p; return out;
  }
  function wav(x, sr = SR) { const b = new ArrayBuffer(44 + x.length * 2), v = new DataView(b), s = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0))); s(0, 'RIFF'); v.setUint32(4, 36 + x.length * 2, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, x.length * 2, true); for (let i = 0; i < x.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i])) * 32767, true); return new Uint8Array(b); }
  // One name per different sound: a library name, file:<name>, or custom_<hash of the recipe>
  const key = o => { if (o.kind == 'file') return 'file:' + o.file; if (o.kind != 'custom') return o.kind; let h = 5381; for (const c of JSON.stringify(o.recipe)) h = Math.imul(h, 33) ^ c.charCodeAt(0); return 'custom_' + (h >>> 0).toString(36); };
  // Which sound suits which effect, for "Add matching sounds"
  const FOR = { charge: 'charge', orb: 'energyShot', beam: 'beam', lightning: 'thunder', aura: 'aura', slash: 'slash', blade: 'unsheathe', explosion: 'explosion', smash: 'rockBreak', crystals: 'ice', splash: 'splash', pillar: 'holy', circle: 'magic', shield: 'shield', vortex: 'wind', blackhole: 'darkDrone', creature: 'roar', impact: 'koHit', afterimage: 'dash', telegraph: 'warning' };
  function auto(effects) {
    const has = effects.filter(e => e.type == 'sound' && !e.off), out = [], add = (t, kind, volume = .8, pitch = 1) => { if (out.length < 28 && ![...has, ...out].some(e => e.kind == kind && Math.abs(e.t - t) < .14)) out.push({ type: 'sound', t: Math.round(t * 100) / 100, dur: Math.round(len(LIB[kind][1]) * 100) / 100, kind, volume, pitch }); };
    for (const e of effects) { if (e.off) continue; if (e.type == 'dribble') for (let i = 0; i <= e.bounces; i++) add(e.t + e.dur * i / e.bounces, 'bounce', .7, 1 + i % 2 * .12); else if (e.type == 'title' && e.style == 'ko') { add(e.t, 'koHit', 1); add(e.t + .25, 'bell', .7); } else if (e.type == 'orb' && !e.travel) continue; else if (FOR[e.type]) add(e.t, FOR[e.type], e.type == 'impact' || e.type == 'explosion' ? 1 : .7, e.type == 'slash' ? .9 + (e.t * 7 % 3) * .1 : 1); }
    return out;
  }
  const SPEC = `SOUND: effect type "sound" plays a synthesised sound. Use "kind" with one of these names, or "kind":"custom" with "recipe":{"layers":[{"w":"noise|sine|saw|square|tri|crackle","f0":start Hz,"f1":end Hz (pitch of tones, filter cutoff of noise and crackle),"t":delay s,"a":attack s,"d":decay s,"v":0..1,"k":"lp|bp|hp" noise filter,"q":resonance 0.5..12,"trem":Hz of volume wobble,"fm":0..8 metallic ratio}],"drive":1..8,"rev":0..1}. Layer a sub (sine 30-120 Hz falling), a body and a bright transient for impacts.`;
  return { SR, LIB, NAMES, WAVES, FOR, SPEC, clean, len, render, wav, key, auto };
})();
if (typeof module !== 'undefined') module.exports = Sfx;
