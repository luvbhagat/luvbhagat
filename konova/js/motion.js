// Turns a handful of pose keys into motion that looks like a body moving. Runs once when a scene is compiled, so the
// preview, the Roblox runtime and the exported animations all play exactly the same baked result.
//   momentum   every joint is a damped spring that is told where to go slightly early, so it still arrives on its key
//   overlap    hips start first, then chest, arms, hands; fast moves get a small wind-up and settle afterwards
//   feet       standing feet are locked to the floor (two-bone leg solve); changing stance lifts and places them
//   four legs  the same for animals: hooves and paws stand on the floor, whatever pose the model was drawn in
//   weight     leaning into speed, knees that take a landing, a bounce when a body hits the floor
//   life       breathing and weight shifts while a pose is held
'use strict';
const Motion = (() => {
  const { D, J, RIGS, Ease, clamp, R3 } = Core, TAU = Math.PI * 2, { sin, cos, abs, min, max, hypot, sqrt, acos, PI } = Math;
  // ---- small maths on plain arrays: v = [x,y,z], q = [x,y,z,w]
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub = (a, b) => add(a, b, -1), mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = a => hypot(a[0], a[1], a[2]), unit = a => mul(a, 1 / (len(a) || 1)), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const I = [0, 0, 0, 1], qm = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]], inv = q => [-q[0], -q[1], -q[2], q[3]];
  const rot = (q, v) => { const t = mul(cross(q, v), 2); return add(add(v, t, q[3]), cross(q, t)); };
  const eul = (x, y, z) => { x *= D / 2; y *= D / 2; z *= D / 2; const a = sin(x), b = cos(x), c = sin(y), d = cos(y), e = sin(z), f = cos(z); return [a * d * f + b * c * e, b * c * f - a * d * e, b * d * e + a * c * f, b * d * f - a * c * e]; };
  const deg = ([x, y, z, w]) => { const s = clamp(2 * (x * z + w * y), -1, 1), m = abs(s) < .9999999; return [m ? Math.atan2(-2 * (y * z - w * x), 1 - 2 * (x * x + y * y)) : Math.atan2(2 * (y * z + w * x), 1 - 2 * (x * x + z * z)), Math.asin(s), m ? Math.atan2(-2 * (x * y - w * z), 1 - 2 * (y * y + z * z)) : 0].map(a => a / D); };
  const slerp = (a, b, k) => { let c = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], s = 1; if (c < 0) { c = -c; s = -1; } let p = 1 - k, q = k; if (c < .9995) { const o = acos(c), n = sin(o); p = sin(p * o) / n; q = sin(k * o) / n; } q *= s; const r = [0, 1, 2, 3].map(i => a[i] * p + b[i] * q), l = hypot(...r); return r.map(x => x / l); };
  const log = q => { const s = q[3] < 0 ? -1 : 1, l = hypot(q[0], q[1], q[2]); if (l < 1e-9) return [0, 0, 0]; const k = 2 * Math.atan2(l, q[3] * s) / l * s; return [q[0] * k, q[1] * k, q[2] * k]; }, exp = v => { const l = len(v); if (l < 1e-9) return I; const s = sin(l / 2) / l; return [v[0] * s, v[1] * s, v[2] * s, cos(l / 2)]; };
  const angle = (a, b) => 2 * acos(min(1, abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))) / D, arc = (a, b) => { const c = cross(a, b), q = [c[0], c[1], c[2], 1 + dot(a, b)], l = hypot(...q); return l < 1e-6 ? I : q.map(x => x / l); };
  const basis = (x, y, z) => { const t = x[0] + y[1] + z[2]; let q; if (t > 0) { const s = sqrt(t + 1) * 2; q = [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4]; } else if (x[0] > y[1] && x[0] > z[2]) { const s = sqrt(1 + x[0] - y[1] - z[2]) * 2; q = [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]; } else if (y[1] > z[2]) { const s = sqrt(1 + y[1] - x[0] - z[2]) * 2; q = [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s]; } else { const s = sqrt(1 + z[2] - x[0] - y[1]) * 2; q = [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s]; } return q; };
  const smooth = (a, b, x) => { x = clamp((x - a) / (b - a || 1e-6), 0, 1); return x * x * (3 - 2 * x); };

  // frequency (Hz), damping, head start (s) of each joint
  const FEEL = { LowerTorso: [4.6, .8, .03], UpperTorso: [4.4, .72, .012], Head: [3.8, .66, -.012], UpperArm: [5, .64, 0], LowerArm: [4.8, .58, -.018], Hand: [4.2, .5, -.04], UpperLeg: [5, .75, .01], LowerLeg: [5, .7, 0], Foot: [4.6, .65, -.015], root: [4.4, .84, .012] };
  // Which part of a segment the body really travels in, for each easing
  const SPAN = { expo: [0, .55], out: [0, .75], back: [0, .8], bounce: [0, .6], in: [.4, 1], cut: [1, 1] }, FAST = { expo: 1, back: .7, out: .55, in: .6 };
  const isHuman = a => !a.model || typeof Models == 'undefined' || ![/beast/, /single/].some(r => r.test(Models.all[a.model]?.opt.type || ''));

  function rigInfo(a) {
    const T = typeof Rig == 'undefined' ? RIGS[a.rig] : Rig.table(a), s = a.scale || 1, r6 = a.rig == 'R6', ok = r6 ? T['Right Leg'] && T['Left Leg'] && T.Torso : T.RightFoot && T.LeftFoot && T.RightLowerLeg && T.LeftLowerLeg && T.LowerTorso && T.UpperTorso;
    return { T, s, r6, legs: ok && isHuman(a), floor: -3 * s };
  }
  // Forward kinematics: part name -> [position, rotation], relative to the root part
  function fk(R, q, root) {
    const o = { HumanoidRootPart: [[0, 0, 0], I] }, L = R.r6 ? { Torso: qm(q.LowerTorso, q.UpperTorso), Head: q.Head } : q;
    if (R.r6) for (const S of ['Right', 'Left']) { L[S + ' Arm'] = qm(q[S + 'UpperArm'], slerp(I, q[S + 'LowerArm'], .4)); L[S + ' Leg'] = qm(inv(q.UpperTorso), qm(q[S + 'UpperLeg'], slerp(I, q[S + 'LowerLeg'], .35))); }
    for (const n in R.T) { const [p, , c0, c1] = R.T[n]; if (!p || !o[p]) continue; const [P, Q] = o[p], r = qm(Q, L[n] || I); let at = add(P, rot(Q, c0)); if (p == 'HumanoidRootPart') at = add(at, root); o[n] = [sub(at, rot(r, c1)), r]; } return o;
  }
  const lowest = (R, o, names) => { let y = 1e9; for (const n of names) { if (!o[n]) continue; const z = R.T[n][1], [p, q] = o[n]; y = min(y, p[1] - [0, 1, 2].reduce((k, i) => k + abs(rot(q, [+(i == 0), +(i == 1), +(i == 2)])[1]) * z[i] / 2, 0)); } return y; };

  // Four-legged bodies: the front legs are the arms of the rig
  const LEG4 = [['RightUpperArm', 'RightLowerArm', 'RightHand'], ['LeftUpperArm', 'LeftLowerArm', 'LeftHand'], ['RightUpperLeg', 'RightLowerLeg', 'RightFoot'], ['LeftUpperLeg', 'LeftLowerLeg', 'LeftFoot']], isFour = a => a.rig != 'R6' && a.model && typeof Models != 'undefined' && /beast/.test(Models.all[a.model]?.opt.type || ''), turnBy = (n, a) => [n[0] * sin(a / 2), n[1] * sin(a / 2), n[2] * sin(a / 2), cos(a / 2)], still = Object.fromEntries(J.map(j => [j, I]));
  const tips = R => { const o = fk(R, still, [0, 0, 0]); return LEG4.map(([up, lo, last]) => { const end = R.T[last] ? last : lo, tip = [0, -R.T[end][1][1] / 2, 0], hip = add(o[up][0], R.T[up][3]); const knee = add(o[lo][0], R.T[lo][3]), a = sub(knee, hip), b = sub(add(o[end][0], tip), knee), n = cross(a, b), side = len(n) > .1 * len(a) * len(b) && abs(n[0]) > .5 * len(n) ? unit(n) : [-1, 0, 0]; return { up, lo, end, last: R.T[last] ? 1 : 0, tip, side, rest: add(o[end][0], tip), y: o[end][0][1] + tip[1], size: hip[1] - R.floor }; }); };
  // How fast a walk that is played on the spot has to travel so that its feet do not slide (studs per second)
  function pace(actor, tr, dur) {
    const R = rigInfo(actor), four = isFour(actor); if (!tr.root || (!four && !R.legs) || !(dur > 0)) return 0; const K = {}; for (const j in tr) K[j] = tr[j].map(k => ({ t: k[0], q: eul(k[1], k[2], k[3]), p: k.slice(1, 4) })); const get = (k, t, f, l) => { if (!k) return I; let i = 0; while (i < k.length - 2 && k[i + 1].t <= t) i++; const a = k[i], b = k[i + 1] || a; return l(a[f], b[f], b.t > a.t ? clamp((t - a.t) / (b.t - a.t), 0, 1) : 0); };
    const feet = four ? tips(R) : ['Right', 'Left'].map(S => R.r6 ? { end: S + ' Leg', tip: [0, -R.T[S + ' Leg'][1][1] / 2, 0] } : { end: S + 'Foot', tip: [0, 0, 0] }), P = t => { const o = fk(R, Object.fromEntries(J.map(j => [j, get(K[j], t, 'q', slerp)])), get(K.root, t, 'p', mix)); return feet.map(l => add(o[l.end][0], rot(o[l.end][1], l.tip))); };
    const V = [], N = 48; for (let i = 0, a = P(0); i < N; i++) { const b = P(dur * (i + 1) / N); a.forEach((x, n) => { const v = (b[n][2] - x[2]) * N / dur; if (v > .5) V.push([v, (x[1] + b[n][1]) / 2]); }); a = b; } const low = min(...V.map(q => q[1])); V.splice(0, 1e9, ...V.filter(q => q[1] < low + .3 * R.s).map(q => q[0])); V.sort((a, b) => a - b); return V.length ? R3(V[V.length >> 1]) : 0;
  }

  const Models_plan = a => (a.model && typeof Models != 'undefined' && Models.all[a.model]?.m?.plan) || '';
  // How animals carry themselves. ph: when in the cycle each foot lands, duty: part of the cycle it stands, st: step length and lift: step height in leg lengths
  const GAIT = {
    walk: { ph: [.25, .75, 0, .5], duty: .64, st: 1.02, lift: .3, low: .06, bob: .035, roll: 4.5, yaw: 6, pitch: 1.4, nod: 4 }, // one foot after the other: hind, fore, hind, fore
    run: { ph: [.42, .55, 0, .12], duty: .33, st: 1.25, lift: .46, low: .05, bob: .17, roll: 1.6, yaw: 2.5, pitch: 8, nod: 7 }, // gallop: hind pair, fore pair, then all in the air
    bug: { ph: [0, .5, .5, 0], duty: .56, st: .75, lift: .34, low: .04, bob: .02, roll: 2, yaw: 3.5, pitch: .6, nod: 2 },
  };

  // How people walk and run: joint angles over one cycle that starts when the foot lands. hip forward, knee bend, tilt of the sole (toes up)
  const STRIDE = {
    walk: { on: .6, fly: 0, lean: -3, hip: [[0, 27], [.1, 24], [.2, 15], [.3, 5], [.4, -6], [.5, -14], [.6, -9], [.7, 10], [.8, 25], [.9, 30]], knee: [[0, 4], [.1, 15], [.2, 15], [.3, 8], [.4, 4], [.5, 10], [.6, 36], [.7, 62], [.8, 52], [.9, 18]], sole: [[0, 17], [.09, 0], [.38, 0], [.5, -14], [.6, -44], [.7, -52], [.82, -16], [.93, 13]], yaw: 5, roll: 3, chest: 8, arm: 24, back: -3, elbow: 10 },
    run: { on: .36, fly: .3, lean: -11, hip: [[0, 40], [.12, 28], [.25, 6], [.36, -16], [.46, -14], [.6, 16], [.74, 50], [.86, 58], [.94, 50]], knee: [[0, 16], [.12, 40], [.25, 26], [.36, 14], [.48, 58], [.6, 108], [.74, 96], [.86, 46], [.94, 20]], sole: [[0, 5], [.07, 0], [.22, 0], [.36, -46], [.48, -78], [.6, -92], [.74, -46], [.88, 0]], yaw: 8, roll: 4, chest: 15, arm: 46, back: -10, elbow: 22 } };
  const cycle = (K, x) => { x = ((x % 1) + 1) % 1; const n = K.length; let i = n - 1; while (i > 0 && K[i][0] > x) i--; const g = k => { const m = ((k % n) + n) % n; return [K[m][0] + Math.floor(k / n), K[m][1]]; }, a = g(i - 1), b = g(i), c = g(i + 1), d = g(i + 2), h = c[0] - b[0], u = (x - b[0]) / h, m0 = (c[1] - a[1]) / (c[0] - a[0]) * h, m1 = (d[1] - b[1]) / (d[0] - b[0]) * h; return (1 + 2 * u) * (1 - u) ** 2 * b[1] + u * (1 - u) ** 2 * m0 + u * u * (3 - 2 * u) * c[1] - u * u * (1 - u) * m1; };
  // Poses that take effort to hold: the body trembles and pushes instead of freezing
  const EFFORT = { blast: 1, charge: .75, roar: 1, summon: .65, block: .4, overhead: .45, raise: .5, wide: .6 };

  function bake(actor, raw, dur, opt = {}) {
    const names = Object.keys(raw).filter(k => k != 'root' && !Core.EXTRA[k]), times = [...new Set(Object.values(raw).flat().map(k => k[0]))].sort((a, b) => a - b); if (!times.length) return raw;
    const R = rigInfo(actor), s = R.s, snappy = actor.motion == 'snappy', life = snappy ? .5 : 1, heavy = max(1, s) ** -.3, loop = opt.loop && times[times.length - 1] > .2 ? times[times.length - 1] : 0, end = loop || max(dur, times[times.length - 1]);
    let seed = 0; for (const c of actor.id) seed = (seed * 31 + c.charCodeAt(0)) % 97; const ph = seed / 97 * TAU;
    // ---- the keys as quaternions
    const tr = {}; for (const j of J) tr[j] = (raw[j] || [[0, 0, 0, 0, 'inout']]).map(k => ({ t: k[0], q: eul(k[1], k[2], k[3]), x: k[1], e: k[4] })); const rt = (raw.root || [[0, 0, 0, 0, 'inout']]).map(k => ({ t: k[0], p: [k[1], k[2], k[3]], e: k[4] }));
    const find = (K, t) => { let a = 0, b = K.length - 1; if (t < K[0].t) return -1; while (a < b) { const m = (a + b + 1) >> 1; if (K[m].t <= t) a = m; else b = m - 1; } return a; };
    const at = (K, t, f, lerp) => { const i = find(K, t); if (i < 0) return K[0][f]; const a = K[i], z = K[i + 1]; return z ? lerp(a[f], z[f], Ease[z.e]((t - a.t) / (z.t - a.t))) : a[f]; };
    // A quick move is preceded by a small one the other way
    const pre = {}; for (const j of [...J.filter(j => !/Leg|Foot/.test(j)), 'root']) { const K = j == 'root' ? rt : tr[j]; pre[j] = []; for (let i = 1; i + 1 < K.length; i++) { const f = FAST[K[i + 1].e], d = K[i + 1].t - K[i].t, room = K[i].t - K[i - 1].t; if (!f || d > .7 || room < .12) continue; const w = min(.2, room * .6), back = j == 'root' ? sub(K[i].p, K[i + 1].p) : log(qm(K[i].q, inv(K[i + 1].q))), l = len(back); if (l < (j == 'root' ? .8 : .4)) continue; pre[j].push([K[i].t - w, K[i].t, mul(back, .13 * f * min(1, (j == 'root' ? 4 : 1.6) / l) * life)]); } }
    const bump = (j, t) => { for (const [a, b, v] of pre[j] || []) if (t > a && t < b + .06) { const x = (t - a) / (b - a); return mul(v, x < 1 ? smooth(0, .85, x) : 1 - smooth(1, 1 + .06 / (b - a), x)); } };
    const wrap = t => loop ? ((t % loop) + loop) % loop : t, cuts = [...new Set([...Object.values(tr).flat(), ...rt].filter(k => k.e == 'cut' && k.t > 0).map(k => k.t))].sort((a, b) => a - b), SUDDEN = { expo: 1, out: 1, back: 1 }, noCut = (t, ahead, K) => { if (loop) return wrap(ahead);
      const i = find(K, t), z = K[i + 1]; if (z && SUDDEN[K[i + 2]?.e] && ahead > z.t) ahead = z.t; if (i >= 0 && z && SUDDEN[z.e]) ahead = min(ahead, K[i].t + 2.5 * (t - K[i].t)); // nobody flies before the blow lands
      for (const c of cuts) if (t < c - 1e-6 && ahead >= c) return c - 1e-4; return ahead; };

    // ---- feet: where each one stands at every key, and how it gets from one place to the next
    const SIDES = ['Right', 'Left'], leg = R.r6 ? S => [S + ' Leg'] : S => [S + 'Foot', S + 'LowerLeg', S + 'UpperLeg'], stand = [];
    const exact = t => Object.fromEntries(J.map(j => [j, at(tr[j], t, 'q', slerp)]));
    if (R.legs) for (const t of times) {
      const q = exact(t), p = at(rt, t, 'p', mix), o = fk(R, q, p), up = rot(o[R.r6 ? 'Torso' : 'LowerTorso'][1], [0, 1, 0])[1], low = lowest(R, o, SIDES.flatMap(leg)), k = { t, up, low: low - R.floor, feet: {} };
      k.ground = up > .55 && k.low > -1.5 * s && k.low < .7 * s; k.dy = k.ground ? -k.low : 0; k.lying = up <= .55 && p[1] < -1 * s; k.root = add(p, [0, k.dy, 0]);
      for (const S of SIDES) {
        const n = leg(S)[0], [c, r] = o[n], foot = R.r6 ? add(c, rot(r, [0, -R.T[n][1][1] / 2, 0])) : c, l = lowest(R, o, [n]) + k.dy - R.floor, f = k.feet[S] = { p: add(foot, [0, k.dy, 0]), q: r, on: k.ground && l < .42 * s };
        if (!f.on) continue; const fwd = rot(r, [0, 0, -1]), tilt = Math.asin(clamp(fwd[1], -1, 1)) / D; // heel up at the back stays up; nearly flat becomes flat
        if (R.r6) { f.p[1] = R.floor; continue; } f.q = eul(0, Math.atan2(-fwd[0], -fwd[2]) / D, 0); if (tilt < -24) f.q = qm(f.q, eul(max(-48, tilt), 0, 0)); const z = R.T[n][1]; f.p[1] = R.floor + [0, 1, 2].reduce((m, i) => m + abs(rot(f.q, [+(i == 0), +(i == 1), +(i == 2)])[1]) * z[i] / 2, 0);
      } stand.push(k);
    }
    if (stand.length) for (const k of rt) { const z = stand.find(q => q.t == k.t); if (z) k.p = z.root.slice(); }
    const rootAt = t => at(rt, t, 'p', mix), plans = stand.slice(1).map((B, i) => {
      const A = stand[i], d = B.t - A.t, e = rt.find(k => k.t == B.t)?.e || 'inout', [w0, w1] = SPAN[e] || [0, 1], t0 = A.t + d * w0, span = max(d * (w1 - w0), min(d, .15)), T0 = min(t0, B.t - span), P = { e, feet: {}, run: 0 };
      const mv = Object.fromEntries(SIDES.map(S => [S, sub(B.feet[S].p, A.feet[S].p)])), both = SIDES.every(S => A.feet[S].on && B.feet[S].on), go = hypot(B.root[0] - A.root[0], B.root[2] - A.root[2]), n = both && go > 3.4 * s ? min(Math.round(go / (2.7 * s)) + 1, Math.floor(span / .13)) : 0;
      const tread = both && go < .5 * s && mv.Right[2] * mv.Left[2] < 0 && min(abs(mv.Right[2]), abs(mv.Left[2])) > .9 * s;
      const order = SIDES.slice().sort((x, y) => len(mv[y]) - len(mv[x]));
      if (n >= 3) { // enough distance and time to run there
        const pace = span / n, v = go / span; P.run = min(1, v / (12 * s)); P.phase = t => clamp((t - T0) / pace, 0, n); P.first = order[0];
        for (const S of SIDES) { const at0 = S == order[0] ? 0 : 1, hops = []; let from = A.feet[S]; const oA = sub(A.feet[S].p, A.root), oB = sub(B.feet[S].p, B.root); let last = 0; for (let k = at0; k < n; k += 2) last = k; for (let k = at0; k < n; k += 2) { const a = T0 + pace * k - (k ? pace * .25 : 0), b = T0 + pace * (k + 1), u = clamp((b - A.t) / d, 0, 1), r = rootAt(b), ahead = sub(rootAt(min(B.t, b + pace * .55)), r), side = mix(oA, oB, u), to = k == last ? B.feet[S] : { p: [r[0] + side[0] * .55 + ahead[0], A.feet[S].p[1] + (B.feet[S].p[1] - A.feet[S].p[1]) * u, r[2] + side[2] * .25 + ahead[2]], q: slerp(A.feet[S].q, B.feet[S].q, u) }; hops.push({ a, b, from, to, h: (.35 + min(1, v / (18 * s)) * .85) * s, kick: 1 }); from = to; } P.feet[S] = hops; }
      } else for (const S of SIDES) {
        const a = A.feet[S], b = B.feet[S], g = hypot(mv[S][0], mv[S][2]);
        if (a.on && b.on) { if (tread) P.feet[S] = [{ a: A.t, b: B.t, from: a, to: b, h: mv[S][2] < 0 ? min(1.15, .22 + abs(mv[S][2]) / s / d * .085) * s : 0, kick: mv[S][2] < 0 ? 1 : 0, even: 1 }]; else { const second = S != order[0] && len(mv[order[0]]) > .3 * s, q = span < .24 ? [second ? .12 : 0, 1] : second ? [.4, 1] : [0, .64]; P.feet[S] = [{ a: T0 + span * q[0], b: T0 + span * q[1], from: a, to: b, h: g < .12 * s ? 0 : min(.95 * s, .1 * s + g * .22), kick: min(1, g / (2 * s)) }]; } }
        else P.feet[S] = a.on ? { off: a } : b.on ? { land: b } : null;
      } return P;
    });
    // Foot target now: { p, q, w } where w is how much the floor holds it
    function footAt(S, t) {
      const i = clamp(find(stand, t), 0, stand.length - 1), A = stand[i], P = plans[i]; if (!P || t < stand[0].t) return A.feet[S].on ? { ...A.feet[S], w: 1 } : null; const f = P.feet[S]; if (!f) return null; const B = stand[i + 1], u = (t - A.t) / (B.t - A.t);
      if (f.off) return { ...f.off, w: 1 - smooth(0, .3, Ease[P.e](u)) }; if (f.land) return { ...f.land, w: smooth(.55, 1, P.e == 'expo' ? u : Ease[P.e](u)) };
      let h = f[0]; for (const q of f) if (t >= q.a) h = q; const v = clamp((t - h.a) / (h.b - h.a || 1e-6), 0, 1), k = h.even ? v : smooth(0, 1, v), p = mix(h.from.p, h.to.p, k); p[1] += sin(PI * v ** .85) * h.h; return { p, q: qm(slerp(h.from.q, h.to.q, k), eul(-sin(TAU * v) * 30 * h.kick * (h.h ? 1 : 0), 0, 0)), w: 1, air: v > 0 && v < 1 && h.h > .2 * s };
    }
    // Bend hip, knee and ankle so the foot is where it should be, keeping the knee pointing the way the pose had it
    function solve(S, q, root, F, w) {
      const o = fk(R, q, root); if (R.r6) { const n = S + ' Leg', [, , c0, c1] = R.T[n], hip = add(o.Torso[0], rot(o.Torso[1], c0)), Q = o[n][1], tip = [-c1[0], -c1[1] - R.T[n][1][1] / 2, -c1[2]], now = add(hip, rot(Q, tip)), want = mix(now, F.p, w), r = qm(arc(unit(sub(now, hip)), unit(sub(want, hip))), Q); q[S + 'UpperLeg'] = qm(inv(q.LowerTorso), r); q[S + 'LowerLeg'] = I; return; }
      const [, , uh, uc] = R.T[S + 'UpperLeg'], [, , lk, lc] = R.T[S + 'LowerLeg'], [, , fa, fc] = R.T[S + 'Foot'], [P, Q] = o.LowerTorso, hip = add(P, rot(Q, uh)), v1 = sub(lk, uc), v2 = sub(fa, lc), a = len(v1), b = len(v2), Q1 = o[S + 'UpperLeg'][1], rf = slerp(o[S + 'Foot'][1], F.q, w), now = add(o[S + 'Foot'][0], rot(o[S + 'Foot'][1], fc)), want = mix(now, add(F.p, rot(F.q, fc)), w), to = sub(want, hip), l = clamp(len(to), abs(a - b) + .12 * s, (a + b) * .9985), d = unit(to);
      const fwd = add(rot(Q1, [0, 0, -1]), rot(rf, [0, 0, -1]), .6); let pole = sub(fwd, mul(d, dot(fwd, d))); if (len(pole) < .05) pole = rot(Q, [0, 0, -1]); pole = unit(sub(pole, mul(d, dot(pole, d))));
      const ca = clamp((a * a + l * l - b * b) / (2 * a * l), -1, 1), bend = PI - acos(clamp((a * a + b * b - l * l) / (2 * a * b), -1, 1)), k = add(mul(d, ca), pole, sqrt(1 - ca * ca)), x = unit(cross(d, pole)), y = mul(k, -1); let r1 = basis(x, y, cross(x, y)); const low = eul(-bend / D, 0, 0), tip = add(rot(r1, v1), rot(qm(r1, low), v2)); r1 = qm(arc(unit(tip), d), r1);
      q[S + 'UpperLeg'] = qm(inv(Q), r1); q[S + 'LowerLeg'] = low; q[S + 'Foot'] = qm(inv(qm(r1, low)), rf);
    }

    // ---- four legs: which ones stand at every key, where, and the hop from one place to the next
    const four = isFour(actor) && LEG4.every(([a, b]) => R.T[a] && R.T[b]) && R.T.LowerTorso, plan = Models_plan(actor), kin = four ? tips(R).filter(l => l.y < R.floor + .6 * s) : [], stand4 = [], far = loop ? .9 : .55, low4 = -.3 * (kin[0]?.size || 9);
    if (four) for (const k of rt) if (k.p[1] < low4 && rot(at(tr.LowerTorso, k.t, 'q', slerp), [0, 1, 0])[1] > .55) k.p = [k.p[0], low4 + (k.p[1] - low4) * .15, k.p[2]]; // short legs do not crouch deeper than they are long
    if (four) for (const t of times) {
      const q = exact(t), p = at(rt, t, 'p', mix), o = fk(R, q, p), up = rot(o.LowerTorso[1], [0, 1, 0])[1], T4 = kin.map(l => add(o[l.end][0], rot(o[l.end][1], l.tip))), low = min(...T4.map((x, i) => x[1] - kin[i].y)), ground = up > .55 && low > -1.8 * s && low < .9 * s, dy = ground ? -max(0, low) : 0;
      stand4.push({ t, ground, dy, feet: T4.map((x, i) => { const l = kin[i], hip = add(o[l.up][0], rot(o[l.up][1], R.T[l.up][3])), off = l.size * (loop ? .75 : .5); return { p: [x[0], R.floor, hip[2] + clamp(x[2] - hip[2], -off, off)], on: ground && x[1] + dy - l.y < far * s }; }) });
    }
    // a paw stays where it is while the body moves a little over it
    if (four && !loop) for (let i = 1; i < stand4.length - 1; i++) stand4[i].feet.forEach((f, n) => { const g = stand4[i - 1].feet[n]; if (f.on && g.on && hypot(f.p[0] - g.p[0], f.p[2] - g.p[2]) < 1.1 * s) f.p = g.p.slice(); });
    if (four) for (const k of plan == 'octopus' && loop ? [] : rt) { const z = stand4.find(q => q.t == k.t); if (z && z.dy) k.p = add(k.p, [0, z.dy, 0]); }
    function pawAt(n, t) {
      const i = clamp(find(stand4, t), 0, stand4.length - 1), A = stand4[i], B = stand4[i + 1], a = A.feet[n], b = B?.feet[n]; if (!B || t < A.t) return a.on ? { p: a.p, w: 1 } : null; if (!a.on && !b.on) return null;
      const u = (t - A.t) / (B.t - A.t), e = rt.find(k => k.t == B.t)?.e || 'inout'; if (!b.on) return { p: a.p, w: 1 - smooth(0, .3, Ease[e](u)) }; if (!a.on) return { p: b.p, w: smooth(.5, 1, e == 'expo' ? u : Ease[e](u)) };
      const d = hypot(b.p[0] - a.p[0], b.p[2] - a.p[2]); if (loop && d > .3 * s) { const p = mix(a.p, b.p, u); if (b.p[2] < a.p[2]) p[1] += sin(PI * u) * min(.9 * s, .15 * s + d * .16); return { p, w: 1 }; }
      const [w0, w1] = SPAN[e] || [0, 1], late = n % 3 ? .4 : 0, v = clamp((u - w0) / (w1 - w0 || 1e-6), 0, 1), k = clamp((v - late) / .6, 0, 1), p = mix(a.p, b.p, smooth(0, 1, k)); p[1] += sin(PI * k) * (d < .15 * s ? 0 : min(.8 * s, .12 * s + d * .22)); return { p, w: 1 };
    }
    // Fold the knee until the leg has the right length, then swing the whole leg so the hoof is on its spot
    function reach(l, q, root, want, w, tilt = 0) {
      const o = fk(R, q, root), hip = add(o[l.up][0], rot(o[l.up][1], R.T[l.up][3])), knee = add(o[l.lo][0], rot(o[l.lo][1], R.T[l.lo][3])), sole = add(o[l.end][0], rot(o[l.end][1], l.tip)), u0 = o.LowerTorso[1], yl = hypot(u0[1], u0[3]) || 1, flat = l.last ? slerp(o[l.end][1], qm([0, u0[1] / yl, 0, u0[3] / yl], eul(tilt, 0, 0)), w) : null, tip = l.last ? add(o[l.lo][0], rot(o[l.lo][1], R.T[l.end][2])) : sole, to = l.last ? add(mix(sole, want, w), rot(flat, sub(R.T[l.end][3], l.tip))) : mix(sole, want, w), v1 = sub(knee, hip), v2 = sub(tip, knee), a = len(v1), b = len(v2); if (a < .01 || b < .01) return;
      const L = clamp(len(sub(to, hip)), abs(a - b) + .15 * s, (a + b) * .998), side = rot(o[l.up][1], l.side); let n = cross(v1, v2), now = acos(clamp(dot(unit(v1), unit(v2)), -1, 1)); if (len(n) < .06 * a * b) n = side; else if (dot(n, side) < 0) { n = mul(unit(n), -1); now = -now; } else n = unit(n); const need = acos(clamp((L * L - a * a - b * b) / (2 * a * b), -1, 1));
      const bend = turnBy(n, clamp(need - now, -2.6, 2.6)), end = add(knee, rot(bend, v2)), swing = arc(unit(sub(end, hip)), unit(sub(to, hip))), g1 = qm(swing, o[l.up][1]), g2 = qm(swing, qm(bend, o[l.lo][1]));
      q[l.up] = qm(inv(o[R.T[l.up][0]][1]), g1); q[l.lo] = qm(inv(g1), g2); if (flat) q[l.end] = qm(inv(g2), flat);
    }

    // Where a paw is while the animal walks or runs. c: cycles done, dir: the way it goes, returns the spot, and how far the paw is tipped
    function step4(l, g, c, dir, p, yaw) {
      const x = (((c - g.ph[LEG4.findIndex(q => q[0] == l.up)]) % 1) + 1) % 1, half = g.st * l.size / 2, at = add(p, rot(yaw, l.rest)), on = x < g.duty, u = on ? x / g.duty : (x - g.duty) / (1 - g.duty), k = on ? 1 - 2 * u : -1 + 2 * smooth(0, 1, u * .92 + .04 * u); at[0] += dir[0] * half * k; at[2] += dir[2] * half * k;
      at[1] = R.floor + (on ? 0 : sin(PI * u ** .8) * g.lift * l.size); return { p: at, w: 1, tilt: on ? -24 * smooth(.72, 1, u) + 9 * (1 - smooth(0, .14, u)) : -24 * (1 - smooth(0, .12, u)) - 34 * sin(PI * min(1, u * 1.5)) + 9 * smooth(.7, 1, u) };
    }
    const G0 = loop && four && plan != 'octopus' && /walk|run/.exec(opt.kind || '') ? GAIT[plan == 'bug' ? 'bug' : opt.kind] : null, turns = plan == 'bug' ? 2 : 1;
    // Arms of an octopus and other limbs that ripple: each lifts outward, one after the other
    const ripple = (q, c, on, go) => LEG4.forEach((L, n) => { const h = add(R.T[L[1]][2], R.T[L[0]][3], -1), d = unit([h[0], 0, h[2]]), ax = cross(d, [0, 1, 0]), x = c * TAU + [0, 2.2, 4.1, 5.6][n]; L.forEach((j, i) => { if (!R.T[j]) return; const lift = (i ? 0 : 9 * go) + sin(x - i * .9) * [9, 15, 24][i] * (.35 + .65 * go), sweep = i ? 0 : sin(x + 1.4) * 13 * go * (d[0] > 0 ? 1 : -1); q[j] = qm(q[j], qm(eul(0, sweep * on, 0), exp(mul(ax, lift * D * on)))); }); });

    // ---- body falls and landings: joints get a jolt, a lying body bounces
    const hits = []; for (let i = 1; i < stand.length; i++) { const A = stand[i - 1], B = stand[i], drop = A.root[1] - B.root[1]; if (drop > 1.6 * s && (B.lying || B.ground)) hits.push({ t: B.t, lying: B.lying, f: min(1, drop / (7 * s)) }); }
    const bounce = t => { let y = 0; for (const h of hits) if (h.lying) { let x = t - h.t, H = 1.15 * h.f * s; for (let i = 0; i < 2 && x > 0; i++) { const T = 2 * sqrt(2 * H / (95 * s)); if (x < T) { y += 4 * H * (x / T) * (1 - x / T); break; } x -= T; H *= .2; } } return y; };

    // ---- effort: stretches where a strained pose is held
    const holds = []; if (!loop && isHuman(actor)) { const W = ['UpperTorso', 'RightUpperArm', 'LeftUpperArm', 'RightLowerArm', 'LeftLowerArm'], P = Object.keys(EFFORT).map(n => [n, W.map(j => eul(...(Core.POSES[n][j] || [0, 0, 0])))]), at0 = times.map(t => W.map(j => at(tr[j], t, 'q', slerp))), far = (a, b) => a.reduce((m, q, i) => m + angle(q, b[i]), 0) / W.length; for (let i = 0; i + 1 < times.length; i++) { if (times[i + 1] - times[i] < .22 || far(at0[i], at0[i + 1]) > 16) continue; const near = P.map(([n, q]) => [far(q, at0[i]), n]).sort((a, b) => a[0] - b[0])[0]; if (near[0] < 24) holds.push([times[i], times[i + 1], EFFORT[near[1]]]); } }
    const strain = t => holds.reduce((m, [a, b, k]) => max(m, k * smooth(a - .02, a + .16, t) * (1 - smooth(b - .12, b + .04, t))), 0);
    // ---- walking and running on the spot, for people
    const kind2 = loop && R.legs ? /walk|run/.exec(opt.kind || '')?.[0] : null, G2 = kind2 && STRIDE[kind2], base2 = G2 && (() => { const a = exact(0), b = exact(loop / 2); return Object.fromEntries(J.map(j => [j, slerp(a[j], b[j], .5)])); })();
    const pose2 = x => { const g = G2, q = { ...base2 }, a = x * TAU, c = cos(a), tw = (j, x, y, z) => q[j] = qm(q[j], eul(x, y, z)), up = deg(base2.UpperTorso)[0]; // c is 1 when the right foot lands in front
      q.LowerTorso = qm(base2.LowerTorso, eul(g.lean * .4, g.yaw * c, g.roll * sin(a + .5))); tw('UpperTorso', (abs(up) > 8 ? 0 : g.lean * .6) + 1.5 * cos(2 * a + .6), -(g.yaw + g.chest) * c, -g.roll * 1.5 * sin(a + .5)); tw('Head', -1.6 * cos(2 * a + .2), g.chest * .9 * c, g.roll * .5 * sin(a + .5));
      for (const S of SIDES) { const m = S == 'Right' ? 1 : -1, y = S == 'Right' ? x : x + .5, hip = cycle(g.hip, y), knee = cycle(g.knee, y), z = deg(base2[S + 'UpperLeg'])[2], sw = -cos((y - .03) * TAU); if (R.r6) { q[S + 'UpperLeg'] = eul(hip * .95, 0, 0); q[S + 'LowerLeg'] = I; } else { q[S + 'UpperLeg'] = eul(hip, 0, clamp(z, -6, 6)); q[S + 'LowerLeg'] = eul(-knee, 0, 0); q[S + 'Foot'] = qm(inv(qm(q.LowerTorso, qm(q[S + 'UpperLeg'], q[S + 'LowerLeg']))), eul(cycle(g.sole, y), 0, 0)); }
        q[S + 'UpperArm'] = qm(eul(sw * g.arm + g.back, 0, 0), q[S + 'UpperArm']); tw(S + 'LowerArm', g.elbow * (.5 + .5 * cos((y - .5 - .06) * TAU)), 0, 0); tw(S + 'Hand', -8 * cos((y - .5 - .16) * TAU), 0, 0); } return q; };
    const sole2 = x => R.floor - lowest(R, fk(R, pose2(x), [0, 0, 0]), SIDES.flatMap(S => leg(S)[0])), high2 = G2 && [.36, .5].map(x => sole2(x)), rise2 = x => { x = ((x % .5) + .5) % .5; if (!G2.fly) return [-.05, -.025, 0, .025, .05].reduce((n, d) => n + sole2(x + d) / 5, 0); const u = (x - G2.on) / (.5 - G2.on); return u <= 0 ? sole2(x) : high2[0] + (high2[1] - high2[0]) * u + 4 * u * (1 - u) * G2.fly * s; };

    // ---- run the springs
    const frames = new Set(); for (let i = 0; i <= Math.ceil(end * 30); i++) frames.add(R3(min(end, i / 30))); for (const t of times) if (t <= end) frames.add(R3(t)); for (const k of rt) if (k.t > 0 && FAST[k.e]) for (let i = -8; i <= 10; i++) { const t = R3(k.t + i / 60); if (t > 0 && t < end) frames.add(t); } for (const c of cuts) { frames.add(R3(c) - .001); frames.add(R3(c)); } const T = [...frames].filter(t => t >= 0).sort((a, b) => a - b).filter((t, i, l) => !i || t - l[i - 1] > .0009);
    const hz = snappy ? 1.7 : 1, feel = j => { const [f, z, lead] = FEEL[j.replace(/^(Right|Left)/, '')]; const w = TAU * f * hz * heavy; return { w, z: snappy ? min(.9, z + .15) : z, look: 2 * z / w + lead / hz, lead }; }, F = Object.fromEntries([...J, 'root'].map(j => [j, feel(j)]));
    const aim = (j, t) => { const a = noCut(t, t + F[j].look, j == 'root' ? rt : tr[j]), b = bump(j, wrap(t + F[j].look - F[j].lead)); if (j == 'root') { const p = rootAt(a); return b ? add(p, b) : p; } const q = at(tr[j], a, 'q', slerp); return b ? qm(exp(b), q) : q; };
    const st = {}, reset = t => { for (const j of J) st[j] = { q: at(tr[j], t, 'q', slerp), v: [0, 0, 0] }; st.root = { p: rootAt(t), v: [0, 0, 0], a: [0, 0, 0] }; }; reset(0);
    const step = (t, h) => { for (const j of J) { const S = st[j], { w, z } = F[j], e = log(qm(aim(j, t), inv(S.q))); for (let i = 0; i < 3; i++) S.v[i] += (w * w * e[i] - 2 * z * w * S.v[i]) * h; S.q = qm(exp(mul(S.v, h)), S.q); const l = hypot(...S.q); S.q = S.q.map(x => x / l); } const S = st.root, { w, z } = F.root, e = sub(aim('root', t), S.p), a = [0, 1, 2].map(i => w * w * e[i] - 2 * (i == 1 ? z * .8 : z) * w * S.v[i]); S.a = mix(S.a, a, min(1, h * 16)); S.v = add(S.v, a, h); S.p = add(S.p, S.v, h); };
    const jolt = h => { const k = h.f * life; if (h.lying) for (const [j, v] of [['RightUpperArm', [6, 0, 5]], ['LeftUpperArm', [5, 0, -6]], ['RightUpperLeg', [5, 0, 1]], ['LeftUpperLeg', [6, 0, -1]], ['Head', [7, 0, 0]]]) st[j].v = add(st[j].v, v, k); else { st.UpperTorso.v = add(st.UpperTorso.v, [-4.5, 0, 0], k); st.Head.v = add(st.Head.v, [-4, 0, 0], k); st.RightUpperArm.v = add(st.RightUpperArm.v, [-5, 0, 3], k); st.LeftUpperArm.v = add(st.LeftUpperArm.v, [-5, 0, -3], k); st.root.v[1] -= 9 * k * s; } };
    if (loop) for (let t = -min(3, loop * 2) * 1; t < 0; t += 1 / 120) step(t, 1 / 120);
    // Hinges do not bend backwards when they overshoot
    const hinge = {}; for (const S of SIDES) { hinge[S + 'LowerArm'] = [min(0, ...tr[S + 'LowerArm'].map(k => k.x)), 400]; hinge[S + 'LowerLeg'] = [-400, max(0, ...tr[S + 'LowerLeg'].map(k => k.x))]; } const beast = !isHuman(actor); const snake = actor.model && typeof Models != 'undefined' ? Models.all[actor.model] : null, coil = snake?.m?.made == 'single' && snake.opt.type == 'single' && snake.opt.own !== false;
    const wave = f => loop ? max(1, Math.round(f * loop)) / loop : f, breath = wave(.29), shift = wave(.11), drift = wave(.19), out = Object.fromEntries([...J, 'root'].map(j => [j, []]));
    const heavyK = 1, lead = {}; let now = 0, busy = 1, way = 0, was = 0, gait = 0, pick = null; const kick = hits.slice();
    for (const t of T) {
      while (now < t - 1e-7) { const c = cuts.find(c => c > now + 1e-7 && c <= t + 1e-7), h = min(1 / 120, (c || t) - now); if (h > 1e-7) step(now, h); now += h; if (c && now >= c - 1e-6) { now = max(now, c); reset(c); } if (kick[0] && now >= kick[0].t) jolt(kick.shift()); }
      const q = {}; for (const j of J) q[j] = st[j].q; let p = st.root.p.slice(); if (!loop) p[1] = max(p[1], min(rootAt(t)[1], rootAt(t + .1)[1]) - .4 * s); for (const j in hinge) { const e = deg(q[j]), [a, b] = hinge[j]; if (abs(e[1]) < 60 && abs(e[2]) < 60 && (e[0] < a || e[0] > b) && abs(e[0]) < 90) q[j] = eul(clamp(e[0], a, b), e[1], e[2]); }
      const turn = (j, x, y, z) => q[j] = qm(q[j], eul(x, y, z)), S0 = stand.length ? stand[clamp(find(stand, t), 0, stand.length - 1)] : null, i = stand.length ? clamp(find(stand, t), 0, stand.length - 1) : 0, S1 = stand[i + 1], u = S1 ? clamp((t - S0.t) / (S1.t - S0.t), 0, 1) : 0, mixK = f => S0 ? (f(S0) ? 1 : 0) + ((S1 ? f(S1) : f(S0)) - (f(S0) ? 1 : 0)) * smooth(0, 1, u) : 0, floor = mixK(k => k.ground), flat = mixK(k => k.lying);
      // held poses breathe, moving ones do not
      const act = len(st.UpperTorso.v) + len(st.LowerTorso.v) + .5 * (len(st.RightUpperArm.v) + len(st.LeftUpperArm.v)) + len(st.root.v) / (3 * s); busy += ((1 - smooth(.25, 2.6, act)) - busy) * (loop ? 1 : .14); const calm = loop ? 1 - smooth(1, 4, act) : busy, B = sin(TAU * breath * t + ph), C = sin(TAU * shift * t + ph * 2), E = sin(TAU * drift * t + ph * 3), k = calm * life * (beast ? .5 : 1);
      const hv = [st.root.v[0] / s, 0, st.root.v[2] / s], ha = [st.root.a[0] / s, 0, st.root.a[2] / s], g = beast ? .3 : max(.25, floor) * (1 - flat), leanX = clamp(ha[2] * .07 + hv[2] * .3, -17, 13) * g * life, leanZ = clamp(-ha[0] * .06 - hv[0] * .3, -13, 13) * g * life;
      turn('LowerTorso', leanX * .45, C * 1.6 * k, leanZ * .45 + (floor > .5 ? C * .9 * k : 0)); turn('UpperTorso', B * 2.1 * k + leanX * .55, -C * 1.1 * k + E * .8 * k, leanZ * .55 - C * .7 * k); turn('Head', -B * 1.1 * k - leanX * .6 + E * .9 * k, C * 2.4 * k + E * 1.2 * k, -leanZ * .5);
      if (!beast) for (const S of SIDES) { const m = S == 'Right' ? 1 : -1, x = sin(TAU * breath * t + ph - .7 - m * .25); turn(S + 'UpperArm', x * 1.3 * k + clamp(ha[2] * .1, -22, 22) * g * life, 0, m * (1.1 + B) * 1 * k); turn(S + 'LowerArm', max(0, 1 + x) * 1.6 * k, 0, 0); turn(S + 'Hand', sin(TAU * breath * t + ph - 1.4) * 2.2 * k, 0, 0); }
      const st1 = strain(t) * life * heavy; if (st1 > .01) { const n = f => sin(TAU * f * t + ph), a = (.65 * n(7.3) + .35 * n(10.9)) * st1, b = (.6 * n(8.7) + .4 * n(6.1)) * st1, push = n(1.7) * st1; turn('UpperTorso', a * .9 - push * 1.6, b * .5, b * .4); turn('Head', -a * .8 + push, b * .5, 0); for (const S of SIDES) { const m = S == 'Right' ? 1 : -1; turn(S + 'UpperArm', b * 1.5 + push * 2, 0, a * m * 1.2); turn(S + 'LowerArm', max(0, 1 + a) * 1.4 * st1 - push * 1.2, 0, 0); } p[1] += (a * .012 - .03 * (1 + push)) * s * floor; p[2] += b * .012 * s; }
      const Pn = plans[i]; if (Pn?.run && S1) { const c = Pn.phase(t), on = smooth(0, 1, c) * smooth(0, 1, Pn.phase(1e9) - c) * Pn.run * life, sw = cos(PI * c) * (Pn.first == 'Right' ? 1 : -1); for (const S of SIDES) { const m = S == 'Right' ? 1 : -1; q[S + 'UpperArm'] = slerp(q[S + 'UpperArm'], eul(sw * m * 46, 0, m * 9), on * .75); q[S + 'LowerArm'] = slerp(q[S + 'LowerArm'], eul(78, 0, 0), on * .7); } turn('UpperTorso', -5 * on, sw * -9 * on, 0); turn('LowerTorso', 0, sw * 7 * on, 0); p[1] += (.24 * abs(sin(PI * c)) - .14) * on * s; }
      let stepG = G0, cyc = loop ? t / loop * turns : 0, dir = [0, 0, -1]; const own6 = {}, lead6 = (j, x, y, z) => { const o = own6[j] ||= [0, 0, 0]; o[0] += x; o[1] += y; o[2] += z; };
      if (loop) gait = G0 ? 1 : 0;
      else if (beast) { // going somewhere: steps match the ground that is covered
        const v = hypot(hv[0], hv[2]), n = find(rt, t), trip = [n - 1, n].some(i => rt[i] && rt[i + 1] && abs(rt[i + 1].p[1] - rt[i].p[1]) < 1.5 * s && hypot(rt[i + 1].p[0] - rt[i].p[0], rt[i + 1].p[2] - rt[i].p[2]) > 2.5 * s) ? 1 : 0, size = kin[0]?.size || 2 * s, g = plan == 'bug' ? GAIT.bug : v * s > size * 5 / heavyK ? GAIT.run : GAIT.walk; if (!pick || gait < .02) pick = g; gait = smooth(.8, 4, v) * trip * life; way += v * s * (t - was) / (pick.st * size / pick.duty) * (v * s > 40 * s ? .55 : 1); was = t; cyc = way; stepG = four && plan != 'octopus' ? pick : null; if (v > .1) dir = unit(hv);
      }
      if (stepG && gait > .01) { // the body over walking legs: hips and shoulders drop and turn with the legs they carry, the head stays level and nods
        const g = stepG, a = cyc * TAU, on = gait, size = kin[0].size, mid = f => a - TAU * (f + g.duty + (1 - g.duty) / 2), hr = -g.roll * cos(mid(g.ph[2])), cr = -g.roll * .8 * cos(mid(g.ph[0])), hy = g.yaw * cos(a - TAU * g.ph[2]), cy = g.yaw * cos(a - TAU * g.ph[0]), run = g == GAIT.run, up = run ? cos(a - TAU * .84) : -cos(2 * a - .9), pit = run ? sin(a - TAU * .84) : sin(2 * a);
        for (const L of LEG4) if (kin.some(l => l.up == L[0])) L.forEach((j, i) => q[j] = slerp(q[j], i == 1 ? eul(L[0].includes('Arm') ? 10 : -10, 0, 0) : I, on)); turn('LowerTorso', -g.pitch * pit * on, hy * on, hr * on); turn('UpperTorso', g.pitch * (run ? 1.1 * sin(a - .4) : .6 * pit) * on, (cy - hy) * on, (cr - hr) * on); turn('Head', (-g.nod * (run ? sin(a - TAU * .72) * .8 : sin(2 * a - 1.1)) + (run ? 2 : -2)) * on, -cy * .8 * on, -cr * .8 * on);
        p[1] += (g.bob * up - g.low + (run ? .1 : 0)) * size * on; if (loop) p[0] += sin(a - TAU * g.ph[2] - 1.9) * .035 * size;
        for (const l of [1, 2, 3]) lead6('Tail' + l, (run ? -10 : -3) * on + sin((run ? 1 : 2) * a - l * .8) * (run ? 7 : 2.5) * on, sin(a - 1 - l * .75) * (3 + 2.5 * l) * on, 0); if (run) lead6('Jaw', -(6 + 5 * sin(a)) * on, 0, 0);
        if (plan == 'bug') for (const S of SIDES) if (!kin.some(l => l.up == S + 'UpperArm')) { const m = S == 'Right' ? 1 : -1; turn(S + 'UpperArm', sin(a * .5 + m) * 5 * on, m * sin(a * .5 + m * .8) * 8 * on, 0); turn(S + 'LowerArm', 0, m * sin(a * .5 + 1) * 10 * on, 0); }
      }
      if (plan == 'octopus' && four) { const go = loop ? +/walk|run/.test(opt.kind || '') : gait, a = cyc * TAU; ripple(q, loop ? t / loop : t * .55 + way * .5, loop ? 1 : max(gait, k), go); p[1] += (.18 + .2 * sin(2 * a)) * go * s; turn('UpperTorso', (-5 + 4 * sin(2 * a - .6)) * go, 0, sin(a) * 4 * go); turn('Head', -5 * sin(2 * a - 1.4) * go, 0, -sin(a) * 5 * go); }
      if (loop && /fish|serpent/.test(plan)) p[1] = 0;
      if (plan == 'fish') { // the whole body is one wave that grows towards the tail; it hangs in the air as if in water
        const go = loop ? (/walk|run/.test(opt.kind || '') ? 1 : 0) : gait, f = wave(go ? 1.1 : .5), a = TAU * (loop ? f * t : f * t + way * .6), A = .4 + .6 * go; q.LowerTorso = qm(q.LowerTorso, slerp(I, q.UpperTorso, .75)); q.UpperTorso = slerp(I, q.UpperTorso, .25);
        const alive = smooth(.25, .8, rot(q.LowerTorso, [0, 1, 0])[1]); turn('LowerTorso', 2 * sin(a * .5) * (loop ? 0 : 1) * alive, 7 * sin(a) * A * alive, 3 * sin(a - .5) * A * alive); turn('UpperTorso', 0, -9 * sin(a + .4) * A * alive, 0); turn('Head', 0, -4 * sin(a + .9) * A * alive, 0); [1, 2, 3].forEach(l => lead6('Tail' + l, 0, sin(a - .5 - l * .75) * (6 + 6 * l) * A * alive, 0)); for (const S of SIDES) lead6(S + 'Wing', 0, 0, (S == 'Right' ? 1 : -1) * (6 + 14 * sin(a * (loop ? 1 : .5) - .8)) * alive); p[1] += (.95 + .16 * sin(TAU * wave(.4) * t + ph)) * s * alive; }
      if (plan == 'serpent') { const go = loop ? (/walk|run/.test(opt.kind || '') ? 1 : 0) : gait, a = TAU * (loop ? t / loop : t * .4 + way * .6), A = .3 * k + go; p[0] += sin(a) * .22 * s * go; turn('LowerTorso', 0, sin(a + .9) * 11 * go, 0); turn('UpperTorso', (-5 + 3 * sin(2 * a)) * go, -sin(a + .4) * 9 * A, sin(a) * 9 * A); turn('Head', (4 - 3 * sin(2 * a - .6)) * go, sin(a - .4) * 5 * A, -sin(a) * 10 * A); [1, 2, 3].forEach(l => lead6('Tail' + l, 0, sin(a - l * .9) * (7 + 5 * l) * A, 0)); }
      if (!beast && S0 && floor < .6 && flat < .6) { const fly = (1 - floor) * (1 - flat) * min(1, len(st.root.v) / (26 * s) + .12) * life; for (const S of SIDES) { const m = S == 'Right' ? 1 : 0; turn(S + 'UpperArm', sin(t * 13 + m * 2.4 + ph) * 13 * fly, 0, cos(t * 11 + m * 1.7) * 10 * fly); turn(S + 'UpperLeg', sin(t * 10.5 + m * 3 + ph) * 12 * fly, 0, 0); turn(S + 'LowerLeg', -(1 + sin(t * 12 + m * 2.2)) * 8 * fly, 0, 0); } }
      if (floor > .02 && !beast) { p[1] += (B - 1) * .035 * k * s * floor; p[0] += C * .07 * k * s * floor; p[2] += E * .03 * k * s * floor; } p[1] += bounce(t);
      // walking on the spot: the body rises over the standing leg and rolls from side to side
      if (loop && !G0 && !G2 && !['octopus', 'fish', 'serpent'].includes(plan) && /walk/.test(opt.kind || '')) { const c = cos(TAU * 2 * t / loop), z = sin(TAU * t / loop); p[1] -= (.5 + .5 * c) * .16 * s; turn('LowerTorso', 0, 0, z * (four ? 2.5 : 4)); turn('UpperTorso', c * 1.6, 0, z * (four ? 1.5 : 3)); turn('Head', -c * 2.2, 0, -z * (four ? 2 : 5)); }
      if (four) { const o = fk(R, q, p), lie = 1 - smooth(.25, .75, abs(rot(o.LowerTorso[1], [0, 1, 0])[1])); if (lie > 0) p[1] += (R.floor - lowest(R, o, ['LowerTorso', 'UpperTorso']) - .15 * s) * lie; } // a body on its side rests on its side
      if (four && stand4.length) {
        const soft = plan == 'octopus' && loop, tp = [p[0], p[1], p[2]], y4 = q.LowerTorso, yn = hypot(y4[1], y4[3]) || 1, yaw4 = [0, y4[1] / yn, 0, y4[3] / yn], f = kin.map((l, n) => { let F = soft ? null : pawAt(n, t); if (stepG && gait > .01) { const H = step4(l, stepG, cyc, dir, tp, loop ? I : yaw4); F = F && gait < .99 ? { p: mix(F.p, H.p, gait), w: F.w + (1 - F.w) * gait, tilt: H.tilt * gait } : { ...H, w: gait }; } else if (F && gait) F.w *= 1 - gait; return F; }), hold = gait > .5 ? [] : f.filter(F => F && F.w > .5);
        if (hold.length) { const o = fk(R, q, p); let drop = 0; f.forEach((F, n) => { if (!F || F.w < .5) return; const l = kin[n], hip = add(o[l.up][0], rot(o[l.up][1], R.T[l.up][3])), k = add(o[l.lo][0], rot(o[l.lo][1], R.T[l.lo][3])), e = add(o[l.end][0], rot(o[l.end][1], l.tip)), r = (len(sub(k, hip)) + len(sub(e, k))) * .985, h = hypot(F.p[0] - hip[0], F.p[2] - hip[2]); drop = max(drop, (hip[1] - F.p[1] - sqrt(max(.2, r * r - h * h))) * F.w); }); p[1] -= min(drop, .6 * s); }
        f.forEach((F, n) => { if (F && F.w > .001) reach(kin[n], q, p, F.p, F.w, F.tilt); });
        for (const l of kin) { const o = fk(R, q, p), e = add(o[l.end][0], rot(o[l.end][1], l.tip)); if (e[1] < R.floor - .03 * s && rot(o.LowerTorso[1], [0, 1, 0])[1] > .5) reach(l, q, p, [e[0], R.floor, e[2]], 1); }
        { const o = fk(R, q, p); if (rot(o.LowerTorso[1], [0, 1, 0])[1] > .5) p[1] += max(0, R.floor - min(...kin.map(l => add(o[l.end][0], rot(o[l.end][1], l.tip))[1]))); } // legs folded as far as they go
      }
      if (coil) { const u = q.LowerTorso, l = hypot(u[1], u[3]) || 1, yaw = l < .05 ? I : [0, u[1] / l, 0, u[3] / l], tilt = qm(inv(yaw), u); q.LowerTorso = qm(yaw, slerp(I, tilt, .05)); if (R.r6) { q.UpperTorso = slerp(I, q.UpperTorso, .3); q.Head = qm(slerp(I, tilt, .4), q.Head); } else q.UpperTorso = qm(slerp(I, tilt, .75), q.UpperTorso); p[1] = max(p[1], R.floor - lowest(R, fk(R, q, [0, 0, 0]), ['LowerTorso', 'Torso'])); } // a coiled snake stays on its coil, the neck does the bending
      else if (actor.model) { const o = fk(R, q, p), up = rot((o.LowerTorso || o.Torso)[1], [0, 1, 0])[1], lie = 1 - smooth(.2, .7, abs(up)); if (lie > 0) p[1] += max(0, R.floor - lowest(R, o, ['LowerTorso', 'UpperTorso', 'Torso', 'Head']) - .2 * s) * lie; } // thick bodies lie on the floor, not in it
      if (R.legs) {
        if (G2) { const x = t / loop, g = pose2(x); Object.assign(q, g); p[0] = rootAt(t)[0] + sin(TAU * x + .5) * (kind2 == 'walk' ? .09 : .05) * s; p[1] = rise2(x); p[2] = rootAt(t)[2]; }
        const f = SIDES.map(S => G2 ? null : footAt(S, t)); let drop = 0;
        // sink until both standing feet can be reached
        if (!R.r6) for (let n = 0; n < 2; n++) { const o = fk(R, q, p); SIDES.forEach((S, i) => { const z = f[i]; if (!z || z.w < .02) return; const [, , uh, uc] = R.T[S + 'UpperLeg'], [, , lk, lc] = R.T[S + 'LowerLeg'], [, , fa, fc] = R.T[S + 'Foot'], hip = add(o.LowerTorso[0], rot(o.LowerTorso[1], uh)), an = add(z.p, rot(z.q, fc)), reach = (len(sub(lk, uc)) + len(sub(fa, lc))) * .992, h = hypot(an[0] - hip[0], an[2] - hip[2]), need = hip[1] - an[1] - sqrt(max(.2 * s * s, reach * reach - h * h)); if (need > 0) drop = max(drop, min(.32 * s, need) * z.w * (z.air ? .25 : 1)); }); if (!n) { p[1] -= drop; const d0 = drop; drop = 0; if (!d0) break; } else p[1] -= min(drop, .1 * s); }
        SIDES.forEach((S, i) => { if (f[i] && f[i].w > .001) solve(S, q, p, f[i], f[i].w); });
        if (!R.r6) for (const S of SIDES) { const o = fk(R, q, p), n = S + 'Foot', y = lowest(R, o, [n]) - R.floor; if (y < -.02 * s) solve(S, q, p, { p: add(o[n][0], [0, -y, 0]), q: o[n][1] }, 1); }
        // nothing goes through the floor
        const all = R.r6 ? ['Torso', 'Head', 'Right Arm', 'Left Arm'] : ['LowerTorso', 'UpperTorso', 'Head', 'RightLowerArm', 'LeftLowerArm', 'RightHand', 'LeftHand'], free = !G2 && f.every(z => !z || z.w < .5); if (free && !actor.model) { const y = lowest(R, fk(R, q, p), [...all, ...SIDES.flatMap(leg)]); if (y < R.floor) p[1] += R.floor - y; }
      }
      for (const j of J) out[j].push(q[j]); out.root.push(p); for (const j in Core.EXTRA) { const o = own6[j] || [0, 0, 0], K = raw[j]; let e = [0, 0, 0]; if (K) { const tw = loop ? wrap(t) : t, i = clamp(find(K.map(k => ({ t: k[0] })), tw), 0, K.length - 1), a = K[i], z = K[i + 1]; e = z ? mix(a.slice(1, 4), z.slice(1, 4), Ease[z[4]](clamp((tw - a[0]) / (z[0] - a[0]), 0, 1))) : a.slice(1, 4); } (lead[j] ||= []).push(add(e, o)); }
    }
    // ---- drop the frames that a straight line between their neighbours already gives
    const thin = (V, err, tol) => { const keep = new Set([0, V.length - 1]), go = (a, b) => { let w = 0, m = -1; for (let i = a + 1; i < b; i++) { const e = err(V[a], V[b], (T[i] - T[a]) / (T[b] - T[a]), V[i]); if (e > w) { w = e; m = i; } } if (w > tol) { keep.add(m); go(a, m); go(m, b); } }; go(0, V.length - 1); return [...keep].sort((a, b) => a - b); }, res = {};
    const own = typeof Rig != 'undefined' && Rig.custom[Rig.key(actor)], add6 = own ? Object.keys(Core.EXTRA).filter(n => own[n]) : []; Object.assign(out, follow(add6, out, T, loop, s, ph, wave, lead)); if (loop) for (const j in out) out[j][out[j].length - 1] = out[j][0];
    for (const j of [...names, ...add6]) { const V = out[j]; res[j] = thin(V, (a, b, k, v) => angle(slerp(a, b, k), v), .45).map(i => [R3(T[i]), ...deg(V[i]).map(x => Math.round(x * 10) / 10 || 0), 'linear']); } for (const j of J) if (!res[j] && /Leg|Foot|Torso|Arm/.test(j) && (R.legs || four)) res[j] = thin(out[j], (a, b, k, v) => angle(slerp(a, b, k), v), .45).map(i => [R3(T[i]), ...deg(out[j][i]).map(x => Math.round(x * 10) / 10 || 0), 'linear']);
    res.root = thin(out.root, (a, b, k, v) => len(sub(mix(a, b, k), v)), .012 * s).map(i => [R3(T[i]), ...out.root[i].map(R3), 'linear']); return res;
  }
  // Jaw, wings and tail follow the body: they lag behind it, swing on, and keep a little life of their own
  function follow(names, out, T, loop, s, ph, wave, lead = {}) {
    const res = Object.fromEntries(names.map(n => [n, []])), S = Object.fromEntries(names.map(n => [n, [[0, 0], [0, 0], [0, 0]]])), P = out.root, soft = { yaw: 0, vy: 0, v: 0, act: 0 };
    for (let pass = loop ? 0 : 1; pass < 2; pass++) T.forEach((t, i) => {
      const a = i ? i - 1 : loop ? T.length - 2 : 0, b = i ? i : loop ? T.length - 1 : 0, h = max(1e-3, T[b] - T[a]), hips = out.LowerTorso, chest = out.UpperTorso, rate = q => a == b ? [0, 0, 0] : mul(log(qm(q[b], inv(q[a]))), 1 / h), w = rate(hips), c = rate(chest), n = rate(out.Head), d = a == b ? [0, 0, 0] : mul(sub(P[b], P[a]), 1 / h / s), k = 1 - Math.exp(-h * 14);
      soft.yaw += (w[1] + c[1] * .4 - soft.yaw) * k; soft.vy += (d[1] - soft.vy) * k; soft.v += (hypot(d[0], d[2]) - soft.v) * k; soft.act += (len(c) + len(n) - soft.act) * k;
      const up = smooth(.35, .8, abs(rot(hips[i], [0, 1, 0])[1])), air = smooth(.7, 2.4, P[i][1] / s) * up, look = deg(out.Head[i])[0] + deg(chest[i])[0] * .6, W = f => sin(TAU * wave(f) * t + ph), aim = {
        Jaw: [-clamp((2.5 + 2 * W(.29)) * up + smooth(9, 32, look) * 25 + min(13, soft.act * 1.5), 0, 34), 0, 0],
        Wing: [0, -clamp(soft.v * 1.1, 0, 30), (W(.36) * 6 + clamp(-soft.vy * 4.5, -34, 34) + W(2.4) * 30 * air + min(16, soft.act * 2.2)) * up - 30 * (1 - up)] };
      for (const j of names) { const l = +j[4] - 1, wing = /Wing/.test(j), m = j[0] == 'L' ? -1 : 1, g = /Tail/.test(j) ? [(3 * sin(TAU * wave(.29) * t + ph - l * .7) + clamp(soft.vy * 3.4, -22, 22)) * up, sin(TAU * wave(.42) * t + ph - l * .9) * (6 + 3 * l) * up - clamp(soft.yaw * 7, -34, 34), 0] : wing ? [0, aim.Wing[1] * m, aim.Wing[2] * m] : aim.Jaw, f = TAU * (/Tail/.test(j) ? 2.1 - l * .4 : wing ? 4.5 : 5), z = /Tail/.test(j) ? .42 : .75, st = S[j], N = max(1, Math.ceil(h * 120)); if (i || pass) for (let q = 0; q < N && a != b; q++) st.forEach((x, e) => { x[1] += (f * f * (g[e] - x[0]) - 2 * z * f * x[1]) * h / N; x[0] += x[1] * h / N; }); if (pass) { const L = lead[j]?.[i] || [0, 0, 0]; res[j].push(eul(...st.map((x, e) => j == 'Jaw' && !e ? clamp(x[0] * (L[0] < -4 ? .35 : 1) + L[0], -46, 0) : x[0] + L[e]))); } }
    }); return res;
  }
  // Scenes are recompiled on every edit, so remember what was baked
  const memo = new Map();
  function polish(actor, raw, dur, opt) { if (actor.motion == 'exact' || !Object.keys(raw).length) return raw; const own = typeof Rig != 'undefined' && Rig.custom[Rig.key(actor)], k = JSON.stringify([actor.id, actor.rig, actor.scale, actor.model, actor.motion, dur, opt, raw, own ? Object.entries(own).map(([n, q]) => [n, q[1], q[2], q[3]]) : 0]); let r = memo.get(k); if (!r) { if (memo.size > 60) memo.delete(memo.keys().next().value); memo.set(k, r = bake(actor, raw, dur, opt)); } return JSON.parse(JSON.stringify(r)); }
  Core.polish = polish; return { bake, polish, pace };
})();
if (typeof module !== 'undefined') module.exports = Motion;
