// Soft bodies for creatures: blends simple shapes into one smooth sculpt, cuts it into one closed mesh per bone, and paints it texel by texel.
'use strict';
var Flesh = (() => {
  const { sin, cos, PI, min, max, abs, hypot, floor, sqrt, ceil } = Math, cl = (x, a, b) => max(a, min(b, x)), mix = (a, b, k) => a + (b - a) * k, st = (a, b, x) => { x = cl((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
  // ---- shapes: each is a distance function of (x, y, z) with a box around it
  const box = (c, r) => [c[0] - r, c[1] - r, c[2] - r, c[0] + r, c[1] + r, c[2] + r];
  const turned = (c, rot, f) => { if (!rot) return (x, y, z) => f(x - c[0], y - c[1], z - c[2]); const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot.map(a => a * PI / 180))).elements; return (x, y, z) => { x -= c[0]; y -= c[1]; z -= c[2]; return f(x * m[0] + y * m[1] + z * m[2], x * m[4] + y * m[5] + z * m[6], x * m[8] + y * m[9] + z * m[10]); }; };
  const ball = (c, r, { k = .08, rot } = {}) => { if (!Array.isArray(r)) r = [r, r, r]; const [a, b, d] = r, m = min(a, b, d); return { k, b: box(c, max(a, b, d)), f: turned(c, rot, (x, y, z) => { const p = hypot(x / a, y / b, z / d), q = hypot(x / a / a, y / b / b, z / d / d); return q < 1e-6 ? -m : p * (p - 1) / q; }) }; };
  const brick = (c, h, r, { k = .08, rot } = {}) => ({ k, b: box(c, hypot(...h) + r), f: turned(c, rot, (x, y, z) => { const a = abs(x) - h[0], b = abs(y) - h[1], d = abs(z) - h[2]; return hypot(max(a, 0), max(b, 0), max(d, 0)) + min(max(a, b, d), 0) - r; }) });
  const cone = (a, b, ra, rb, { k = .06, flat = 1, side } = {}) => {
    const u = b.map((v, i) => v - a[i]), L = u[0] * u[0] + u[1] * u[1] + u[2] * u[2] || 1e-9, R = max(ra, rb), bb = [0, 1, 2].map(i => min(a[i], b[i]) - R).concat([0, 1, 2].map(i => max(a[i], b[i]) + R));
    if (flat == 1) return { k, b: bb, f: (x, y, z) => { x -= a[0]; y -= a[1]; z -= a[2]; const h = cl((x * u[0] + y * u[1] + z * u[2]) / L, 0, 1); return hypot(x - u[0] * h, y - u[1] * h, z - u[2] * h) - mix(ra, rb, h); } };
    // flattened: thin across `side` x axis. For ears and fins
    const l = sqrt(L), d = u.map(v => v / l), s0 = side || [1, 0, 0], q = s0[0] * d[0] + s0[1] * d[1] + s0[2] * d[2], s1 = s0.map((v, i) => v - d[i] * q), sl = hypot(...s1), s = s1.map(v => v / sl), n = [d[1] * s[2] - d[2] * s[1], d[2] * s[0] - d[0] * s[2], d[0] * s[1] - d[1] * s[0]];
    return { k, b: bb, f: (x, y, z) => { x -= a[0]; y -= a[1]; z -= a[2]; const h = cl((x * u[0] + y * u[1] + z * u[2]) / L, 0, 1); x -= u[0] * h; y -= u[1] * h; z -= u[2] * h; const e = (x * n[0] + y * n[1] + z * n[2]) / flat, w = x * s[0] + y * s[1] + z * s[2], t = x * d[0] + y * d[1] + z * d[2]; return (hypot(w, e, t) - mix(ra, rb, h)) * flat; } };
  };
  const chain = (P, R, o) => P.slice(1).map((p, i) => cone(P[i], p, R[i], R[i + 1], o));
  const cut = s => ({ ...s, cut: 1 }), both = f => [f(-1), f(1)];
  const join = L => (x, y, z) => { let d = 9, far = 9; for (let i = 0; i < L.length; i++) { const s = L[i], k = s.k, B = s.b; if (!s.cut) { const g = max(B[0] - x, x - B[3], B[1] - y, y - B[4], B[2] - z, z - B[5]); if (g > d + k) continue; if (g > .45) { if (g < far) far = g; continue; } } const e = s.f(x, y, z); if (s.cut) { const h = max(k - abs(d + e), 0) / k; d = max(d, -e) + h * h * k / 4; } else { const h = max(k - abs(d - e), 0) / k; d = min(d, e) - h * h * k / 4; } } return d < far ? d : far; };

  // ---- meshing: one vertex per crossed cell, pulled onto the surface
  function nets(f, B, h) {
    const n = [0, 1, 2].map(i => max(2, ceil((B[i + 3] - B[i]) / h) + 3)), [X, Y, Z] = n, o = [B[0] - h, B[1] - h, B[2] - h], D = new Float32Array(X * Y * Z), at = (i, j, k) => i + X * (j + Y * k); for (let k = 0; k < Z; k++) for (let j = 0; j < Y; j++) for (let i = 0; i < X; i++) D[at(i, j, k)] = f(o[0] + i * h, o[1] + j * h, o[2] + k * h);
    const id = new Int32Array(X * Y * Z).fill(-1), V = [], N = [], Q = [], grad = (x, y, z) => { const e = h * .22, a = f(x + e, y, z) - f(x - e, y, z), b = f(x, y + e, z) - f(x, y - e, z), c = f(x, y, z + e) - f(x, y, z - e), l = hypot(a, b, c) || 1; return [a / l, b / l, c / l]; };
    for (let k = 0; k < Z - 1; k++) for (let j = 0; j < Y - 1; j++) for (let i = 0; i < X - 1; i++) { let c = 0, x = 0, y = 0, z = 0, m = 0; for (let q = 0; q < 8; q++) if (D[at(i + (q & 1), j + (q >> 1 & 1), k + (q >> 2))] < 0) m++; if (!m || m == 8) continue;
      for (let q = 0; q < 8; q++) for (const b of [1, 2, 4]) { if (q & b) continue; const r = q | b, d0 = D[at(i + (q & 1), j + (q >> 1 & 1), k + (q >> 2))], d1 = D[at(i + (r & 1), j + (r >> 1 & 1), k + (r >> 2))]; if (d0 < 0 == d1 < 0) continue; const t = d0 / (d0 - d1); x += (q & 1) + (b == 1 ? t : 0); y += (q >> 1 & 1) + (b == 2 ? t : 0); z += (q >> 2) + (b == 4 ? t : 0); c++; }
      let p = [o[0] + (i + x / c) * h, o[1] + (j + y / c) * h, o[2] + (k + z / c) * h], g; for (let r = 0; r < 2; r++) { g = grad(...p); const d = cl(f(...p), -h * .5, h * .5); p = [p[0] - g[0] * d, p[1] - g[1] * d, p[2] - g[2] * d]; } id[at(i, j, k)] = V.length; V.push(p); N.push(grad(...p)); }
    for (let k = 1; k < Z - 1; k++) for (let j = 1; j < Y - 1; j++) for (let i = 1; i < X - 1; i++) { const a = D[at(i, j, k)] < 0; for (const [e, u, v] of [[0, 1, 2], [1, 2, 0], [2, 0, 1]]) { const s = [i, j, k]; s[e]++; if (a == D[at(...s)] < 0) continue; const c = (du, dv) => { const q = [i, j, k]; q[u] -= du; q[v] -= dv; return id[at(...q)]; }, q = [c(1, 1), c(0, 1), c(0, 0), c(1, 0)]; if (q.some(w => w < 0)) continue; Q.push(a ? q : q.reverse()); } }
    return { V, N, Q };
  }

  // ---- a body under construction
  function body() {
    const skin = [], own = {}, solids = [];
    return {
      add(bone, ...L) { for (const s of L.flat(9)) { skin.push(s); (own[bone] ||= []).push(s); } }, solid(bone, L, tag, h) { solids.push([bone, [L].flat(9), tag, h]); }, get field() { return join(skin); },
      // quads of every bone: { bone, tag, V, N, Q, A } where A is how open to the sky each point is
      mesh(size, margin = .035) {
        const W = join(skin), out = [], ao = (p, n) => { let a = 0, w = 1; for (const d of [.03, .08, .17]) { const q = W(p[0] + n[0] * d, p[1] + n[1] * d, p[2] + n[2] * d); a += max(0, d - q) / d * w; w *= .7; } return 1 - min(.72, a * .5); };
        const run = (bone, tag, L, f, h) => { const B = [9, 9, 9, -9, -9, -9]; for (const s of L) if (!s.cut) for (let i = 0; i < 3; i++) { B[i] = min(B[i], s.b[i] - margin - s.k * .3); B[i + 3] = max(B[i + 3], s.b[i + 3] + margin + s.k * .3); } const m = nets(f, B, h); m.bone = bone; m.tag = tag; m.A = m.V.map((p, i) => ao(p, m.N[i])); if (m.Q.length) out.push(m); };
        for (const b in own) { const O = join(own[b]); run(b, 'skin', own[b], (x, y, z) => { const o = O(x, y, z) - margin; return o > .12 ? o : max(o, W(x, y, z) + .011 * st(-margin * .8, -margin * .1, o)); }, typeof size == 'function' ? size(b) : size); } for (const [b, L, tag, h] of solids) run(b, tag, L, join(L), h); return out;
      },
    };
  }

  // ---- one picture for all quads: every quad owns a square, every texel asks `paint(p, n, mesh, ao)` for [r, g, b, glow]
  function atlas(list, paint, size = 1536) {
    const total = list.reduce((a, m) => a + m.Q.length, 0), side = ceil(sqrt(total)), c = floor(size / side), cv = document.createElement('canvas'), gv = document.createElement('canvas'); cv.width = cv.height = gv.width = gv.height = size; const x = cv.getContext('2d'), I = x.createImageData(size, size), O = new Uint32Array(I.data.buffer), gx = gv.getContext('2d'), G = gx.createImageData(size, size), GO = new Uint32Array(G.data.buffer), p = [0, 0, 0], n = [0, 0, 0]; let q = 0, lit = 0; GO.fill(0xff000000); O.fill(0xff808080);
    for (const m of list) { m.uv = []; for (const [a, b, d, e] of m.Q) { const X = q % side * c, Y = floor(q / side) * c; q++; const s = .75 / size; m.uv.push([X / size + s, Y / size + s, (X + c) / size - s, (Y + c) / size - s]); const Va = m.V[a], Vb = m.V[b], Vd = m.V[d], Ve = m.V[e], Na = m.N[a], Nb = m.N[b], Nd = m.N[d], Ne = m.N[e];
      for (let j = 0; j < c; j++) for (let i = 0; i < c; i++) { const u = cl((i - .25) / (c - 1.5), 0, 1), v = cl((j - .25) / (c - 1.5), 0, 1), wa = 1 - max(u, v), wb = max(0, u - v), wd = min(u, v), we = max(0, v - u); for (let t = 0; t < 3; t++) { p[t] = Va[t] * wa + Vb[t] * wb + Vd[t] * wd + Ve[t] * we; n[t] = Na[t] * wa + Nb[t] * wb + Nd[t] * wd + Ne[t] * we; } const r = paint(p, n, m, m.A[a] * wa + m.A[b] * wb + m.A[d] * wd + m.A[e] * we), o = (Y + j) * size + X + i; O[o] = 0xff000000 | cl(r[2], 0, 1) * 255 << 16 | cl(r[1], 0, 1) * 255 << 8 | cl(r[0], 0, 1) * 255; if (r[3] > 0) { lit = 1; const g = r[3]; GO[o] = 0xff000000 | cl(r[2] * g, 0, 1) * 255 << 16 | cl(r[1] * g, 0, 1) * 255 << 8 | cl(r[0] * g, 0, 1) * 255; } } } }
    x.putImageData(I, 0, 0); gx.putImageData(G, 0, 0); const T = v => { const t = new THREE.CanvasTexture(v); t.flipY = false; t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; return t; }; return { map: T(cv), glow: lit ? T(gv) : null };
  }

  // ---- eyes, drawn like an illustration. kind: cute, calm, angry, wild
  function eye(kind, col, seed = 0) {
    const N = 320, c = document.createElement('canvas'); c.width = c.height = N; const x = c.getContext('2d'), C = new THREE.Color(col), hsl = {}; C.getHSL(hsl); const tone = (l, s = 1, h = 0) => '#' + new THREE.Color().setHSL((hsl.h + h + 1) % 1, cl(hsl.s * s, 0, 1), cl(l, 0, 1)).getHexString(), disc = (a, b, r, f, ry = r) => { x.fillStyle = f; x.beginPath(); x.ellipse(a, b, r, ry, 0, 0, 2 * PI); x.fill(); };
    if (kind == 'cute' || kind == 'calm') {
      x.fillStyle = '#17101c'; x.fillRect(0, 0, N, N); let g = x.createLinearGradient(0, 60, 0, 290); g.addColorStop(0, tone(.13)); g.addColorStop(.45, tone(max(.3, hsl.l * .62))); g.addColorStop(1, tone(min(.82, hsl.l + .22))); disc(160, 168, 122, g, 130); g = x.createRadialGradient(160, 250, 5, 160, 240, 95); g.addColorStop(0, tone(.88, .9) + 'dd'); g.addColorStop(1, tone(.7) + '00'); disc(160, 236, 95, g, 60); disc(160, 158, 70, '#0d0911', 78); disc(112, 98, 42, '#ffffff', 46); disc(216, 224, 20, '#ffffff'); disc(92, 214, 9, '#ffffffbb'); x.strokeStyle = '#17101c'; x.lineWidth = 26; x.beginPath(); x.ellipse(160, 160, 148, 152, 0, 0, 2 * PI); x.stroke();
    } else {
      x.fillStyle = '#120d16'; x.fillRect(0, 0, N, N); const calm = kind == 'calm', g = x.createRadialGradient(150, 175, 10, 160, 165, 160); g.addColorStop(0, tone(min(.93, hsl.l + .32))); g.addColorStop(.45, tone(max(.5, hsl.l))); g.addColorStop(1, tone(max(.22, hsl.l * .55), 1, -.035)); disc(160, 165, 150, g); const s = x.createLinearGradient(0, 0, 0, 130); s.addColorStop(0, '#120d16'); s.addColorStop(1, '#120d1600'); x.fillStyle = s; x.fillRect(0, 0, N, 130); if (kind != 'wild') disc(150, 172, calm ? 46 : 19, '#120d16', calm ? 74 : 78); disc(118, 122, 17, '#ffffff', 19); disc(190, 215, 8, '#ffffffcc');
    }
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.flipY = true; t.anisotropy = 4; return t;
  }
  // outline of the eye opening at angle a, in half-sizes; +x is the outer corner
  const LID = { cute: a => [sin(a) * .86, cos(a)], calm: a => { const x = sin(a), y = cos(a); return [x * .94, y > 0 ? min(y * .95, .62 + x * .16) : y * .9]; }, angry: a => { const x = sin(a), y = cos(a); return [x * 1.12, y > 0 ? min(y * .8, .1 + x * .42) + x * .06 : y * .62 + x * .12]; }, wild: a => { const x = sin(a), y = cos(a); return [x * 1.1, y > 0 ? min(y * .95, .28 + x * .5) : y * .7 + x * .14]; } };
  // a curved patch that hugs the surface f around c, seen along n. Returns triangles [p, uv] fanned in rings
  function patch(f, c, r, u, n, size, kind, flip, lift) {
    const S = 22, K = [0, .3, .6, .85, 1], T = [], pt = (k, i) => { const [x, y] = k ? LID[kind](i / S * 2 * PI).map(v => v * k) : LID[kind](0).map((v, j) => j ? .04 : 0), o = [0, 1, 2].map(j => c[j] + r[j] * x * size * flip + u[j] * y * size + n[j] * size * 1.2); let t = 0; for (let q = 0; q < 24; q++) { const d = f(o[0] - n[0] * t, o[1] - n[1] * t, o[2] - n[2] * t); t += d * .9; if (d < 1e-4) break; if (t > size * 3) { t = size * 1.2; break; } } t -= lift * (k > .9 ? -.2 : 1); return [[0, 1, 2].map(j => o[j] - n[j] * t), [.5 + x * flip * .5 / (kind == 'cute' ? 1 : 1.15), .5 + y * .5]]; };
    for (let k = 1; k < K.length; k++) for (let i = 0; i < S; i++) { const a = pt(K[k - 1], i), b = pt(K[k - 1], i + 1), d = pt(K[k], i + 1), e = pt(K[k], i); T.push([a, d, e]); if (k > 1) T.push([a, b, d]); } return T;
  }
  return { ball, brick, cone, chain, cut, both, join, body, atlas, eye, patch, st };
})();
