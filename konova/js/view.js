// Preview renderer. Draws compiled primitives as a pure function of time, so scrubbing is exact.
'use strict';
const View = (() => {
  const { D, curve, clamp, TEX } = Core, V3 = THREE.Vector3, M4 = THREE.Matrix4, C = THREE.Color, one = new V3(1, 1, 1);
  let gl, scene, cam, orbit, giz, composer, bloom, post, dome, stars, hemi, sun, rim, floor, plate, lights = [], quads, wrap, onPick, onGizmo;
  let comp = null, rigs = {}, solids = [], fkNow = {}, fkCache = new Map(), time = 0, camMode = 'cut', bars, title, quality = 1, proxy, gizBusy = false;

  // ------------------------------------------------------------ sprite atlas (also exported as the texture pack)
  const CELL = 256;
  function drawSprite(x, name) { // white on transparent, centred in a 256 px cell
    const c = CELL / 2, rg = Core.RNG(name.length * 91 + 7), rad = (r, st) => { const g = x.createRadialGradient(c, c, 0, c, c, r); st.forEach(([k, a]) => g.addColorStop(k, `rgba(255,255,255,${a})`)); return g; }, disc = (r, st) => { x.fillStyle = rad(r, st); x.fillRect(0, 0, CELL, CELL); };
    const path = (p, fill) => { x.beginPath(); p.forEach(([a, b], i) => i ? x.lineTo(a, b) : x.moveTo(a, b)); x.closePath(); fill ? x.fill() : x.stroke(); }; x.fillStyle = x.strokeStyle = '#fff'; x.lineJoin = 'round';
    if (name == 'glow') disc(c, [[0, 1], [.12, .8], [.3, .34], [.6, .08], [1, 0]]);
    if (name == 'spark') { x.save(); x.translate(c, c); x.scale(.13, 1); x.translate(-c, -c); disc(c * .96, [[0, 1], [.5, .9], [1, 0]]); x.restore(); }
    if (name == 'star') { disc(c * .4, [[0, 1], [.4, .5], [1, 0]]); for (const [a, b] of [[.05, .98], [.98, .05]]) { x.save(); x.translate(c, c); x.scale(a, b); x.translate(-c, -c); disc(c, [[0, 1], [.5, .7], [1, 0]]); x.restore(); } }
    if (name == 'smoke' || name == 'flame') for (let i = 0; i < 46; i++) { const a = rg() * 7, q = Math.sqrt(rg()) * c * .52, r = c * (.16 + rg() * .24), X = c + Math.cos(a) * q, Y = c + Math.sin(a) * q * (name == 'flame' ? 1.15 : 1), g = x.createRadialGradient(X, Y, 0, X, Y, r), k = name == 'flame' ? .4 : .2; g.addColorStop(0, `rgba(255,255,255,${k})`); g.addColorStop(.6, `rgba(255,255,255,${k * .55})`); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, CELL, CELL); }
    if (name == 'ring') { disc(c * .98, [[0, 0], [.72, 0], [.86, .35], [.92, 1], [.96, .8], [1, 0]]); }
    if (name == 'shard') { path([[c, 16], [c + 44, 110], [c + 14, 240], [c - 38, 150]], 1); x.globalCompositeOperation = 'destination-out'; x.globalAlpha = .45; path([[c, 16], [c + 44, 110], [c + 4, 130]], 1); }
    if (name == 'feather' || name == 'petal') { const w = name == 'feather' ? 46 : 74; x.beginPath(); x.moveTo(c, 10); x.bezierCurveTo(c + w, 70, c + w, 170, c, 246); x.bezierCurveTo(c - w, 170, c - w, 70, c, 10); x.fill(); x.globalCompositeOperation = 'destination-out'; x.lineWidth = 5; x.beginPath(); x.moveTo(c, 40); x.lineTo(c, 246); x.stroke(); if (name == 'feather') for (let i = 0; i < 6; i++) { x.lineWidth = 3; x.beginPath(); x.moveTo(c, 90 + i * 24); x.lineTo(c + (i % 2 ? 54 : -54), 62 + i * 24); x.stroke(); } }
    if (name == 'square') x.fillRect(48, 48, 160, 160);
    if (name == 'glyph') { x.lineWidth = 20; x.lineCap = 'round'; for (const [a, b, d, e] of [[80, 50, 176, 50], [128, 50, 128, 128], [80, 128, 176, 128], [80, 128, 80, 206], [176, 128, 150, 206]]) { x.beginPath(); x.moveTo(a, b); x.lineTo(d, e); x.stroke(); } }
    if (name == 'bubble') disc(c * .9, [[0, .05], [.75, .12], [.92, .9], [1, 0]]);
    if (name == 'flare') { for (const [w, h, a] of [[.98, .018, 1], [.8, .05, .5], [.16, .16, 1], [.03, .5, .7]]) { x.save(); x.globalAlpha = a; x.translate(c, c); x.scale(w, h); x.translate(-c, -c); disc(c, [[0, 1], [.35, .5], [1, 0]]); x.restore(); } }
    if (name == 'surface') { // streaky energy, tiles in both directions: goes on the 3D shapes in Roblox
      const im = x.createImageData(CELL, CELL), G = Array.from({ length: 4096 }, () => rg()), ns = (u, v, a, b) => { u = (u + 1) * a; v = (v + 1) * b; const i = Math.floor(u), j = Math.floor(v), s = k => k * k * (3 - 2 * k), p = s(u - i), q = s(v - j), g = (m, n) => G[(m % a) * 61 + (n % b) * 7 & 4095]; return (g(i, j) * (1 - p) + g(i + 1, j) * p) * (1 - q) + (g(i, j + 1) * (1 - p) + g(i + 1, j + 1) * p) * q; };
      for (let i = 0; i < CELL * CELL; i++) { const u = i % CELL / CELL, v = (i / CELL | 0) / CELL, k = ns(u, v, 3, 8) * .45 + ns(u, v, 7, 19) * .33 + ns(u, v, 15, 41) * .22, c = clamp((k - .28) * 2.6) * 175 + 80; im.data.set([c, c, c, 255], i * 4); } x.putImageData(im, 0, 0); }
    if (name == 'beam') { const g = x.createLinearGradient(0, 0, 0, CELL); [[0, 0], [.2, .1], [.36, .42], [.44, 1], [.56, 1], [.64, .42], [.8, .1], [1, 0]].forEach(([k, a]) => g.addColorStop(k, `rgba(255,255,255,${a})`)); x.fillStyle = g; x.fillRect(0, 0, CELL, CELL); }
  }
  // Fire, smoke and flame are 16-frame sheets rendered in 3D (textures.js). Cells 0-15 are the drawn sprites, 16 and up the sheets.
  const SHEETS = ['fire', 'puff', 'blaze', 'splash'], NAMES = [...TEX.filter(n => !SHEETS.includes(n) && n != 'flare'), 'beam', 'flare', 'surface', ...SHEETS], BEAM = NAMES.indexOf('beam'), cellOf = {}, sheetImg = {}; NAMES.forEach((n, i) => cellOf[n] = SHEETS.includes(n) ? 16 * (SHEETS.indexOf(n) + 1) : i);
  function sprite(name) { const c = document.createElement('canvas'), sh = SHEETS.includes(name); c.width = c.height = sh ? 1024 : CELL; const x = c.getContext('2d'); if (sh) { if (sheetImg[name]) x.drawImage(sheetImg[name], 0, 0, 1024, 1024); } else drawSprite(x, name); return c; }
  let sheetsReady = Promise.resolve();
  function atlas() {
    const c = document.createElement('canvas'); c.width = CELL * 12; c.height = CELL * 8; const x = c.getContext('2d'); NAMES.forEach((n, i) => { if (!SHEETS.includes(n)) x.drawImage(sprite(n), i % 4 * CELL, (i >> 2) * CELL); }); const t = new THREE.CanvasTexture(c); t.flipY = false; t.premultiplyAlpha = false; t.generateMipmaps = true;
    sheetsReady = Promise.all(SHEETS.map(async (n, i) => { if (typeof FXTEX == 'undefined') return; const im = new Image(); im.src = FXTEX[n]; await im.decode(); sheetImg[n] = im; x.drawImage(im, (i + 1) % 3 * 1024, ((i + 1) / 3 | 0) * 1024, 1024, 1024); })).then(() => { t.needsUpdate = true; if (comp) draw(time); }); return t;
  }

  // ------------------------------------------------------------ one big quad batch for particles and lines
  const MAXQ = 22000;
  function makeQuads() {
    const g = new THREE.BufferGeometry(), idx = new Uint32Array(MAXQ * 6); for (let i = 0; i < MAXQ; i++) idx.set([0, 1, 2, 0, 2, 3].map(k => k + i * 4), i * 6);
    const A = (n, s) => { const a = new THREE.BufferAttribute(new Float32Array(MAXQ * 4 * s), s); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a.array; }; g.setIndex(new THREE.BufferAttribute(idx, 1));
    const q = { pos: A('position', 3), uv: A('uv', 2), col: A('col', 4), em: A('em', 1), x2: A('x2', 4), n: 0, g };
    const m = new THREE.ShaderMaterial({ uniforms: { map: { value: atlas() } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      // x2: the next flipbook frame, how far towards it (+2 for fire, which gets a hot-to-sooty ramp) and how softly the sprite meets the floor
      vertexShader: 'attribute vec4 col,x2;attribute float em;varying vec2 u;varying vec4 c,x;varying float e,y;void main(){u=uv;c=col;e=em;x=x2;y=position.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `uniform sampler2D map;varying vec2 u;varying vec4 c,x;varying float e,y;void main(){vec4 q=texture2D(map,u);float b=fract(x.z),f=step(2.,x.z);if(b>.01){vec4 r=texture2D(map,x.xy);float k=mix(q.a,r.a,b);q=vec4(vec3(mix(q.r*q.a,r.r*r.a,b)/max(k,.001)),k);}
        float a=q.a,k=a*c.a*(x.w>0.?smoothstep(-.02,x.w,y):1.);if(k<.003)discard;
        vec3 r=mix(c.rgb,vec3(1.),pow(a*q.r,5.)*.4*e)*q.r*(1.+e*.7+step(q.r,.985)*.5);
        vec3 h=c.rgb*c.rgb*q.r*.9;h=mix(h,c.rgb*(1.1+e*.5),smoothstep(.16,.55,q.r));h=mix(h,mix(c.rgb,vec3(1.,.97,.88),.62)*(1.25+e*.6),smoothstep(.55,.98,q.r));r=mix(r,h,f);
        gl_FragColor=vec4(r*k,k*(1.-e*(f>0.?.25+.75*q.r:1.)));}` });
    q.mesh = new THREE.Mesh(g, m); q.mesh.frustumCulled = false; q.mesh.renderOrder = 10; return q;
  }
  let nxt = 0, fade = 0, soft = 0; // next frame's cell, blend towards it, floor softness: set by drawParticles, 0 for lines
  const cellU = c => ((c >> 4) % 3 * 4 + c % 4) / 12, cellV = c => ((c / 48 | 0) * 4 + (c % 16 >> 2)) / 8;
  function quad(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, cell, r, g, b, a0, a1, em, strip) {
    if (quads.n >= MAXQ) return; const i = quads.n++, P = i * 12, U = i * 8, K = i * 16, { pos, uv, col } = quads;
    pos[P] = ax; pos[P + 1] = ay; pos[P + 2] = az; pos[P + 3] = bx; pos[P + 4] = by; pos[P + 5] = bz; pos[P + 6] = cx; pos[P + 7] = cy; pos[P + 8] = cz; pos[P + 9] = dx; pos[P + 10] = dy; pos[P + 11] = dz;
    const s = 1 / 12, e = .001, u = cellU(cell), v = cellV(cell), u0 = strip ? u + s / 2 : u + e, u1 = strip ? u0 : u + s - e, v0 = v + e, v1 = v + .125 - e, X2 = quads.x2, du = strip ? 0 : cellU(nxt) - u, dv = strip ? 0 : cellV(nxt) - v;
    uv[U] = u0; uv[U + 1] = v0; uv[U + 2] = strip ? u0 : u1; uv[U + 3] = strip ? v1 : v0; uv[U + 4] = u1; uv[U + 5] = v1; uv[U + 6] = strip ? u1 : u0; uv[U + 7] = strip ? v0 : v1;
    for (let k = 0; k < 4; k++) { col[K + k * 4] = r; col[K + k * 4 + 1] = g; col[K + k * 4 + 2] = b; col[K + k * 4 + 3] = k < 2 ? a0 : a1; quads.em[i * 4 + k] = em; X2[K + k * 4] = uv[U + k * 2] + du; X2[K + k * 4 + 1] = uv[U + k * 2 + 1] + dv; X2[K + k * 4 + 2] = strip ? 0 : fade; X2[K + k * 4 + 3] = strip ? 0 : soft; }
  }

  // ------------------------------------------------------------ frames
  const partsAt = t => { const k = Math.round(t * 60); let o = fkCache.get(k); if (!o) { o = {}; for (const a of comp.actors) o[a.id] = Rig.fk(a, comp.anim[a.id], k / 60); if (fkCache.size > 900) fkCache.clear(); fkCache.set(k, o); } return o; };
  function attachM(at, t) { const [id, part] = at.split('.'), a = comp.actors.find(q => q.id == id); return a && Rig.attach(a, partsAt(t)[id], part); }
  const mv3 = (c, u, out) => { if (!c) return out.set(0, 0, 0); let i = 0; while (i + 4 < c.length && c[i + 4] <= u) i += 4; const j = Math.min(i + 4, c.length - 4), k = j > i ? clamp((u - c[i]) / (c[j] - c[i])) : 0; return out.set(...[1, 2, 3].map(a => c[i + a] + (c[j + a] - c[i + a]) * k)); };
  const tv = new V3(), tq = new THREE.Quaternion(), Z = new V3(0, 0, -1);
  function frame(p, t, u) {
    const m = new M4(); mv3(p.mv, u, tv); const pos = new V3(...p.p).add(tv); let q = p.r ? Rig.quat(...p.r) : new THREE.Quaternion(), L = 1;
    if (p.at) { const A = attachM(p.at, t); if (A) { if (p.ar) { pos.applyMatrix4(A); q = tq.setFromRotationMatrix(A).clone().multiply(q); } else pos.add(tv.setFromMatrixPosition(A)); } }
    if (p.aim) { const d = tv.set(...p.aim).sub(pos); L = Math.max(.01, d.length()); m.lookAt(new V3(), d, Math.abs(d.y) > L * .99 ? new V3(1, 0, 0) : new V3(0, 1, 0)); q = new THREE.Quaternion().setFromRotationMatrix(m); if (p.aimScale === 0) L = 1; }
    if (p.bb) q = cam.quaternion.clone();
    if (p.rx || p.ry || p.rz) q.multiply(Rig.quat(curve(p.rx || 0, u), curve(p.ry || 0, u), curve(p.rz || 0, u)));
    return { pos, q, L };
  }
  const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
  const rgbOf = {}; const col = h => rgbOf[h] ||= new C(h);

  // ------------------------------------------------------------ lines
  // Lightning: noise in four octaves, big bends first and small kinks on top. Runtime.luau has the same function.
  const bolt = (k, tick, seed) => { let v = 0, a = 1, f = 2.6; for (let o = 0; o < 4; o++) { const x = k * f + o * 3.7, i = Math.floor(x), q = x - i; v += (hash(tick + i * 7.3, seed + o * 5) * (1 - q) + hash(tick + (i + 1) * 7.3, seed + o * 5) * q - .5) * a; a *= .52; f *= 2.4; } return v; };
  const cp = new V3(), wA = new V3(), wB = new V3(), tn = new V3(), sd = new V3(), vw = new V3(), up = new V3(0, 1, 0);
  const prof = { flat: () => 1, taper: k => Math.sin(clamp(k) * Math.PI) ** .7, head: k => k, tail: k => 1 - k * .92 };
  function spinePoint(sp, s, y, z, t, u, out) {
    const N = sp.path.length / 3 - 1, k = clamp(curve(sp.u, u) - s * sp.len) * N, i = Math.min(N - 1, Math.floor(k)) * 3, f = k - i / 3, a = sp.path;
    if (sp.flap) y += Math.sin(t * 7 - s * 1.5) * Math.abs(z) * .26; else y += Math.sin(t * 2.2) * Math.max(0, Math.abs(z) - 3) * .12;
    out.set(a[i] + (a[i + 3] - a[i]) * f, a[i + 1] + (a[i + 4] - a[i + 1]) * f, a[i + 2] + (a[i + 5] - a[i + 2]) * f); const h = Math.max(0, i - 3), e = Math.min(N * 3, i + 6);
    tn.set(a[e] - a[h], a[e + 1] - a[h + 1], a[e + 2] - a[h + 2]).normalize(); sd.copy(sp.ref); if (sp.wave) out.addScaledVector(sd, Math.sin(s * 14 - t * 5) * sp.wave);
    cp.crossVectors(sd, tn); return out.addScaledVector(cp, y).addScaledVector(sd, z);
  }
  function lineSetup(p) { if (p.sp && !p.sp.ref) { const a = p.sp.path, e = a.length, d = new V3(a[e - 3] - a[0], 0, a[e - 1] - a[2]); if (d.length() < .1) d.set(1, 0, 0); Object.defineProperty(p.sp, 'ref', { value: d.normalize().cross(up).normalize(), enumerable: false }); } }
  function drawLine(p, t, u, life) {
    const { pos, q, L } = frame(p, t, u), sc = curve(p.sc ?? 1, u), al = curve(p.ac ?? 1, u), w = p.w * curve(p.wc ?? 1, u), d0 = Math.max(0, curve(p.d0 ?? 0, u)), d1 = Math.min(1, curve(p.d1 ?? 1, u)); if (al <= .003 || d1 <= d0) return;
    const c = col(p.c), em = p.emis ?? 1, pf = prof[p.wp || 'flat'], tick = Math.floor(life * (p.jf || 1)), glow = (p.glow || 0) * em; lineSetup(p);
    for (let li = 0; li < p.L.length; li++) {
      const a = p.L[li], n = a.length / 3 - 1, pts = [];
      const at = (i, f) => { const j = i * 3, x = a[j] + ((a[j + 3] ?? a[j]) - a[j]) * f, y = a[j + 1] + ((a[j + 4] ?? a[j + 1]) - a[j + 1]) * f, z = a[j + 2] + ((a[j + 5] ?? a[j + 2]) - a[j + 2]) * f, o = new V3(); if (p.sp) return spinePoint(p.sp, x, y, z, life, u, o); o.set(x, y, z * L); if (p.jit) { const e = Math.sin(Math.PI * (i + f) / n) ** .5 * p.jit; o.x += bolt((i + f) / n, tick, p.sd || 1) * 1.7 * e; o.y += bolt((i + f) / n, tick, (p.sd || 1) + 29) * 1.7 * e; } return o.multiplyScalar(sc).applyQuaternion(q).add(pos); };
      const s0 = d0 * n, s1 = d1 * n; pts.push([at(Math.floor(s0), s0 % 1), 0]); for (let i = Math.floor(s0) + 1; i < s1; i++) pts.push([at(i, 0), (i - s0) / (s1 - s0)]); pts.push([at(Math.min(n, Math.floor(s1)), s1 % 1), 1]);
      const pass = (wm, am) => { let has = 0, lx, ly, lz, rx, ry, rz, la = al * am; for (let i = 0; i < pts.length; i++) {
        const P = pts[i][0], A = pts[Math.max(0, i - 1)][0], B = pts[Math.min(pts.length - 1, i + 1)][0]; wA.subVectors(B, A); if (p.flat) sd.crossVectors(wA, up); else sd.crossVectors(wA, vw.subVectors(cam.position, P)); const m = sd.length(), h = m > 1e-6 ? w * pf(pts[i][1]) * wm / m * (p.jit ? .55 + .9 * hash(tick + i, 3) : 1) : 0, x = sd.x * h, y = sd.y * h, z = sd.z * h;
        if (has) quad(lx, ly, lz, rx, ry, rz, P.x + x, P.y + y, P.z + z, P.x - x, P.y - y, P.z - z, BEAM, c.r, c.g, c.b, la, la, em, 1); lx = P.x - x; ly = P.y - y; lz = P.z - z; rx = P.x + x; ry = P.y + y; rz = P.z + z; has = 1; } };
      pass(1, 1); if (glow) pass(2.6, glow * .4);
    }
  }

  // ------------------------------------------------------------ particles: closed form, seeded per particle
  const X = new V3(), Y = new V3(), pv = new V3(), pp = new V3(), qd = new THREE.Quaternion(), q2 = new THREE.Quaternion(), Yax = new V3(0, 1, 0);
  function drawParticles(p, t) {
    const l = t - p.t, maxL = p.life[1]; if (l < 0 || l > p.d + maxL) return; const total = Math.ceil(p.rate ? p.rate * p.d * quality : p.n * (p.n < 3 ? 1 : quality)), rate = p.rate ? p.rate * quality : 0;
    const i0 = rate ? Math.max(0, Math.floor((l - maxL) * rate)) : 0, i1 = rate ? Math.min(total, Math.floor(l * rate) + 1) : total, cell0 = cellOf[p.tex] ?? 0, cs = p.cols.map(col), hotTex = p.tex == 'fire' || p.tex == 'blaze', em = p.emis ?? 1, dr = p.drag || 0, ac = p.acc || [0, 0, 0];
    qd.setFromUnitVectors(Yax, pv.set(...(p.dir || [0, 1, 0])).normalize()); if (p.r) qd.premultiply(Rig.quat(...p.r)); let fr = null;
    for (let i = i0; i < i1; i++) {
      const s = p.sd + i * 1.37, h = k => hash(s, k), birth = rate ? i / rate : 0, age = l - birth, life = p.life[0] + (p.life[1] - p.life[0]) * h(1); if (age < 0 || age > life) continue; const u = age / life;
      if (!fr || rate && (p.mv || p.at)) { fr = frame({ ...p, r: p.ar ? p.r : undefined }, p.t + birth, rate ? birth / p.d : 0); if (p.off) fr.pos.add(tv.set(...p.off).applyQuaternion(fr.q)); }
      const sp = p.speed[0] + (p.speed[1] - p.speed[0]) * h(2); pp.set(0, 0, 0);
      if (p.shape == 'sphere') { const z = h(3) * 2 - 1, a = h(4) * 6.283, r = Math.sqrt(1 - z * z); pv.set(Math.cos(a) * r, z, Math.sin(a) * r); pp.copy(pv).multiplyScalar(p.rad); if (p.inward) pv.negate(); }
      else if (p.shape == 'ringin') { const a = h(3) * 6.283; pp.set(Math.cos(a) * p.rad, 0, Math.sin(a) * p.rad); pv.copy(pp).normalize().negate(); if (p.r) { q2.copy(Rig.quat(...p.r)); pp.applyQuaternion(q2); pv.applyQuaternion(q2); } }
      else { if (p.shape == 'disc') { const a = h(3) * 6.283, r = Math.sqrt(h(4)) * p.rad; pp.set(Math.cos(a) * r, 0, Math.sin(a) * r); if (p.r) pp.applyQuaternion(Rig.quat(...p.r)); } const sg = (p.spread || 0) * D; pv.set(0, 1, 0); q2.setFromEuler(new THREE.Euler((h(5) * 2 - 1) * sg, 0, (h(6) * 2 - 1) * sg)); pv.applyQuaternion(q2).applyQuaternion(qd); }
      const k = dr ? (1 - 2 ** (-dr * age)) / (dr * .6931) : age, vel = sp * (dr ? 2 ** (-dr * age) : 1); pp.addScaledVector(pv, sp * k).add(fr.pos); const ag = dr ? .5 * age * k : .5 * age * age; pp.x += ac[0] * ag; pp.y += ac[1] * ag; pp.z += ac[2] * ag;
      const size = curve(p.size, u) / 2, al = curve(p.alpha ?? 1, u); if (size <= 0 || al <= .003) continue; const f = u * (cs.length - 1), ci = Math.min(cs.length - 1, Math.floor(f)), fr16 = Math.min(15, u * 16), cell = cell0 < 16 ? cell0 : cell0 + Math.floor(fr16), c0 = cs[ci], c1 = cs[Math.min(cs.length - 1, ci + 1)], g = f - ci;
      nxt = cell0 < 16 ? cell : cell0 + Math.min(15, Math.floor(fr16) + 1); fade = cell0 < 16 ? 0 : Math.min(.99, fr16 % 1) + (hotTex ? 2 : 0); soft = p.orient == 'flat' || size < 1 ? 0 : Math.min(3, size * .6);
      let r0 = c0.r + (c1.r - c0.r) * g, g0 = c0.g + (c1.g - c0.g) * g, b0 = c0.b + (c1.b - c0.b) * g;
      if (em < .2 && cell0 >= 16) for (const l of lights) if (l.intensity) { const k = l.intensity * .12 / (1 + ((pp.x - l.position.x) ** 2 + (pp.y - l.position.y) ** 2 + (pp.z - l.position.z) ** 2) / (l.distance * l.distance * .06)); r0 += l.color.r * k; g0 += l.color.g * k; b0 += l.color.b * k; }
      if (p.orient == 'flat') { X.set(size, 0, 0); Y.set(0, 0, size); }
      else if (p.orient == 'vel') { Y.copy(pv).multiplyScalar(vel); Y.x += ac[0] * age; Y.y += ac[1] * age; Y.z += ac[2] * age; if (Y.lengthSq() < 1e-8) Y.set(0, 1, 0); X.crossVectors(Y, vw.subVectors(cam.position, pp)).normalize().multiplyScalar(size); Y.normalize().multiplyScalar(size); }
      else { const a = p.spin ? h(7) * 6.283 + (h(8) - .5) * 2 * p.spin * D * age : 0; X.setFromMatrixColumn(cam.matrixWorld, 0); Y.setFromMatrixColumn(cam.matrixWorld, 1); const cs_ = Math.cos(a) * size, sn = Math.sin(a) * size; wA.copy(X); wB.copy(Y); X.copy(wA).multiplyScalar(cs_).addScaledVector(wB, sn); Y.copy(wB).multiplyScalar(cs_).addScaledVector(wA, -sn); }
      const { x, y, z } = pp; quad(x - X.x + Y.x, y - X.y + Y.y, z - X.z + Y.z, x + X.x + Y.x, y + X.y + Y.y, z + X.z + Y.z, x + X.x - Y.x, y + X.y - Y.y, z + X.z - Y.z, x - X.x - Y.x, y - X.y - Y.y, z - X.z - Y.z, cell, r0, g0, b0, al, al, em, 0);
    }
  }

  // ------------------------------------------------------------ solids
  // Shapes carry a heat value per corner: second colour at the edge, main colour inside, near white at the core. Runtime.luau uses the same ramp.
  const SHG = {}; function shapeGeo(p) {
    const lit = p.mat == 'rock' || p.mat == 'glass', key = p.sh + (lit ? p.c + (p.c2 || '') + p.mat : ''); if (SHG[key]) return SHG[key]; const s = Shapes.get(p.sh), g = new THREE.BufferGeometry();
    if (lit) { const a = col(p.c), b = col(p.c2 || Core.mix(p.c, '#000000', .55)), w = new C('#ffffff'), q = new C(), cs = []; for (const h of s.h) { if (p.mat == 'rock') q.copy(a).multiplyScalar(.5 + .75 * h); else if (h < .65) q.copy(b).lerp(a, h / .65); else q.copy(a).lerp(w, (Math.min(1, h) - .65) / .35 * .7); cs.push(q.r, q.g, q.b); } g.setAttribute('color', new THREE.Float32BufferAttribute(cs, 3)); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(s.v, 3)); g.setAttribute('heat', new THREE.Float32BufferAttribute(s.h, 1)); g.setAttribute('uv', new THREE.Float32BufferAttribute(s.u, 2)); g.setIndex(s.t); g.computeVertexNormals(); return SHG[key] = g;
  }
  const NOISE = 'float hs(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}float ns(vec2 p){vec2 i=floor(p),f=p-i;f=f*f*(3.-2.*f);return mix(mix(hs(i),hs(i+vec2(1,0)),f.x),mix(hs(i+vec2(0,1)),hs(i+vec2(1,1)),f.x),f.y);}float fb(vec2 p){return ns(p)*.5+ns(p*2.1+3.7)*.3+ns(p*4.3+9.1)*.2;}';
  const VARY = 'varying vec3 n,p,o;varying vec2 q;varying float h;', VERT = VARY + 'attribute float heat;void main(){q=uv;h=heat;o=position;vec4 m=modelViewMatrix*vec4(position,1.);p=m.xyz;n=normalize(normalMatrix*normal);gl_Position=projectionMatrix*m;}';
  const crystal = () => new THREE.ShaderMaterial({ vertexColors: true, transparent: true, uniforms: { a: { value: 1 } }, vertexShader: 'varying vec3 c;' + VERT.replace('main(){', 'main(){c=color;'), fragmentShader: 'uniform float a;varying vec3 c;' + VARY + NOISE + 'void main(){vec3 v=normalize(-p);float k=fb(o.xy*vec2(9.,5.)+o.z*7.),z=fb(o.zy*vec2(23.,9.));vec3 m=normalize(n+(vec3(k,z,ns(o.xz*31.))-.5)*.5);float f=pow(clamp(1.-abs(dot(m,v)),0.,1.),2.),l=max(0.,dot(m,normalize(vec3(.4,.9,.5)))),s=pow(max(0.,dot(reflect(-v,m),normalize(vec3(.3,.8,.4)))),26.),w=smoothstep(.62,.7,abs(k-.5)+.5*z);gl_FragColor=vec4(c*(.46+.7*l+f*1.1)*(.72+.56*k)+vec3(s*1.4+f*.16)+c*w*.9,(.8+f*.2)*a);}' });
  // Water: see-through where you look straight at it, bright at the rims, foam where it thins out, holes as it falls apart
  const water = p => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { a: { value: 1 }, t: { value: 0 }, cA: { value: col(p.c2 || p.c).clone() }, cB: { value: col(p.c).clone() } }, vertexShader: VERT, fragmentShader: 'uniform float a,t;uniform vec3 cA,cB;' + VARY + NOISE + `void main(){vec2 w=vec2(q.x,q.y*1.6-t*2.2);float k=fb(w*vec2(1.6,1.1)),z=fb(w*vec2(5.,2.4)+7.);vec3 v=normalize(-p),m=normalize((gl_FrontFacing?n:-n)+vec3(k-.5,z-.5,k-z)*1.5);
    float f=pow(clamp(1.-abs(dot(m,v)),0.,1.),2.2),s=pow(max(0.,dot(reflect(-v,m),normalize(vec3(.3,.85,.4)))),34.),e=1.-min(1.,a),torn=smoothstep(.02,.16,z*.6+k*.6-e*.95-h*h*.36);if(torn<.02)discard;float foam=smoothstep(.62,.95,h*.62+z*.55)+(1.-smoothstep(.1,.3,z*.6+k*.6-e*.95-h*h*.36))*.7;
    vec3 c=mix(cA*.75,cB,.25+.6*k)+cB*f*.7;c=mix(c,mix(cB,vec3(1.),.82),clamp(foam,0.,.9));gl_FragColor=vec4(c+s*1.2,(.38+f*.5+foam*.4)*torn*smoothstep(1.,9.,-p.z));}` });
  // Energy: noise streams along every ribbon, the heat ramp is worked out per pixel, thin edges burn away and a fading shell tears open instead of going flat
  const glow = p => { const black = p.mat == 'black', flat = /^cracks/.test(p.sh); return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { a: { value: 1 }, t: { value: 0 }, cA: { value: col(p.c2 || Core.mix(p.c, '#000000', .55)).clone() }, cB: { value: col(p.c).clone() }, k: { value: black ? 0 : 1 }, fl: { value: flat ? 0 : 1 }, sp: { value: /slash|blade|halo|arcs/.test(p.sh) ? .7 : 1.5 }, fc: { value: flat || /slash|halo|swirl|blade/.test(p.sh) ? 0 : 1 } }, vertexShader: VERT, fragmentShader: 'uniform float a,t,k,fl,sp,fc;uniform vec3 cA,cB;' + VARY + NOISE + `void main(){
    vec2 w=fl>0.?vec2(q.x*1.3-t*sp,q.y*2.2):o.xz*9.;float b=fb(w*vec2(1.,1.4)),d=fb(w*vec2(2.6,3.6)+vec2(-t*sp*.8,4.)),z=b*.6+d*.4,e=1.-clamp(a,0.,1.);
    float body=h*.62+z*.75,cut=mix(.02,.34,fl)+e*(fl>0.?1.02:.25),v=smoothstep(cut,cut+.2,body)*(fl>0.?1.:1.-e*.85);if(v<.01)discard;
    float face=abs(dot(normalize(n),normalize(p)));v*=mix(1.,smoothstep(0.,.55,face)*.85+.15,fc);
    float x=clamp(h*.95+(z-.5)*1.5-e*.35,0.,1.);vec3 c=x<.5?mix(cA,cB,x*2.):mix(cB,mix(cB,vec3(1.),.62),smoothstep(.7,1.,x));c*=mix(1.,.72+.7*x*x,k);
    v*=smoothstep(1.,13.,-p.z);gl_FragColor=vec4(c*v,v*mix(1.,1.-.5*x,k));}` }); };
  const GEO = {}; function geo(sh) { return GEO[sh] ||= sh == 'ball' ? new THREE.SphereGeometry(.5, 32, 20) : sh == 'cyl' ? new THREE.CylinderGeometry(.5, .5, 1, 28) : sh == 'wedge' ? wedge() : new THREE.BoxGeometry(1, 1, 1); }
  function wedge() { const g = new THREE.BufferGeometry(), a = [-.5, -.5, -.5], b = [.5, -.5, -.5], c = [.5, -.5, .5], d = [-.5, -.5, .5], e = [-.5, .5, .5], f = [.5, .5, .5]; g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([a, b, c, a, c, d, d, c, f, d, f, e, a, e, f, a, f, b, a, d, e, b, f, c].flat()), 3)); g.computeVertexNormals(); return g; }
  const force = c => new THREE.ShaderMaterial({ uniforms: { c: { value: col(c).clone() }, a: { value: 1 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, vertexShader: 'varying float f,z;void main(){vec4 p=modelViewMatrix*vec4(position,1.);vec3 n=normalize(normalMatrix*normal);f=1.-abs(dot(n,normalize(p.xyz)));z=-p.z;gl_Position=projectionMatrix*p;}', fragmentShader: 'uniform vec3 c;uniform float a;varying float f,z;void main(){gl_FragColor=vec4(c*(.06+pow(clamp(f,0.,1.),2.5)*1.3)*a*smoothstep(1.,9.,z),1.);}' });
  // Broken stone: gritty faces, and molten seams where a glow colour is given
  const stone = p => { const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), g = { value: p.c2 ? col(p.c2).clone() : new C(0, 0, 0) }; m.onBeforeCompile = s => { s.uniforms.gc = g; s.vertexShader = s.vertexShader.replace('void main() {', 'varying vec3 op;void main() {op=position;'); s.fragmentShader = s.fragmentShader.replace('void main() {', 'uniform vec3 gc;varying vec3 op;' + NOISE + 'void main() {').replace('#include <fog_fragment>', 'float gk=fb(op.xy*9.+op.z*5.),gz=fb(op.zy*31.+op.x*13.);gl_FragColor.rgb*=.45+.75*gk+.45*gz;gl_FragColor.rgb+=gc*(1.-smoothstep(.0,.07,abs(ns(op.xy*3.6+op.z*4.1+2.)-.5)+gz*.03))*1.3;'); }; return m; };
  // Columns and beams of light: brightest down the middle, soft at the sides, with streaks racing along them
  const column = (p, core) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: core ? THREE.FrontSide : THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { a: { value: 1 }, t: { value: 0 }, c: { value: col(p.c).clone() }, k: { value: core ? 1 : 0 } }, vertexShader: VERT.replace('attribute float heat;', '').replace('h=heat', 'h=0.'), fragmentShader: 'uniform float a,t,k;uniform vec3 c;' + VARY + NOISE + `void main(){if(abs(o.y)>.4999)discard;float f=abs(dot(normalize(n),normalize(vec3(p.xy*vec2(1.),p.z)))),s=fb(vec2(q.x*(k>.5?9.:15.),q.y*(k>.5?5.:3.)-t*(k>.5?7.:4.)));
    float v=(k>.5?smoothstep(.05,.7,f)*(.75+.5*s):pow(f,1.8)*(.05+.55*s*s))*a*smoothstep(1.,9.,-p.z);gl_FragColor=vec4(c*v*(k>.5?1.3:1.),v*k*.6);}` });
  function mat(p) {
    if (p.sh == 'cyl' && (p.aim || p.s[1] > 3) && (p.mat == 'force' || p.mat == 'neon')) return column(p, p.mat == 'neon');
    if (Shapes.has(p.sh)) return p.mat == 'glass' ? /^(crown|wave)/.test(p.sh) ? water(p) : crystal() : p.mat == 'rock' ? stone(p) : glow(p);
    if (p.mat == 'force') return force(p.c); if (p.mat == 'black' || p.mat == 'neon') return new THREE.MeshBasicMaterial({ color: col(p.c).clone().multiplyScalar(p.mat == 'neon' ? 1.35 : 1), transparent: p.ac !== undefined, depthWrite: p.ac === undefined });
    return new THREE.MeshLambertMaterial({ color: col(p.c), emissive: col(p.c).clone().multiplyScalar(p.glowc || (p.mat == 'glass' ? .3 : 0)), transparent: p.mat == 'glass', opacity: p.mat == 'glass' ? .82 : 1, flatShading: true });
  }
  function drawSolid(s, t) {
    const p = s.p, l = t - p.t, m = s.mesh; if (l < 0 || l >= p.d) { m.visible = false; return; } const u = l / p.d, f = frame(p, t, u), sc = curve(p.sc ?? 1, u) * (p.jit ? 1 + p.jit * Math.sin(l * 71) * Math.sin(l * 43) : 1), k = ['sx', 'sy', 'sz'].map(a => curve(p[a] ?? 1, u)), al = curve(p.ac ?? 1, u); m.visible = sc > .001 && k[1] > .001 && k[0] > .001 && al > .003; if (!m.visible) return;
    if (p.sh == 'cyl' && p.sx && !p.sz) k[2] = k[0];
    if (p.aim && p.aimScale !== 0) { m.scale.set(p.s[0] * k[0] * sc, f.L * k[1], p.s[2] * k[2] * sc); m.quaternion.copy(f.q).multiply(tq.setFromAxisAngle(X.set(1, 0, 0), -Math.PI / 2)); m.position.copy(f.pos).add(tv.copy(Z).applyQuaternion(f.q).multiplyScalar(f.L * k[1] / 2)); }
    else {
      m.scale.set(p.s[0] * k[0] * sc, p.s[1] * k[1] * sc, p.s[2] * k[2] * sc); m.quaternion.copy(f.q); m.position.copy(f.pos); if (p.off) m.position.add(tv.set(p.off[0] * k[0] * sc, p.off[1] * k[1] * sc, p.off[2] * k[2] * sc).applyQuaternion(f.q)); if (p.aim) m.quaternion.multiply(tq.setFromAxisAngle(X.set(1, 0, 0), -Math.PI / 2)); if (p.rf) m.quaternion.multiply(tq.setFromAxisAngle(up, p.rf * D));
      if (p.vel) { const fl = p.s[1] * .35, y0 = m.position.y, land = (p.vel[1] + Math.sqrt(p.vel[1] ** 2 + 2 * p.g * Math.max(0, y0 - fl))) / p.g, q = Math.min(l, land); m.position.x += p.vel[0] * q; m.position.z += p.vel[2] * q; m.position.y = Math.max(fl, y0 + p.vel[1] * q - p.g * q * q / 2); m.quaternion.multiply(Rig.quat(p.tum[0] * q, p.tum[1] * q, 0)); }
    }
    if (m.material.uniforms) { m.material.uniforms.a.value = al; if (m.material.uniforms.t) m.material.uniforms.t.value = l + (s.seed ||= hash(p.t + p.s[0], p.s[1]) * 40); } else if (p.ac !== undefined) m.material.opacity = al;
  }

  // ------------------------------------------------------------ characters
  let faceTex; function face() { if (faceTex) return faceTex; const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); x.fillStyle = '#111'; x.strokeStyle = '#111'; x.lineWidth = 5; x.lineCap = 'round'; for (const a of [42, 86]) { x.beginPath(); x.ellipse(a, 50, 6, 11, 0, 0, 7); x.fill(); } x.beginPath(); x.arc(64, 66, 26, .35, Math.PI - .35); x.stroke(); return faceTex = new THREE.CanvasTexture(c); }
  function headGeo() { const p = [], r = .6, h = .6, b = .16; p.push(new THREE.Vector2(0, -h)); for (let i = 0; i <= 5; i++) { const a = i / 5 * Math.PI / 2; p.push(new THREE.Vector2(r - b + Math.sin(a) * b, -h + b - Math.cos(a) * b)); } for (let i = 0; i <= 5; i++) { const a = i / 5 * Math.PI / 2; p.push(new THREE.Vector2(r - b + Math.cos(a) * b, h - b + Math.sin(a) * b)); } p.push(new THREE.Vector2(0, h)); return new THREE.LatheGeometry(p, 28); }
  function buildRig(a) {
    const g = new THREE.Group(), parts = {}, R = Rig.custom[Rig.key(a)] || Core.RIGS[a.rig]; const lam = (c, n) => n ? new THREE.MeshBasicMaterial({ color: col(c) }) : new THREE.MeshLambertMaterial({ color: col(c) });
    for (const n in R) { if (!R[n][0]) continue; const [, size, , , , slot] = R[n], h = new THREE.Group(), ms = custom[Rig.key(a)]?.[n]; h.matrixAutoUpdate = false; h.userData = { actor: a.id, part: n };
      if (custom[Rig.key(a)]) { if (ms && !bend[Rig.key(a)]) h.add(ms.clone()); } else if (n == 'Head') { const m = new THREE.Mesh(headGeo(), lam(a.colors.skin)); if (a.rig == 'R6') m.position.y = .1; h.add(m); const f = new THREE.Mesh(new THREE.CylinderGeometry(.606, .606, 1, 20, 1, true, Math.PI - .75, 1.5), new THREE.MeshBasicMaterial({ map: face(), transparent: true })); f.position.y = m.position.y; f.scale.y = 1.05; h.add(f); }
      else { const s = size.map(x => x - .02), m = new THREE.Mesh(geo('box'), lam(a.colors[slot])); m.scale.set(...s); h.add(m); if (a.rig == 'R6' && /Arm|Leg/.test(n)) { const e = new THREE.Mesh(geo('box'), lam(a.colors[/Arm/.test(n) ? 'hands' : 'shoes'])); e.scale.set(.99, .34, .99); e.position.y = -.835; h.add(e); } }
      parts[n] = h; g.add(h); }
    if (!custom[Rig.key(a)]) for (const q of a.gear) { let host = q.part, y = 0; if (a.rig == 'R6') { [host, y] = Core.R6PART[host]; if (host == 'Torso') y = q.part == 'UpperTorso' ? .2 : -.8; if (host == 'Head') y = .1; } const m = new THREE.Mesh(geo(q.shape), lam(q.color, q.neon)); m.scale.set(...q.size); m.position.set(q.pos[0], q.pos[1] + y, q.pos[2]); m.quaternion.copy(Rig.quat(...q.rot)); parts[host].add(m); }
    // An imported body is one mesh that bends with all parts at once
    const B = custom[Rig.key(a)] && bend[Rig.key(a)]; if (B) { const m = new THREE.SkinnedMesh(B.geo, B.mat); m.bindMode = 'detached'; m.bind(new THREE.Skeleton(B.names.map(n => parts[n]), B.names.map(n => new M4().makeTranslation(-B.center[n].x, -B.center[n].y, -B.center[n].z))), new M4()); m.frustumCulled = false; m.userData.names = B.names; g.add(m); }
    g.traverse(m => { if (m.isMesh) m.castShadow = true; }); return { g, parts };
  }
  let bend = {}, custom = {}; // 'model|rig' -> {part: Mesh}: imported characters

  // Light of the empty stage. The "world" effect fades over it.
  const STAGES = {
    dusk: { top: '#1a2440', hor: '#6f80a6', floor: '#5b6377', hemi: ['#b9c8ee', .62], sun: ['#ffe9cf', .7], rim: ['#86a5ff', .5] }, day: { top: '#3f86d8', hor: '#c3e0f4', floor: '#9aa1ad', hemi: ['#e4edff', .74], sun: ['#fff4e0', .64], rim: ['#ffffff', .3] },
    sunset: { top: '#3a2352', hor: '#ff9a62', floor: '#6b5560', hemi: ['#ffc3a6', .55], sun: ['#ffb070', .85], rim: ['#ff5fa0', .7] }, night: { top: '#05070f', hor: '#1f2c52', floor: '#2b3145', hemi: ['#7f95d6', .42], sun: ['#aebfff', .45], rim: ['#5b7dff', .9] },
    studio: { top: '#2a2338', hor: '#4a3d63', floor: '#59506e', hemi: ['#e7dcff', .62], sun: ['#ffffff', .72], rim: ['#c79bff', .7] }, neon: { top: '#0c0420', hor: '#5b1fa8', floor: '#2c1a4a', hemi: ['#b58bff', .5], sun: ['#7fe9ff', .6], rim: ['#ff3fb4', 1.2] }, horror: { top: '#050303', hor: '#3a0c10', floor: '#2c1c1e', hemi: ['#a06a6a', .35], sun: ['#ff9a8a', .5], rim: ['#ff2a2a', 1.1] },
  }; let look = STAGES.dusk;
  function setLook(k) { look = typeof k == 'object' ? k : STAGES[k] || STAGES.dusk; const u = dome.material.uniforms; u.t0.value.set(look.top); u.h0.value.set(look.hor); plate.material.color.set(look.floor); plate.userData.fog.value.set(look.hor); if (comp) draw(time); }

  // ------------------------------------------------------------ public
  function init(el, cb) {
    onPick = cb.pick; onGizmo = cb.gizmo; wrap = el; gl = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true }); gl.shadowMap.enabled = true; gl.outputEncoding = THREE.LinearEncoding; gl.setPixelRatio(Math.min(devicePixelRatio, innerWidth < 700 ? 1.5 : 2)); el.prepend(gl.domElement);
    scene = new THREE.Scene(); cam = new THREE.PerspectiveCamera(60, 1, .1, 1500); cam.position.set(14, 9, 16);
    orbit = new THREE.OrbitControls(cam, gl.domElement); orbit.target.set(0, 3, -4); orbit.maxDistance = 220; orbit.zoomSpeed = .7; orbit.addEventListener('start', () => cb.orbit());
    dome = new THREE.Mesh(new THREE.SphereGeometry(700, 32, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { t: { value: new C() }, h: { value: new C() }, w: { value: 0 }, t0: { value: new C() }, h0: { value: new C() } }, vertexShader: 'varying vec3 p;void main(){p=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'uniform vec3 t,h,t0,h0;uniform float w;varying vec3 p;void main(){float y=max(0.,p.y);vec3 a=mix(h0,t0,pow(y,.5));vec3 b=mix(h,t,1.-exp(-y*9.));b+=h*.16*exp(-y*14.);gl_FragColor=vec4(mix(a,b,w),1.);}' })); scene.add(dome);
    const sp = [], rg = Core.RNG(5); for (let i = 0; i < 1500; i++) { const a = rg() * 6.283, y = rg() ** 1.4; const r = Math.sqrt(1 - y * y); sp.push(Math.cos(a) * r * 600, y * 600 + 6, Math.sin(a) * r * 600); } const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3)); stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: '#fff', size: 1.7, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false })); scene.add(stars);
    const gc = document.createElement('canvas'); gc.width = gc.height = 512; const x = gc.getContext('2d'); for (let i = 0; i < 4; i++) { const X = i % 2 * 256, Y = (i >> 1) * 256, k = [232, 214, 220, 238][i]; x.fillStyle = `rgb(${k},${k},${k})`; x.fillRect(X, Y, 256, 256); } for (let i = 0; i < 2600; i++) { x.fillStyle = `rgba(${rg() < .5 ? '0,0,0' : '255,255,255'},${rg() * .07})`; const r = 1 + rg() ** 4 * 26; x.beginPath(); x.arc(rg() * 512, rg() * 512, r, 0, 7); x.fill(); } x.lineWidth = 5; for (const [c, o] of [['rgba(255,255,255,.35)', 3], ['rgba(20,22,30,.75)', 0]]) { x.strokeStyle = c; for (const q of [0, 256, 512]) { x.beginPath(); x.moveTo(q + o, 0); x.lineTo(q + o, 512); x.moveTo(0, q + o); x.lineTo(512, q + o); x.stroke(); } }
    const gt = new THREE.CanvasTexture(gc); gt.wrapS = gt.wrapT = THREE.RepeatWrapping; gt.repeat.set(75, 75); gt.anisotropy = 8;
    plate = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), new THREE.MeshLambertMaterial({ map: gt })); plate.rotation.x = -Math.PI / 2; plate.receiveShadow = true; scene.add(plate); const fogU = { value: new C() }; plate.userData.fog = fogU; plate.material.onBeforeCompile = s => { s.uniforms.hz = fogU; s.fragmentShader = s.fragmentShader.replace('void main() {', 'uniform vec3 hz;void main() {').replace('#include <fog_fragment>', 'gl_FragColor.rgb=mix(gl_FragColor.rgb,hz,smoothstep(45.,430.,length(vViewPosition)));'); };
    floor = new THREE.Mesh(new THREE.CircleGeometry(690, 64), new THREE.ShaderMaterial({ transparent: true, uniforms: { g: { value: new C() }, h: { value: new C() }, w: { value: 0 }, e: { value: new V3() }, lp: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) }, lc: { value: [0, 1, 2, 3].map(() => new V3()) } }, vertexShader: 'varying vec3 p;void main(){vec4 q=modelMatrix*vec4(position,1.);p=q.xyz;gl_Position=projectionMatrix*viewMatrix*q;}',
      // Scorched stone lit by the effects' own lights, sinking into the haze of the horizon
      fragmentShader: 'uniform vec3 g,h,e,lc[4];uniform vec4 lp[4];uniform float w;varying vec3 p;' + NOISE + `void main(){vec2 q=p.xz;float d=length(q-e.xz),near=1.-smoothstep(30.,190.,d),a=fb(q*.09),b=fb(q*.55+a*3.),c=mix(.5,ns(q*4.7),near*(1.-smoothstep(20.,70.,d))),v=1.-smoothstep(.0,.035,abs(fb(q*.16+b*.35)-.5));vec3 m=normalize(vec3((b-.5)*.9+(c-.5)*.5,1.,(a-.5)*.6+(b-.5)*.5)),V=normalize(e-p);
        float al=mix(.72,.35+.55*a+.5*b+.28*c,near)*(1.-v*.2*near);vec3 o=(g*1.25+h*.05)*al;for(int i=0;i<4;i++){vec3 L=lp[i].xyz-p;float r=length(L),k=clamp(1.-r/lp[i].w,0.,1.);k*=k;L/=r+.001;o+=lc[i]*k*(max(0.,dot(m,L)*.85+.15)*(.04+al*.27)+pow(max(0.,dot(m,normalize(L+V))),40.)*.3*(1.-.6*b));}
        gl_FragColor=vec4(mix(o,h,1.-exp(-max(0.,d-22.)*.0085)),w);}` })); floor.rotation.x = -Math.PI / 2; floor.position.y = .02; floor.renderOrder = 1; scene.add(floor);
    hemi = new THREE.HemisphereLight('#dfe9ff', '#8b8784', .72); sun = new THREE.DirectionalLight('#fff6e6', .62); sun.position.set(22, 46, 26); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, far: 140 }); rim = new THREE.DirectionalLight('#fff', .5); rim.position.set(-24, 20, -34); scene.add(hemi, sun, rim); for (let i = 0; i < 4; i++) { const l = new THREE.PointLight('#fff', 0, 30, 1.4); scene.add(l); lights.push(l); }
    quads = makeQuads(); scene.add(quads.mesh);
    proxy = new THREE.Object3D(); scene.add(proxy); giz = new THREE.TransformControls(cam, gl.domElement); giz.size = .8; scene.add(giz); giz.addEventListener('dragging-changed', ev => { orbit.enabled = !ev.value && camMode == 'free'; gizBusy = ev.value; onGizmo(ev.value ? 'start' : 'end', proxy); }); giz.addEventListener('objectChange', () => onGizmo('move', proxy));
    const hdr = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, samples: devicePixelRatio < 2 ? 4 : 0 }; composer = new THREE.EffectComposer(gl, new THREE.WebGLRenderTarget(4, 4, hdr)); composer.addPass(new THREE.RenderPass(scene, cam)); bloom = new THREE.UnrealBloomPass(new THREE.Vector2(256, 256), .5, .66, .97); for (const r of [bloom.renderTargetBright, ...bloom.renderTargetsHorizontal, ...bloom.renderTargetsVertical]) r.texture.type = THREE.HalfFloatType; composer.addPass(bloom);
    post = new THREE.ShaderPass({ uniforms: { tDiffuse: { value: null }, fc: { value: new C() }, fa: { value: 0 }, bw: { value: 0 }, inv: { value: 0 }, tint: { value: new C('#fff') }, con: { value: 0 }, sat: { value: 0 } }, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'uniform sampler2D tDiffuse;uniform vec3 fc,tint;uniform float fa,bw,inv,con,sat;varying vec2 u;void main(){vec3 c=max(texture2D(tDiffuse,u).rgb,vec3(0.));float m=max(c.r,max(c.g,c.b));if(m>.8){float n=.8+.2*(1.-exp(-(m-.8)*2.2));c=mix(c/m*n,vec3(n),clamp((m-1.)*.24,0.,.92));}vec2 q=u-.5;c*=1.-dot(q,q)*.42*(1.-fa);float l=dot(c,vec3(.3,.59,.11));c=mix(vec3(l),c,1.+sat);c=(c-.5)*(1.+con)+.5;c*=tint;float b=smoothstep(.42,.52,l);b=mix(b,1.-b,inv);c=mix(c,vec3(b),bw);c=mix(c,fc,fa);gl_FragColor=vec4(clamp(c,0.,1.),1.);}' }); composer.addPass(post);
    bars = [...el.querySelectorAll('.bar')]; lines = el.querySelector('.sl'); title = el.querySelector('.mv'); let dx, dy; const cv = gl.domElement;
    cv.addEventListener('pointerdown', ev => { dx = ev.clientX; dy = ev.clientY; }); cv.addEventListener('pointerup', ev => { if (gizBusy || Math.hypot(ev.clientX - dx, ev.clientY - dy) > 5) return; const b = cv.getBoundingClientRect(), rc = new THREE.Raycaster(); rc.setFromCamera({ x: (ev.clientX - b.left) / b.width * 2 - 1, y: 1 - (ev.clientY - b.top) / b.height * 2 }, cam); const hit = rc.intersectObjects(Object.values(rigs).map(r => r.g), true)[0]; let o = hit?.object; if (o?.isSkinnedMesh) { const i = hit.face.a, w = o.geometry.attributes; let k = 0; for (let q = 1; q < 4; q++) if (w.skinWeight.array[i * 4 + q] > w.skinWeight.array[i * 4 + k]) k = q; return onPick({ actor: Object.keys(rigs).find(a => rigs[a].g == o.parent), part: o.userData.names[w.skinIndex.array[i * 4 + k]] }, hit.point); } while (o && !o.userData.part) o = o.parent; onPick(o ? o.userData : null, hit?.point); });
    setLook('dusk'); window.viewSize = new ResizeObserver(size); window.viewSize.observe(el); size();
  }
  function size() { const w = Math.max(2, wrap.clientWidth), h = Math.max(2, wrap.clientHeight); gl.setSize(w, h); composer.setPixelRatio(gl.getPixelRatio()); composer.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); if (comp) draw(time); }
  function load(c) {
    comp = c; fkCache.clear(); for (const k in rigs) scene.remove(rigs[k].g); rigs = {}; for (const a of c.actors) { rigs[a.id] = buildRig(a); rigs[a.id].g.visible = !staged; scene.add(rigs[a.id].g); }
    solids.forEach(s => { scene.remove(s.mesh); s.mesh.material.dispose(); }); solids = c.prims.filter(p => p.k == 'pr' && !p.alt).map(p => { const mesh = new THREE.Mesh(Shapes.has(p.sh) ? shapeGeo(p) : geo(p.sh), mat(p)); mesh.visible = false; if (p.ac !== undefined || p.mat == 'force') mesh.renderOrder = 5; mesh.castShadow = p.mat == 'rock'; scene.add(mesh); return { p, mesh }; });
  }
  function draw(t) {
    if (!comp) return; time = t; const P = comp.prims, live = (k, f) => { for (const p of P) if (p.k == k) { const l = t - p.t; if (l >= 0 && l < p.d) f(p, l / p.d, l); } };
    fkNow = partsAt(t); for (const a of comp.actors) for (const n in rigs[a.id].parts) { const m = rigs[a.id].parts[n]; m.matrix.copy(fkNow[a.id][n]); if (a.scale) m.matrix.scale(tv.set(a.scale, a.scale, a.scale)); m.matrixWorldNeedsUpdate = true; }
    // camera
    let sx = 0, sy = 0; live('sh', (p, u) => { const k = p.amp * (1 - u) ** 2; sx += Math.sin(t * 83) * Math.sin(t * 31) * k; sy += Math.sin(t * 71 + 2) * Math.sin(t * 37) * k; }); const keep = cam.position.clone();
    if (camMode == 'cut' && comp.camera.length) { const [a, z, u] = Core.seg(comp.camera, t, q => q.t, q => q.ease); const q = i => a.pos[i] + (z.pos[i] - a.pos[i]) * u, l = i => a.look[i] + (z.look[i] - a.look[i]) * u; cam.position.set(q(0), q(1), q(2)); cam.up.set(0, 1, 0); cam.lookAt(l(0), l(1), l(2)); cam.rotateZ((a.roll + (z.roll - a.roll) * u) * D); cam.fov = a.fov + (z.fov - a.fov) * u; }
    else { cam.fov = 60; orbit.update(); } const tall = !crop && cam.aspect < 1.2 ? 1.2 / cam.aspect : 1, fv = cam.fov; if (crop) cam.fov = 2 / D * Math.atan(Math.tan(fv * D / 2) / Math.min(1, cam.aspect / crop) / (filming ? 1 : .94)); if (tall > 1) cam.fov = Math.min(110, 2 / D * Math.atan(Math.tan(fv * D / 2) * Math.min(1.7, tall))); cam.updateProjectionMatrix(); if (sx || sy) { cam.translateX(sx * .6); cam.translateY(sy * .6); } cam.updateMatrixWorld();
    // world
    let w = 0; const W = dome.material.uniforms, Fl = floor.material.uniforms; live('wd', (p, u) => { const k = curve(p.ac, u); if (k >= w) { w = k; W.t.value.copy(col(p.top)); W.h.value.copy(col(p.hor)); Fl.g.value.copy(col(p.gr)); Fl.h.value.copy(col(p.hor)).multiplyScalar(1.16); stars.material.opacity = k * Math.min(1, p.stars || 0); hemi.userData.h = p.hor; } }); W.w.value = w; Fl.w.value = w; Fl.e.value.copy(cam.position); floor.visible = w > .001; plate.visible = w < .999; if (!w) stars.material.opacity = 0; dome.position.copy(cam.position); hemi.intensity = look.hemi[1] * (1 - w * .55); hemi.color.set(look.hemi[0]); if (w) hemi.color.lerp(col(hemi.userData.h), w * .6); sun.intensity = look.sun[1] * (1 - w * .5); rim.intensity = look.rim[1]; rim.color.set(look.rim[0]); if (w) rim.color.lerp(col(hemi.userData.h), w * .7);
    lights.forEach(l => l.intensity = 0); let li = 0; const cand = []; live('li', (p, u) => { const f = frame(p, t, u); if (p.off) f.pos.add(tv.set(...p.off).applyQuaternion(f.q)); cand.push([p.b * curve(p.ac ?? 1, u), p, f.pos]); }); cand.sort((a, b) => b[0] - a[0]).slice(0, 4).forEach(([b, p, pos]) => { const l = lights[li++]; l.position.copy(pos); l.color.copy(col(p.c)); l.intensity = b * (.13 + .17 * w); l.distance = p.range * 1.3; }); lights.forEach((l, i) => { Fl.lp.value[i].set(l.position.x, l.position.y, l.position.z, Math.max(1, l.distance)); Fl.lc.value[i].set(l.color.r, l.color.g, l.color.b).multiplyScalar(l.intensity); });
    drawBones(); solids.forEach(s => drawSolid(s, t)); quads.n = 0; for (const p of P) if (p.k == 'pt' && !p.alt) drawParticles(p, t); live('ln', (p, u, l) => { if (!p.alt) drawLine(p, t, u, l); }); quads.g.setDrawRange(0, quads.n * 6); for (const k of ['position', 'uv', 'col', 'em', 'x2']) { const a = quads.g.attributes[k]; a.updateRange.count = quads.n * 4 * a.itemSize; a.needsUpdate = true; }
    // screen
    const U = post.uniforms; U.fa.value = U.bw.value = U.con.value = U.sat.value = 0; U.tint.value.set('#fff'); let bar = 0, txt = null, sl = null; live('sc', (p, u) => { const k = curve(p.ac ?? 1, u); if (p.m == 'flash' && k > U.fa.value) { U.fa.value = k; U.fc.value.copy(col(p.c)); } if (p.m == 'bw') { U.bw.value = 1; U.inv.value = p.inv || 0; } if (p.m == 'grade') { U.con.value += (p.con || 0) * k; U.sat.value += (p.sat || 0) * k; U.tint.value.lerp(col(p.c), k); } if (p.m == 'bars') bar = Math.max(bar, p.size * k); if (p.m == 'text') txt = [p, k, curve(p.sc ?? 1, u)]; if (p.m == 'lines') sl = [p, k]; });
    bars.forEach(b => b.style.height = bar * 100 + '%'); title.hidden = !txt; if (txt) { title.textContent = txt[0].text; title.style.color = txt[0].c; title.style.opacity = txt[1]; title.style.fontSize = txt[0].st ? Math.min(txt[0].st == 'ko' ? Math.max(90, Math.min(250, innerWidth * .18)) : Math.max(56, Math.min(150, innerWidth * .11)), wrap.clientWidth * .9 / (.52 * Math.max(3, ...txt[0].text.split(' ').map(w => w.length)))) + 'px' : ''; title.dataset.st = txt[0].st || ''; title.style.transform = txt[0].st ? `translateY(-50%) rotate(-5deg) scale(${txt[2]})` : ''; title.style.top = txt[0].st ? '48%' : txt[0].low ? '' : '12%'; title.style.bottom = txt[0].low ? `calc(${bar * 100}% + 4%)` : ''; }
    speed(sl, t); const gv = giz.visible; if (playing) giz.visible = false; composer.render(); giz.visible = gv; cam.fov = fv; if (camMode == 'free' && (sx || sy)) cam.position.copy(keep);
  }
  // Speed lines: thin wedges from the edge inwards, redrawn 14 times a second. Runtime.luau uses the same angles.
  function speed(s, t) {
    lines.hidden = !s; if (!s) return; const [p, k] = s, w = lines.width = wrap.clientWidth, h = lines.height = wrap.clientHeight, x = lines.getContext('2d'), R = Math.hypot(w, h) / 2, tick = Math.floor(t * 14); x.fillStyle = p.c; x.globalAlpha = k * .85; x.translate(w / 2, h / 2);
    for (let i = 0; i < p.n; i++) { const a = (i + hash(tick, i) * .9) / p.n * 6.2832, r0 = (p.hole + hash(i, tick) * .35) * R, th = (.004 + hash(i, tick + 5) * .012) * 1.6; x.beginPath(); x.moveTo(Math.cos(a) * r0 * (w > h ? 1.1 : .8), Math.sin(a) * r0 * (w > h ? .75 : 1.1)); x.lineTo(Math.cos(a - th) * R * 1.3, Math.sin(a - th) * R * 1.3); x.lineTo(Math.cos(a + th) * R * 1.3, Math.sin(a + th) * R * 1.3); x.fill(); }
  }
  // Skeleton overlay for the rig viewer: a line from each joint to the next, drawn over the body
  function drawBones() {
    if (!skeleton) return void (bones && (bones.visible = false)); if (!bones) { bones = new THREE.Group(); const m = c => ({ color: c, depthTest: false, transparent: true, opacity: .95 }); bones.add(new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial(m('#ffd15c'))), new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ ...m('#ffffff'), size: 9, sizeAttenuation: false }))); bones.renderOrder = 20; bones.children.forEach(c => { c.renderOrder = 20; c.frustumCulled = false; }); scene.add(bones); }
    bones.visible = true; const seg = [], pts = []; for (const a of comp.actors) { const T = Rig.table(a), W = fkNow[a.id], J = {}; for (const n in T) if (T[n][0]) J[n] = new V3(...T[n][3]).applyMatrix4(W[n]); for (const n in J) { pts.push(...J[n].toArray()); const par = T[n][0]; if (J[par]) seg.push(...J[par].toArray(), ...J[n].toArray()); if (!Object.values(T).some(q => q[0] == n)) { const e = new V3(0, n == 'Head' ? .6 * (a.scale || 1) : -T[n][1][1] / 2, 0).applyMatrix4(W[n]); seg.push(...J[n].toArray(), ...e.toArray()); pts.push(...e.toArray()); } } }
    bones.children.forEach((c, i) => { c.geometry.dispose(); c.geometry = new THREE.BufferGeometry(); c.geometry.setAttribute('position', new THREE.Float32BufferAttribute(i ? pts : seg, 3)); });
  }
  let crop = 0, filming = false, playing = false, skeleton = false, bones, lines, staged = null;
  // Renders at a fixed size, whatever the window is. shot(t) draws one moment and hands back the canvas.
  function film(w, h) { const pr = gl.getPixelRatio(), f0 = crop; filming = true; crop = w / h; window.viewSize.unobserve(wrap); giz.detach(); gl.setPixelRatio(1); gl.setSize(w, h, false); composer.setPixelRatio(1); composer.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); return { shot(t) { draw(t); return gl.domElement; }, end() { filming = false; crop = f0; gl.setPixelRatio(pr); window.viewSize.observe(wrap); size(); } }; }
  return {
    film, set frame(a) { crop = a || 0; if (comp) draw(time); }, get frame() { return crop; },
    set skeleton(b) { skeleton = b; }, orbitTo(yaw, pitch) { const d = cam.position.distanceTo(orbit.target); cam.position.set(Math.sin(yaw) * Math.cos(pitch) * d, Math.sin(pitch) * d, Math.cos(yaw) * Math.cos(pitch) * d).add(orbit.target); }, get yaw() { return Math.atan2(cam.position.x - orbit.target.x, cam.position.z - orbit.target.z); }, get pitch() { return Math.asin(clamp((cam.position.y - orbit.target.y) / cam.position.distanceTo(orbit.target), -1, 1)); },
    ground(x, y) { const b = gl.domElement.getBoundingClientRect(); if (x < b.left || x > b.right || y < b.top || y > b.bottom) return null; const rc = new THREE.Raycaster(); rc.setFromCamera({ x: (x - b.left) / b.width * 2 - 1, y: 1 - (y - b.top) / b.height * 2 }, cam); const p = new V3(); return rc.ray.intersectPlane(new THREE.Plane(up, 0), p) && p.length() < 90 ? [Core.R3(p.x), 0, Core.R3(p.z)] : [0, 0, -14]; },
    // Skeleton editor: shows one still body instead of the actors
    stage(m) { if (staged) scene.remove(staged); staged = m || null; if (m) scene.add(m); for (const k in rigs) rigs[k].g.visible = !m; },
    project(p) { const v = new V3(...p).project(cam); return [(v.x + 1) / 2 * wrap.clientWidth, (1 - v.y) / 2 * wrap.clientHeight]; },
    // the point p moved to a place on the screen, staying at its depth
    slide(p, x, y) { const b = gl.domElement.getBoundingClientRect(), rc = new THREE.Raycaster(), n = new V3(); rc.setFromCamera({ x: (x - b.left) / b.width * 2 - 1, y: 1 - (y - b.top) / b.height * 2 }, cam); cam.getWorldDirection(n); const o = rc.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(n, new V3(...p)), new V3()); return o ? o.toArray() : p; },
    get depthAxis() { const n = cam.getWorldDirection(new V3()); return Math.abs(n.x) > .92 ? 0 : Math.abs(n.z) > .92 ? 2 : -1; },
    init, load, draw, setLook, STAGES, get ready() { return sheetsReady; }, sprite, NAMES, get quads() { return quads.n; }, get canvas() { return gl.domElement; }, setPlaying(b) { playing = b; }, setQuality(q) { quality = q; },
    setCam(m) { if (m == 'free' && camMode == 'cut') { const d = new V3(0, 0, -1).applyQuaternion(cam.quaternion); orbit.target.copy(cam.position).addScaledVector(d, Math.max(6, Math.min(30, cam.position.length()))); cam.up.set(0, 1, 0); } camMode = m; orbit.enabled = m == 'free'; giz.enabled = true; },
    camPose() { const d = new V3(0, 0, -1).applyQuaternion(cam.quaternion), k = camMode == 'free' ? cam.position.distanceTo(orbit.target) : 12; return { pos: cam.position.toArray().map(Core.R3), look: cam.position.clone().addScaledVector(d, k).toArray().map(Core.R3), fov: Math.round(cam.fov) }; },
    look(pos, tgt) { cam.position.set(...pos); cam.up.set(0, 1, 0); cam.lookAt(...tgt); orbit.target.set(...tgt); },
    gizmo(mode, matrix) { if (!mode) return giz.detach(); giz.setMode(mode); giz.setSpace(mode == 'rotate' ? 'local' : 'world'); if (!gizBusy) { matrix.decompose(proxy.position, proxy.quaternion, proxy.scale); proxy.updateMatrixWorld(); } giz.attach(proxy); }, get gizBusy() { return gizBusy; },
    fk: () => fkNow, setCustom(id, parts, table, skin) { if (skin) { skin.geo.boundingSphere = new THREE.Sphere(new V3(), 1e4); bend[id] = skin; } else delete bend[id]; if (parts) { custom[id] = parts; Rig.custom[id] = table; } else { delete custom[id]; delete Rig.custom[id]; } }, get custom() { return custom; }, attachM,
  };
})();
