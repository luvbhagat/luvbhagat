// Skeleton and skin for imported characters. A skeleton is 20 points in model space (5.2 studs tall, feet on y=0, facing -Z):
// where each R15 part starts, plus the ends HeadTop, HandTip and Toe. From it come per-vertex weights, so bodies bend instead of tearing.
'use strict';
const Skin = (() => {
  const H = 5.2, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), S2 = ['Right', 'Left'], NAMES = Object.keys(Core.RIGS.R15).filter(n => n != 'HumanoidRootPart'), IX = Object.fromEntries(NAMES.map((n, i) => [n, i]));
  const CHAIN = { Arm: ['UpperArm', 'LowerArm', 'Hand', 'HandTip'], Leg: ['UpperLeg', 'LowerLeg', 'Foot', 'Toe'] };
  const POINTS = ['LowerTorso', 'UpperTorso', 'Head', 'HeadTop', ...S2.flatMap(s => [...CHAIN.Arm, ...CHAIN.Leg].map(n => s + n))];
  const LINKS = [['LowerTorso', 'UpperTorso'], ['UpperTorso', 'Head'], ['Head', 'HeadTop'], ...S2.flatMap(s => [['UpperTorso', s + 'UpperArm'], ['LowerTorso', s + 'UpperLeg'], ...[CHAIN.Arm, CHAIN.Leg].flatMap(c => c.slice(1).map((n, i) => [s + c[i], s + n]))])];
  const near = NAMES.map(n => NAMES.map(o => +(o == n || Core.RIGS.R15[n][0] == o || Core.RIGS.R15[o][0] == n)));
  const lerp = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k), dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const forget = m => { m.weld = m.grid = m.wcache = m.box = null; };

  // ---- shared corners, so the two sides of an edge always move together
  function weld(m) {
    if (m.weld) return m.weld; const n = m.pos.length / 3, id = new Int32Array(n), map = new Map(), p = []; for (let i = 0; i < n; i++) { const k = `${Math.round(m.pos[i * 3] * 2000)},${Math.round(m.pos[i * 3 + 1] * 2000)},${Math.round(m.pos[i * 3 + 2] * 2000)}`; let q = map.get(k); if (q === undefined) { map.set(k, q = p.length / 3); p.push(m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]); } id[i] = q; }
    return m.weld = { id, p, n: p.length / 3 };
  }
  // ---- the body as filled cells: tells inside from outside, so an arm resting on a hip is still far away from it
  function grid(m) {
    if (m.grid) return m.grid; const p = m.pos, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < p.length; i++) { const a = i % 3; lo[a] = Math.min(lo[a], p[i]); hi[a] = Math.max(hi[a], p[i]); }
    const c = Math.max(.085, Math.cbrt((hi[0] - lo[0] + .3) * (hi[1] - lo[1] + .3) * (hi[2] - lo[2] + .3) / 70000)), o = lo.map(x => x - 1.5 * c), N = [0, 1, 2].map(a => Math.ceil((hi[a] - lo[a]) / c) + 4), X = N[0], XY = N[0] * N[1], size = XY * N[2], fill = new Uint8Array(size).fill(1), shell = new Uint8Array(size), at = (x, y, z) => { const i = Math.floor((x - o[0]) / c), j = Math.floor((y - o[1]) / c), k = Math.floor((z - o[2]) / c); return Math.min(X - 1, Math.max(0, i)) + X * Math.min(N[1] - 1, Math.max(0, j)) + XY * Math.min(N[2] - 1, Math.max(0, k)); };
    for (let i = 0; i < p.length; i += 9) { const L = Math.max(Math.hypot(p[i + 3] - p[i], p[i + 4] - p[i + 1], p[i + 5] - p[i + 2]), Math.hypot(p[i + 6] - p[i], p[i + 7] - p[i + 1], p[i + 8] - p[i + 2]), Math.hypot(p[i + 6] - p[i + 3], p[i + 7] - p[i + 4], p[i + 8] - p[i + 5])), n = Math.max(1, Math.ceil(L / c * 1.7)); for (let q = 0; q <= n; q++) for (let r = 0; r <= n - q; r++) { const s = q / n, t = r / n, u = 1 - s - t; shell[at(p[i] * u + p[i + 3] * s + p[i + 6] * t, p[i + 1] * u + p[i + 4] * s + p[i + 7] * t, p[i + 2] * u + p[i + 5] * s + p[i + 8] * t)] = 1; } }
    const st = [0]; fill[0] = 0; while (st.length) { const v = st.pop(), x = v % X, y = Math.floor(v / X) % N[1], z = Math.floor(v / XY); for (const [d, ok] of [[1, x < X - 1], [-1, x > 0], [X, y < N[1] - 1], [-X, y > 0], [XY, z < N[2] - 1], [-XY, z > 0]]) if (ok && fill[v + d] && !shell[v + d]) { fill[v + d] = 0; st.push(v + d); } }
    const step = []; for (let z = -1; z < 2; z++) for (let y = -1; y < 2; y++) for (let x = -1; x < 2; x++) if (x || y || z) step.push([x + y * X + z * XY, Math.hypot(x, y, z) * c]);
    return m.grid = { c, o, N, X, XY, size, fill, at, step, pos: v => [o[0] + (v % X + .5) * c, o[1] + (Math.floor(v / X) % N[1] + .5) * c, o[2] + (Math.floor(v / XY) + .5) * c] };
  }
  // Shortest way through the body from some cells to every other one. Air costs seven times more.
  function flood(g, seeds, { back, air = 7, max = 1e9 } = {}) {
    const d = new Float32Array(g.size).fill(1e9), q = g.c / 2, B = []; const put = (v, x) => { const b = Math.floor(x / q); (B[b] ||= []).push(v); }; for (const v of seeds) { d[v] = 0; put(v, 0); } const { X, XY, N } = g;
    for (let b = 0; b < B.length; b++) { const l = B[b]; if (!l) continue; for (let i = 0; i < l.length; i++) { const v = l[i], e = d[v]; if (Math.floor(e / q) != b || e > max) continue; const x = v % X, y = Math.floor(v / X) % N[1], z = Math.floor(v / XY); if (!x || !y || !z || x == X - 1 || y == N[1] - 1 || z == N[2] - 1) continue; for (const [s, w] of g.step) { const n = v + s; if (!g.fill[n] && air > 90) continue; const k = e + (g.fill[n] ? w : w * air); if (k < d[n] - 1e-5) { d[n] = k; if (back) back[n] = v; put(n, k); } } } B[b] = null; } return d;
  }
  // Pull a point to the middle of the limb it is in
  function centre(m, p, r = .3, only) { const g = grid(m), k = Math.ceil(r / g.c); let q = p.slice(); for (let it = 0; it < 3; it++) { const c = g.at(...q), s = [0, 0, 0]; let n = 0; for (let z = -k; z <= k; z++) for (let y = -k; y <= k; y++) for (let x = -k; x <= k; x++) { const v = c + x + y * g.X + z * g.XY; if (Math.hypot(x, y, z) > k || !g.fill[v]) continue; const w = g.pos(v); s[0] += w[0]; s[1] += w[1]; s[2] += w[2]; n++; } if (!n) return p.slice(); q = q.map((x, a) => only && !only.includes(a) ? x : s[a] / n); } return q; }

  // ---- first skeleton from the shape alone
  function guess(m, type = 'human') { return type == 'single' ? null : type == 'beast' ? guessBeast(m) : guessHuman(m); }
  const mirror = p => [-p[0], p[1], p[2]];
  function guessHuman(m) {
    const g = grid(m), { X, XY, N, fill, c } = g, P = {}, row = y => Math.min(N[1] - 2, Math.max(1, Math.floor((y - g.o[1]) / c)));
    // filled stretches along x at one height, seen from the front
    const runs = y => { const j = row(y), l = []; let s = -1; for (let i = 0; i <= X; i++) { let f = false; if (i < X) for (let k = 0; k < N[2] && !f; k++) f = !!fill[i + j * X + k * XY]; if (f && s < 0) s = i; if (!f && s >= 0) { l.push([g.o[0] + s * c, g.o[0] + i * c]); s = -1; } } return l; }, mid = l => l.find(r => r[0] < .02 && r[1] > -.02);
    // where the legs part
    let crotch = 0; const leg = []; for (let y = H * .08; y < H * .62; y += c) { const l = runs(y), a = l.filter(r => r[0] > -.02), b = l.filter(r => r[1] < .02); if (!mid(l) && a.length && b.length) { crotch = y; leg.push([(a[0][0] + a[0][1]) / 2, -(b[b.length - 1][0] + b[b.length - 1][1]) / 2, y]); } }
    const legs = crotch > H * .12; if (!legs) crotch = H * .4; let hip = Math.min(crotch + H * (crotch > H * .33 ? .09 : .05), H * .58);
    // the neck: narrow, with something wider below and above. Legs that touch hide the crotch, so usual proportions pull the hips up a little.
    // stretched-out arms are thin seen from the front and do not count as body width
    const tallAt = new Float32Array(X); for (let i = 0; i < X; i++) for (let j = 0; j < N[1]; j++) { let f = false; for (let k = 0; k < N[2] && !f; k++) f = !!fill[i + j * X + k * XY]; if (f) tallAt[i] += c; }
    const prof = [], col = x => tallAt[Math.min(X - 1, Math.max(0, Math.floor((x - g.o[0]) / c)))]; for (let y = hip + H * .12; y < H * .94; y += c) { const q = mid(runs(y)); if (!q) { prof.push([y, 1e9]); continue; } let [a, b] = q; while (a < -c && col(a + c / 2) < H * .2) a += c; while (b > c && col(b - c / 2) < H * .2) b -= c; prof.push([y, b - a]); } const top = l => Math.max(0, ...l.map(q => q[1] > 1e8 ? 0 : q[1])), armY = (() => { if (m.wide < H * .75) return 0; let a = 0, n = 0; for (const x of [m.wide * .3, -m.wide * .3]) { const i = Math.floor((x - g.o[0]) / c); if (tallAt[i] < H * .22) for (let j = 0; j < N[1]; j++) for (let k = 0; k < N[2]; k++) if (fill[i + j * X + k * XY]) { a += g.o[1] + j * c; n++; } } return n ? a / n : 0; })(), pinch = prof.map(([y, w], i) => w > 1e8 || y > H * .9 || y < armY ? 0 : Math.min(top(prof.slice(0, i)), top(prof.slice(i + 1))) / w), best0 = Math.max(...pinch); let cut = null; if (best0 > 1.2) for (let i = prof.length - 2; i > 0 && !cut; i--) if (pinch[i] >= Math.max(1.2, best0 * .7) && pinch[i] >= pinch[i - 1] && pinch[i] >= pinch[i + 1]) cut = prof[i]; const usual = .63 * (cut ? cut[0] : H * .83); if (hip < usual * .95) hip = hip * .6 + usual * .4;
    const inner = y => { const q = leg.filter(k => Math.abs(k[2] - y) < H * .06); return q.length ? q.reduce((s, k) => s + (k[0] + k[1]) / 2, 0) / q.length : m.wide * .14; };
    // half width of the trunk between the crotch and the chest
    const wd = []; for (let y = hip + H * .04; y < hip + H * .2; y += c) { const r = mid(runs(y)); if (r) wd.push(Math.min(-r[0], r[1])); } wd.sort((a, b) => a - b); let half = Math.max(.3, wd[Math.floor(wd.length * .3)] || m.wide * .2);
    // the hand is the cell farthest from the hips on each side; the way back to the hips runs along the arm
    const core = centre(m, [0, hip + .2, 0], .45), back = new Int32Array(g.size).fill(-1); let start = g.at(...core); if (!fill[start]) { let b = 1e9; for (let v = 0; v < g.size; v++) if (fill[v]) { const d = dist(g.pos(v), core); if (d < b) { b = d; start = v; } } } const D = flood(g, [start], { back, air: 99 });
    // anything reached through the neck is head, not arm
    const via = new Uint8Array(g.size), order = []; for (let v = 0; v < g.size; v++) if (fill[v] && D[v] < 1e8) order.push(v); order.sort((a, b) => D[a] - D[b]); for (const v of order) { const p = g.pos(v); via[v] = back[v] >= 0 && via[back[v]] || (cut ? p[1] > cut[0] && Math.abs(p[0]) < cut[1] / 2 + 2 * c : Math.abs(p[0]) < half * .35 && p[1] > hip + H * .32) ? 1 : 0; }
    const arms = [1, -1].map(s => { let b = -1, far = 0; for (let v = 0; v < g.size; v++) if (fill[v] && !via[v] && D[v] < 1e8 && D[v] > far) { const p = g.pos(v); if (p[1] > Math.max(H * .16, crotch * .55) && p[0] * s > half * .75 && (p[1] < H * .86 || p[0] * s > half * 1.6) && !(p[1] < crotch && p[0] * s < inner(p[1]) + (half * .35))) { far = D[v]; b = v; } } if (b < 0) return null; const l = []; for (let v = b; v >= 0; v = back[v]) { const p = g.pos(v); l.push([p[0] * s, p[1], p[2]]); if (p[0] * s < half * .3) break; } return l; });
    let arm = arms.map((l, k) => { if (!l || l.length < 5) return null; const s = k ? -1 : 1, top = l.reduce((a, p) => Math.max(a, p[1]), 0), flat = l[0][0] > half * 2.1; let e = l.findIndex(p => p[0] <= half * (flat ? 1.02 : .95) && p[1] > hip + H * .1); if (e < 3) e = Math.max(3, l.findIndex(p => p[1] >= top - c)); const q = l.slice(0, e + 1), len = [0]; for (let i = 1; i < q.length; i++) len.push(len[i - 1] + dist(q[i], q[i - 1])); const T = len[len.length - 1], at = f => { const i = Math.max(1, len.findIndex(x => x >= T * f)); return q[Math.min(i, q.length - 1)].map((x, a) => a ? x : x * s); }; if (T < H * .12) return null; const sh = at(1); return { len: T, UpperArm: centre(m, sh, .26, [1, 2]), LowerArm: centre(m, at(.56), .26), Hand: centre(m, at(.2), .22), HandTip: at(0) }; });
    if (arm[0] && arm[1] && Math.abs(arm[0].len - arm[1].len) > .35 * Math.max(arm[0].len, arm[1].len)) arm[arm[0].len < arm[1].len ? 0 : 1] = null; arm = arm.map((a, i) => a || (arm[1 - i] && Object.fromEntries(Object.entries(arm[1 - i]).map(([k, v]) => [k, Array.isArray(v) ? mirror(v) : v])))); if (!arm[0]) arm = [1, -1].map(s => ({ UpperArm: [half * s, H * .75, 0], LowerArm: [half * 1.25 * s, H * .58, 0], Hand: [half * 1.35 * s, H * .45, 0], HandTip: [half * 1.4 * s, H * .39, 0] }));
    arm = hanging(g, crotch, cut ? cut[0] : H * .9) || arm;
    const shY = Math.min(H * .93, (arm[0].UpperArm[1] + arm[1].UpperArm[1]) / 2);
    // the neck is the narrowest place above the shoulders
    let neck = cut ? cut[0] : shY + (H - shY) * .22, best = 1e9; if (!cut) for (let y = shY - H * .01; y < shY + (H - shY) * .55; y += c / 2) { const r = mid(runs(y)); if (r && r[1] - r[0] < best - .02) { best = r[1] - r[0]; neck = y; } }
    if (armY) neck = Math.max(neck, Math.min(armY + H * .04, H * .92));
    const set = (n, p, r = .3) => P[n] = centre(m, p, r, [2]); set('LowerTorso', [0, hip + H * .02, 0], .5); set('UpperTorso', [0, hip + (neck - hip) * .24, 0], .5); set('Head', [0, neck, 0]); P.HeadTop = [0, H - .05, P.Head[2]];
    S2.forEach((s, i) => { const k = i ? -1 : 1, lx = y => inner(y) * k; for (const n of CHAIN.Arm) P[s + n] = arm[i][n]; P[s + 'UpperLeg'] = centre(m, [lx(crotch - .1), hip, 0], .3, [2]); P[s + 'LowerLeg'] = centre(m, [lx(hip * .53), hip * .53, 0], .3, legs ? [0, 2] : [2]); P[s + 'Foot'] = centre(m, [lx(H * .1), Math.min(hip * .16, H * .09), P[s + 'LowerLeg'][2]], .25, legs ? [0, 2] : [2]); let z = P[s + 'Foot'][2] - .3; for (let q = 0; q < m.pos.length; q += 3) if (m.pos[q + 1] < H * .05 && m.pos[q] * k > 0) z = Math.min(z, m.pos[q + 2]); P[s + 'Toe'] = [P[s + 'Foot'][0], .08, z]; }); return P;
  }
  // Arms that hang straight down beside the body, often touching it (most blocky Roblox characters): tall stretches at both outer edges.
  // Where the arm ends below, its columns stop; the first column that reaches lower or stops higher belongs to the trunk or a leg.
  function hanging(g, crotch, neck) {
    const { X, XY, N, fill, c } = g, F = (i, j) => { for (let k = 0; k < N[2]; k++) if (fill[i + j * X + k * XY]) return true; return false; }, Y = j => g.o[1] + (j + .5) * c, sides = [];
    for (const s of [1, -1]) {
      const cols = []; for (let i = s > 0 ? X - 1 : 0; s > 0 ? i >= 0 : i < X; i -= s) { const x = (g.o[0] + (i + .5) * c) * s; if (x < 0) break; let best = null, a = -1; for (let j = 0; j <= N[1]; j++) { const f = j < N[1] && F(i, j); if (f && a < 0) a = j; if (!f && a >= 0) { if (!best || j - a > best[1] - best[0]) best = [a, j]; a = -1; } } if (best) cols.push({ x, i, lo: Y(best[0]) - c / 2, hi: Y(best[1] - 1) + c / 2 }); }
      const wide = cols[0]?.x; if (!wide) return null; const out = cols.filter(q => q.x > wide * .8), q0 = out.reduce((a, q) => q.hi - q.lo > a.hi - a.lo ? q : a, out[0]); if (q0.hi - q0.lo < H * .26 || q0.lo < H * .1 || q0.lo > H * .6 || q0.hi > Math.max(neck, H * .8) + H * .06) return null;
      let e = cols.indexOf(q0); while (e + 1 < cols.length && Math.abs(cols[e + 1].lo - q0.lo) < H * .06) e++; let inn = cols[e].x - c / 2; if (inn < wide * .2 || (e + 1 < cols.length ? false : true)) inn = wide * .62;
      // a gap between arm and trunk is an even better edge
      const gaps = []; for (let y = q0.lo + H * .04; y < q0.hi; y += c) { const j = Math.floor((y - g.o[1]) / c); let k = 0; while (k < cols.length && !F(cols[k].i, j)) k++; while (k < cols.length && F(cols[k].i, j)) k++; if (k < cols.length && cols[k].x > wide * .2) gaps.push(cols[k].x + c / 2); } if (gaps.length > 3) { gaps.sort((a, b) => a - b); inn = Math.max(inn, gaps[gaps.length >> 1]); } if (wide - inn < c * 1.2 || wide - inn > wide * .7) return null;
      const hi = Math.min(neck, cols.filter(q => q.x > inn).reduce((a, q) => Math.max(a, q.hi), 0)), lo = q0.lo, w = Math.min(wide - inn, (hi - lo) * .5), at = y => { const j = Math.floor((y - g.o[1]) / c); let x = 0, z = 0, n = 0; for (const q of cols) if (q.x > inn) for (let k = 0; k < N[2]; k++) if (fill[q.i + j * X + k * XY]) { x += q.x; z += g.o[2] + (k + .5) * c; n++; } return n ? [x / n * s, y, z / n] : [(inn + wide) / 2 * s, y, 0]; }, S = at(hi - w * .45), T = at(lo + c), y = f => S[1] + (T[1] - S[1]) * f; sides.push({ UpperArm: S, LowerArm: at(y(.45)), Hand: at(y(.82)), HandTip: T, lo, hi });
    }
    const [a, b] = sides; return Math.abs(a.lo - b.lo) < H * .12 && Math.abs(a.hi - b.hi) < H * .12 ? sides : null;
  }
  function guessBeast(m) {
    const g = grid(m), p = m.pos, Z = m.deep / 2, P = {}, low = {}; for (let i = 0; i < p.length; i += 3) if (p[i + 1] < H * .12) (low[(p[i + 2] >= 0 ? 'B' : 'F') + (p[i] >= 0 ? 0 : 1)] ||= []).push([Math.abs(p[i]), p[i + 2]]);
    // where each foot stands; an animal caught mid-step has four different places
    const av = (k, d) => { const l = low[k] || low[k[0] + (1 - k[1])]; return l ? [0, 1].map(a => l.reduce((s, q) => s + q[a], 0) / l.length) : d; }, feet = { F: [0, 1].map(i => av('F' + i, [.5, -Z * .4])), B: [0, 1].map(i => av('B' + i, [.5, Z * .4])) }, F = lerp(...feet.F, .5), B = lerp(...feet.B, .5);
    // belly and back heights along the body
    const span = z => { let a = 0, b = 0; for (let y = .1; y < H; y += g.c) if (g.fill[g.at(0, y, z)]) { a ||= y; b = y; } return a ? [a, b] : null; }, body = span((F[1] + B[1]) / 2) || [H * .4, H * .7], top = Math.min(body[1], body[0] + H * .12), mid = (body[0] + body[1]) / 2;
    let head = [0, mid, -Z]; for (let i = 0; i < p.length; i += 3) if (p[i + 1] > body[0] * .8 && p[i + 2] <= head[2] + .02) head = [0, p[i + 1], p[i + 2]]; const neck = [0, Math.max(mid, Math.min(head[1], body[1])), F[1] + (head[2] - F[1]) * .38]; P.LowerTorso = centre(m, [0, mid, B[1] - .1], .4, [1]); P.UpperTorso = centre(m, [0, mid, (F[1] * .45 + B[1] * .55)], .4, [1]); P.Head = centre(m, neck, .4, [1]); P.HeadTop = [0, head[1], head[2]];
    const back = new Int32Array(g.size).fill(-1), D = flood(g, [g.at(...P.UpperTorso)], { back, air: 99 });
    S2.forEach((s, i) => { const k = i ? -1 : 1; for (const [c, l, mid] of [[CHAIN.Arm, feet.F[i], F], [CHAIN.Leg, feet.B[i], B]]) { const x = Math.max(.12, l[0]), z = l[1], z0 = mid[1] + (z - mid[1]) * .3; P[s + c[0]] = [Math.max(x, m.wide * .12) * k, top, z0]; P[s + c[3]] = [x * k, .08, z - .3];
      // the way from the foot up to the trunk runs through the leg
      let v = -1, near = 1e9; for (let q = 0; q < g.size; q++) if (g.fill[q] && D[q] < 1e8) { const w = g.pos(q), e = Math.hypot(w[0] - x * k, w[1] - .15, w[2] - z); if (e < near) { near = e; v = q; } } const way = []; for (; v >= 0; v = back[v]) { const w = g.pos(v); way.push(w); if (w[1] > top) break; } const at = y => { const w = way.find(q => q[1] >= y) || [x * k, y, z]; return centre(m, [w[0], y, w[2]], Math.min(.25, x), [0, 2]); }; P[s + c[1]] = at(top * .52); P[s + c[2]] = at(top * .17); } }); return P;
  }
  // The skeleton inside the file, completed where it has no bone
  function fromFile(m, joints) {
    const g = guess(m) || {}, P = {}; for (const n of POINTS) if (joints[n]) P[n] = joints[n].slice(); const tag = new Map(), W = weld(m); m.tag.forEach((n, i) => { if (n) { if (!tag.has(n)) tag.set(n, []); tag.get(n).push(i); } }); const box = (n, f) => { let b = null; for (const i of tag.get(n) || []) for (let v = 0; v < 3; v++) { const q = [m.pos[i * 9 + v * 3], m.pos[i * 9 + v * 3 + 1], m.pos[i * 9 + v * 3 + 2]]; if (!b || f(q) > f(b)) b = q; } return b; };
    P.LowerTorso ||= g.LowerTorso; P.Head ||= g.Head; if (!P.UpperTorso || P.UpperTorso[1] > P.Head[1] - .3) P.UpperTorso = lerp(P.LowerTorso, P.Head, .25); const t = box('Head', q => q[1]); P.HeadTop = [P.Head[0], Math.max(P.Head[1] + .3, t ? t[1] : H), P.Head[2]];
    for (const s of S2) { for (const [c, hold] of [[CHAIN.Arm, 'LowerArm'], [CHAIN.Leg, 'LowerLeg']]) { const a = P[s + c[0]] ||= g[s + c[0]]; P[s + c[2]] ||= P[s + c[1]] ? lerp(a, P[s + c[1]], 1.9) : g[s + c[2]]; P[s + c[1]] ||= lerp(a, P[s + c[2]], .5); } const e = P[s + 'LowerArm'], h = P[s + 'Hand'], d = h.map((x, i) => x - e[i]), L = Math.hypot(...d) || 1, tip = box(s + 'Hand', q => (q[0] - h[0]) * d[0] + (q[1] - h[1]) * d[1] + (q[2] - h[2]) * d[2]), far = tip ? Math.max(.12, ((tip[0] - h[0]) * d[0] + (tip[1] - h[1]) * d[1] + (tip[2] - h[2]) * d[2]) / L) : .3; P[s + 'HandTip'] = h.map((x, i) => x + d[i] / L * far); const f = P[s + 'Foot'], toe = box(s + 'Foot', q => -q[2]); P[s + 'Toe'] = [f[0], Math.min(f[1], .1), toe ? Math.min(toe[2], f[2] - .1) : f[2] - .35]; } return P;
  }

  // ---- which bones move which corner: [index, weight] x4 for every corner of every triangle
  function bones(P, type) {
    const o = Object.fromEntries(NAMES.map(n => [n, []])), a = P.RightUpperArm, b = P.LeftUpperArm, c = P.RightUpperLeg, d = P.LeftUpperLeg, sm = lerp(a, b, .5), hm = lerp(c, d, .5); o.LowerTorso.push([P.LowerTorso, P.UpperTorso], [lerp(hm, c, .7), lerp(hm, d, .7)]); o.UpperTorso.push([P.UpperTorso, P.Head], [lerp(sm, a, .72), lerp(sm, b, .72)]); o.Head.push([P.Head, P.HeadTop]);
    // the sides of the trunk, so a broad chest is not taken for an arm
    if (type != 'beast') for (const [s, h] of [[a, c], [b, d]]) { const top = lerp(sm, s, .74), low = lerp(hm, h, .95), k = Math.min(.95, Math.max(.05, (top[1] - P.UpperTorso[1]) / Math.max(.1, top[1] - low[1]))), w = lerp(top, low, k); o.UpperTorso.push([top, w]); o.LowerTorso.push([w, low]); }
    for (const s of S2) for (const l of [CHAIN.Arm, CHAIN.Leg]) for (let i = 0; i < 3; i++) o[s + l[i]].push([P[s + l[i]], P[s + l[i + 1]]]); return o;
  }
  const seg = (x, y, z, [a, b]) => { const u = b[0] - a[0], v = b[1] - a[1], w = b[2] - a[2], t = Math.min(1, Math.max(0, ((x - a[0]) * u + (y - a[1]) * v + (z - a[2]) * w) / Math.max(1e-9, u * u + v * v + w * w))); return Math.hypot(x - a[0] - u * t, y - a[1] - v * t, z - a[2] - w * t); };
  const top4 = (row, o, I, W, at) => { const l = []; for (let b = 0; b < 15; b++) if (row[o + b] > .02) l.push([row[o + b], b]); l.sort((a, b) => b[0] - a[0]); if (!l.length) l.push([1, 1]); const s = l.slice(0, 4).reduce((q, x) => q + x[0], 0); for (let i = 0; i < 4; i++) { I[at + i] = l[i] ? l[i][1] : 0; W[at + i] = l[i] ? l[i][0] / s : 0; } };
  function weights(m, P, type, own) {
    const key = own ? 'own' : type + JSON.stringify(P); if (m.wcache?.key == key) return m.wcache; const nc = m.pos.length / 3, I = new Uint8Array(nc * 4), W = new Float32Array(nc * 4);
    if (type == 'single') { for (let i = 0; i < nc; i++) { I[i * 4] = IX.UpperTorso; W[i * 4] = 1; } return m.wcache = { key, I, W }; }
    const wd = weld(m);
    if (own) {
      // the file's own weights, or one part per triangle when its pieces are only named
      if (m.cw) { const R = new Float32Array(wd.n * 15); for (let i = 0; i < nc; i++) for (let b = 0; b < 15; b++) R[wd.id[i] * 15 + b] += m.cw[i * 15 + b]; for (let i = 0; i < nc; i++) top4(R, wd.id[i] * 15, I, W, i * 4); }
      else for (let t = 0; t < nc / 3; t++) { const n = m.tag[t] || nearest(P, m.pos, t * 9); for (let v = 0; v < 3; v++) { I[(t * 3 + v) * 4] = IX[n]; W[(t * 3 + v) * 4] = 1; } } return m.wcache = { key, I, W };
    }
    const g = grid(m), B = bones(P, type), R = new Float32Array(wd.n * 15), dd = new Float32Array(15), F = NAMES.map(n => { const s = new Set(); for (const [a, b] of B[n]) { const k = Math.max(1, Math.ceil(dist(a, b) / g.c * 1.5)); for (let i = 0; i <= k; i++) s.add(g.at(...lerp(a, b, i / k))); } return flood(g, s, { max: 3.2 }); });
    for (let i = 0; i < wd.n; i++) { const x = wd.p[i * 3], y = wd.p[i * 3 + 1], z = wd.p[i * 3 + 2], v = g.at(x, y, z); let lo = 1e9, k = 0; for (let b = 0; b < 15; b++) { let e = 1e9; for (const s of B[NAMES[b]]) e = Math.min(e, seg(x, y, z, s)); const f = F[b][v]; dd[b] = f <= e * 1.3 + 2.3 * g.c ? e : Math.min(f, 50); if (dd[b] < lo) { lo = dd[b]; k = b; } } let s = 0; for (let b = 0; b < 15; b++) if (near[k][b]) { const w = ((lo + .03) / (dd[b] + .03)) ** 5; R[i * 15 + b] = w; s += w; } for (let b = 0; b < 15; b++) R[i * 15 + b] /= s; }
    islands(m, wd, R, type, (i, group) => { let k = -1, e = 1e9; NAMES.forEach((n, b) => { if (GROUP[b] == group) for (const s of B[n]) { const q = seg(wd.p[i * 3], wd.p[i * 3 + 1], wd.p[i * 3 + 2], s); if (q < e) { e = q; k = b; } } }); return k; });
    // even the seams out along the surface
    const deg = new Uint16Array(wd.n); let A = R; for (let it = 0; it < 4; it++) { const Q = new Float32Array(A.length); deg.fill(0); for (let t = 0; t < nc; t += 3) { const q = [wd.id[t], wd.id[t + 1], wd.id[t + 2]]; for (let e = 0; e < 3; e++) { const a = q[e] * 15, b = q[(e + 1) % 3] * 15; for (let k = 0; k < 15; k++) { Q[a + k] += A[b + k]; Q[b + k] += A[a + k]; } deg[q[e]]++; deg[q[(e + 1) % 3]]++; } } for (let i = 0; i < wd.n; i++) for (let k = 0; k < 15; k++) Q[i * 15 + k] = deg[i] ? A[i * 15 + k] * .5 + Q[i * 15 + k] / deg[i] * .5 : A[i * 15 + k]; A = Q; }
    for (let i = 0; i < nc; i++) top4(A, wd.id[i] * 15, I, W, i * 4); return m.wcache = { key, I, W };
  }
  // A model made of separate pieces: an arm piece should not drag the chest along, nor the other way round.
  // A limb loses its small share of a piece when most of that limb is in other pieces.
  const GROUP = NAMES.map(n => n == 'Head' ? 0 : /Torso/.test(n) ? 1 : (/Arm|Hand/.test(n) ? 2 : 3) + (n[0] == 'L' ? 2 : 0));
  function islands(m, wd, R, type, pick) {
    const up = Int32Array.from({ length: wd.n }, (_, i) => i), top = i => { while (up[i] != i) i = up[i] = up[up[i]]; return i; }, nc = m.pos.length / 3; for (let t = 0; t < nc; t += 3) { const a = top(wd.id[t]); up[top(wd.id[t + 1])] = a; up[top(wd.id[t + 2])] = a; }
    const S = new Map(), all = new Float64Array(6), p = m.pos; for (let t = 0; t < nc; t += 3) { const i = t * 3, u = [0, 1, 2].map(a => p[i + 3 + a] - p[i + a]), v = [0, 1, 2].map(a => p[i + 6 + a] - p[i + a]), A = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) + 1e-9, k = top(wd.id[t]); let s = S.get(k); if (!s) S.set(k, s = new Float64Array(6)); for (let q = 0; q < 3; q++) for (let b = 0; b < 15; b++) { const w = R[wd.id[t + q] * 15 + b] * A; s[GROUP[b]] += w; all[GROUP[b]] += w; } }
    if (S.size < 2 || S.size > 16) return; const cut = new Map(); for (const [k, s] of S) { const sum = s.reduce((a, b) => a + b), main = s.indexOf(Math.max(...s)), off = [...s].map((x, g) => g != main && x > 0 && x < sum * .4 && x < all[g] * .3); if (off.some(x => x)) cut.set(k, [off, main]); }
    for (let i = 0; i < wd.n; i++) { const q = cut.get(top(i)); if (!q) continue; let s = 0; for (let b = 0; b < 15; b++) { if (q[0][GROUP[b]]) R[i * 15 + b] = 0; s += R[i * 15 + b]; } if (s < .02) { for (let b = 0; b < 15; b++) R[i * 15 + b] = 0; R[i * 15 + pick(i, q[1])] = 1; } else for (let b = 0; b < 15; b++) R[i * 15 + b] /= s; }
  }
  const nearest = (P, p, i) => { const q = [0, 1, 2].map(a => (p[i + a] + p[i + 3 + a] + p[i + 6 + a]) / 3), B = bones(P); let b = 'UpperTorso', d = 1e9; for (const n in B) for (const s of B[n]) { const e = seg(...q, s); if (e < d) { d = e; b = n; } } return b; };

  // ---- rest pose: Roblox animations expect straight arms that hang down. Returns a matrix per part and the moved skeleton.
  function rest(m, P, type, w, out) {
    const M = {}, Q = Object.fromEntries(Object.entries(P).map(([k, v]) => [k, V(...v)])), D = {}; if (type != 'human') return { M, Q, D };
    for (const s of S2) {
      const g = s == 'Right' ? 1 : -1, S = Q[s + 'UpperArm'].clone(), E = Q[s + 'LowerArm'].clone(), W = Q[s + 'Hand'].clone(), T = Q[s + 'HandTip'].clone(), reach = S.distanceTo(E) + E.distanceTo(T), was = Math.atan2((W.x - S.x) * g, Math.max(.01, S.y - W.y)) * 180 / Math.PI; let a = out;
      // keep the arms clear of a wide body
      if (a === undefined) { let thick = [], need = []; for (let i = 0; i < m.pos.length / 3; i += 3) { const n = NAMES[w.I[i * 4]], x = m.pos[i * 3] * g, y = m.pos[i * 3 + 1]; if (n == s + 'LowerArm') thick.push(seg(m.pos[i * 3], y, m.pos[i * 3 + 2], [P[s + 'LowerArm'], P[s + 'Hand']])); else if (/Torso|UpperLeg/.test(n) && x > 0 && y < S.y - .5 && y > S.y - reach) need.push([x, S.y - y]); } thick.sort((p, q) => p - q); const r = (thick[Math.floor(thick.length * .7)] || .2) * .8, deg = need.map(([x, y]) => Math.atan2(x + r - S.x * g, y) * 180 / Math.PI).sort((p, q) => p - q); a = Math.max(3, Math.min(48, deg[Math.floor(deg.length * .96)] || 3, Math.max(5, was))); }
      D[s] = a; const dir = V(Math.sin(a * Math.PI / 180) * g, -Math.cos(a * Math.PI / 180), 0), turn = (from, to, at) => { const q = new THREE.Quaternion().setFromUnitVectors(to.clone().sub(from).normalize(), dir); return V().copy(at).sub(from.clone().applyQuaternion(q)), new THREE.Matrix4().compose(at.clone().sub(from.clone().applyQuaternion(q)), q, V(1, 1, 1)); };
      if (S.distanceTo(E) < .02 || E.distanceTo(W) < .02) continue; M[s + 'UpperArm'] = turn(S, E, S); const E2 = S.clone().addScaledVector(dir, S.distanceTo(E)); M[s + 'LowerArm'] = turn(E, W, E2); M[s + 'Hand'] = M[s + 'LowerArm']; Q[s + 'LowerArm'] = E2; Q[s + 'Hand'] = W.clone().applyMatrix4(M[s + 'LowerArm']); Q[s + 'HandTip'] = T.applyMatrix4(M[s + 'LowerArm']);
    } return { M, Q, D };
  }
  // Every corner in the rest pose, with soft normals that keep hard edges
  function bake(m, w, M) {
    const n = m.pos.length / 3, P = new Float32Array(n * 3), v = V(), q = V(), id = weld(m).id, mats = NAMES.map(k => M[k]); for (let i = 0; i < n; i++) { v.set(m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]); let x = 0, y = 0, z = 0; for (let k = 0; k < 4; k++) { const u = w.W[i * 4 + k]; if (!u) continue; const A = mats[w.I[i * 4 + k]]; q.copy(v); if (A) q.applyMatrix4(A); x += q.x * u; y += q.y * u; z += q.z * u; } P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z; }
    return { P, N: normals(P, id, weld(m).n, m.flat) };
  }
  function normals(P, id, count, flat) { const n = P.length / 3, S = new Float32Array(count * 3), F = new Float32Array(n), N = new Float32Array(n * 3); for (let i = 0; i < n; i += 3) { const a = i * 3, ux = P[a + 3] - P[a], uy = P[a + 4] - P[a + 1], uz = P[a + 5] - P[a + 2], vx = P[a + 6] - P[a], vy = P[a + 7] - P[a + 1], vz = P[a + 8] - P[a + 2], f = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; for (let k = 0; k < 3; k++) { F[i + k] = f[k]; for (let c = 0; c < 3; c++) S[id[i + c] * 3 + k] += f[k]; } } for (let i = 0; i < n; i++) { const t = i - i % 3, f = [F[t], F[t + 1], F[t + 2]], l = Math.hypot(...f) || 1, s = [0, 1, 2].map(k => S[id[i] * 3 + k]), L = Math.hypot(...s) || 1, soft = (f[0] * s[0] + f[1] * s[1] + f[2] * s[2]) / l / L > (flat ? .87 : .6); for (let k = 0; k < 3; k++) N[i * 3 + k] = soft ? s[k] / L : f[k] / l; } return N; }
  function geometry(m, P, N) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); if (m.map) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(m.uv), 2)); else g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(m.col), 3)); return g; }
  // The body as it came, for the skeleton editor and for pictures
  const still = m => { const P = new Float32Array(m.pos); return geometry(m, P, normals(P, weld(m).id, weld(m).n, m.flat)); };
  // ---- pictures for the AI: front and side with a 0-100 grid, or one good-looking three-quarter view
  let cam3; function photo(m, chart) {
    const S = 760, L = Math.max(H, m.wide, m.deep) * 1.1, gl = cam3 ||= new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); gl.setPixelRatio(1); gl.setSize(S, S, false); gl.outputEncoding = THREE.LinearEncoding; gl.setClearColor('#3a3a46'); const sc = new THREE.Scene(), body = new THREE.Mesh(still(m), new THREE.MeshLambertMaterial(m.map ? { map: m.map, side: THREE.DoubleSide } : { vertexColors: true, side: THREE.DoubleSide })), sun = new THREE.DirectionalLight('#fff', .55); sc.add(body, new THREE.AmbientLight('#fff', .62), sun);
    const c = document.createElement('canvas'), views = chart ? [[0, 0, -1], [1, 0, 0]] : [[.55, .2, -1]]; c.width = S * views.length; c.height = S; const x = c.getContext('2d'); views.forEach((d, i) => { const q = new THREE.OrthographicCamera(-L / 2, L / 2, L / 2, -L / 2, .1, 200), at = V(0, H / 2, 0); q.position.copy(at).addScaledVector(V(...d).normalize(), 60); q.lookAt(at); sun.position.copy(q.position).add(V(20, 30, 0)); gl.render(sc, q); x.drawImage(gl.domElement, i * S, 0); });
    if (chart) { x.font = '600 15px sans-serif'; x.textBaseline = 'top'; for (const o of [0, S]) { for (let k = 0; k <= 10; k++) { const p = k * S / 10; x.strokeStyle = k % 5 ? '#ffffff38' : '#ffe08a90'; x.beginPath(); x.moveTo(o + p, 0); x.lineTo(o + p, S); x.moveTo(o, p); x.lineTo(o + S, p); x.stroke(); x.fillStyle = '#fff'; if (k < 10) { x.fillText(k * 10, o + p + 3, 3); if (k) x.fillText(k * 10, o + 3, p + 3); } } x.font = '700 18px sans-serif'; x.fillText(o ? 'SIDE' : 'FRONT', o + S / 2 - 28, S - 26); x.font = '600 15px sans-serif'; } x.fillStyle = '#000'; x.fillRect(S - 1, 0, 3, S); }
    body.geometry.dispose(); return new Promise(ok => c.toBlob(b => ok(b), 'image/jpeg', .9));
  }
  // The AI names points the way people do and gives [x, y] on the front picture and x on the side picture
  const WORDS = { hips: 'LowerTorso', waist: 'UpperTorso', neck: 'Head', headTop: 'HeadTop', ...Object.fromEntries(S2.flatMap(s => [['Shoulder', 'UpperArm'], ['Elbow', 'LowerArm'], ['Wrist', 'Hand'], ['HandTip', 'HandTip'], ['Hip', 'UpperLeg'], ['Knee', 'LowerLeg'], ['Ankle', 'Foot'], ['Toe', 'Toe']].map(([w, n]) => [s.toLowerCase() + w, s + n]))) };
  function fromAI(m, got) {
    const type = ['human', 'beast', 'single'].includes(got?.body) ? got.body : 'human', turn = { front: 0, left: 1, back: 2, right: 3 }[got?.facing] || 0; if (type == 'single') return { type, turn, pts: undefined }; const L = Math.max(H, m.wide, m.deep) * 1.1, P = {}; let n = 0; for (const w in WORDS) { const q = got?.points?.[w]; if (!Array.isArray(q) || q.length < 2 || !q.every(v => Number.isFinite(+v))) continue; P[WORDS[w]] = [(50 - q[0]) / 100 * L, H / 2 + (50 - q[1]) / 100 * L, q.length > 2 ? (50 - q[2]) / 100 * L : NaN]; n++; } if (n < 14) throw Error('The AI could not find enough joints. Try again, or move the skeleton yourself.');
    return { type, turn, P };
  }
  // After the body was turned: fill gaps from the shape, put sides right, sit every joint in the middle of its limb
  function settle(m, { type, turn, P }) {
    const g = guess(m, type), o = {}; for (const n of POINTS) { let p = P[n]; if (p) { let [x, y, z] = p; if (!Number.isFinite(z)) z = 0; p = turn == 1 ? [z, y, -x] : turn == 2 ? [-x, y, -z] : turn == 3 ? [-z, y, x] : [x, y, z]; } else p = g[n]; o[n] = p.slice(); }
    const side = ['UpperArm', 'LowerArm', 'UpperLeg', 'LowerLeg'].reduce((s, n) => s + o['Right' + n][0] - o['Left' + n][0], 0); if (side < 0) for (const n of [...CHAIN.Arm, ...CHAIN.Leg]) [o['Right' + n], o['Left' + n]] = [o['Left' + n], o['Right' + n]];
    for (const n of POINTS) if (/LowerArm|Hand$|LowerLeg|Foot/.test(n)) o[n] = centre(m, o[n], .2); else if (!/Tip|Toe|Top/.test(n)) o[n] = centre(m, o[n], .3, type == 'beast' ? [1] : [2]); return cleanPts(o);
  }
  // Keep only complete, finite points inside a sensible box
  const cleanPts = p => p && typeof p == 'object' && POINTS.every(n => Array.isArray(p[n]) && p[n].length == 3 && p[n].every(x => Number.isFinite(x) && Math.abs(x) < 40)) ? Object.fromEntries(POINTS.map(n => [n, p[n].map(Core.R3)])) : undefined;
  return { POINTS, LINKS, NAMES, IX, guess, fromFile, weights, rest, bake, still, geometry, centre, weld, grid, forget, cleanPts, dist, photo, WORDS, fromAI, settle };
})();
if (typeof module !== 'undefined') module.exports = Skin;
