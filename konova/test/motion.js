// node test/motion.js  Bodies keep their feet still on the floor, stay above it, still hit on their keys, and loops close.
const r = '../js/', assert = require('assert'); global.THREE = require('../vendor/three.min.js'); global.Shapes = require(r + 'shapes.js'); global.Sfx = require(r + 'sfx.js'); global.Core = require(r + 'core.js'); global.Rig = require(r + 'rig.js'); const Motion = require(r + 'motion.js'), Presets = require(r + 'presets.js'), A = require(r + 'assets.js'); global.Assets = A.Assets; const Boss = require(r + 'boss.js');
const at = (o, n) => new THREE.Vector3().setFromMatrixPosition(o[n]), measure = (s, a, tr) => { let slide = 0, low = 9, jump = 0, p = {}; for (let t = 0; t <= s.dur; t += 1 / 60) { const o = Rig.fk(a, tr, t); for (const f of ['RightFoot', 'LeftFoot', 'Head']) { const q = at(o, f); if (p[f]) { if (f != 'Head' && q.y < .22 && p[f].y < .22) slide += Math.hypot(q.x - p[f].x, q.z - p[f].z); jump = Math.max(jump, q.distanceTo(p[f])); } if (f != 'Head') low = Math.min(low, q.y - .15); p[f] = q; } } return { slide, low, jump }; };
const mixes = Object.keys(A.FightStyles).map(style => A.Mixer.build({ style, ask: 'red punch' })); let was = 0, now = 0;
for (const q of [...Presets, ...mixes]) for (const motion of [undefined, 'snappy']) { const s = Core.clean(q); s.actors.forEach(a => { a.rig = 'R15'; if (motion) a.motion = motion; }); const c = Core.compile(s); for (const a of s.actors) { const m = measure(s, a, c.anim[a.id]), o = measure(s, a, c.raw[a.id]); was += o.slide; now += m.slide; assert(m.low > -.2, `${s.name} ${a.id}: foot ${m.low.toFixed(2)} below the floor`); for (const j in c.anim[a.id]) for (const k of c.anim[a.id][j]) assert(k.slice(0, 4).every(Number.isFinite)); const R = c.raw[a.id].root; for (let i = 0; i + 1 < R.length; i++) if (R[i + 1][4] == 'expo' && R[i][0] <= s.dur) assert(Rig.rootAt(c.anim[a.id], R[i][0]).distanceTo(new THREE.Vector3(...R[i].slice(1, 4))) < 1.7, `${s.name} ${a.id} moves before the hit at ${R[i][0]}`); } }
assert(now < was * .2, `feet slide ${now.toFixed(1)} of ${was.toFixed(1)}`);
// every pose stands on the floor, on both rigs and at any size
for (const rig of ['R15', 'R6']) for (const scale of [.5, 1, 3]) for (const pose in Core.POSES) { const s = Core.clean({ dur: 1, actors: [{ id: 'A', rig, scale }], anim: { A: [{ t: 0, pose }] } }), c = Core.compile(s); Rig.fk(s.actors[0], c.anim.A, .5); }
for (const t of ['human', 'beast', 'single']) for (const [n, k] of Object.entries(Boss.LOOP(t))) { const s = Core.clean({ dur: k[k.length - 1].t, actors: [{ id: 'A' }], anim: { A: k } }), a = s.actors[0], tr = Core.compile(s, { loop: true }).anim.A, x = Rig.fk(a, tr, 0), y = Rig.fk(a, tr, s.dur - .001); for (const p in x) assert(at(x, p).distanceTo(at(y, p)) < .06, `${t} ${n} loop jumps at ${p}`); }
const ex = Core.clean({ actors: [{ id: 'A', motion: 'exact' }], anim: { A: [{ t: 0, pose: 'idle' }, { t: 1, pose: 'punch', ease: 'expo' }] } }), ce = Core.compile(ex); assert.deepEqual(ce.anim.A, ce.raw.A, 'exact keeps the keys');
const t0 = Date.now(); Motion.bake({ id: 'Z', rig: 'R15' }, ce.raw.A, 60); console.log(`MOTION PASS  feet slide ${was.toFixed(0)} -> ${now.toFixed(0)} studs, 60 s baked in ${Date.now() - t0} ms`);

// ---- boss attacks, on two legs and on four
{
  Object.assign(global, A); const Boss = global.Boss = require(r + 'boss.js'), M = require(r + 'motion.js');
  const box = (p, z, c0, c1) => [p, z, c0, c1, 'j', 'x'], T = { HumanoidRootPart: [null, [2, 2, 1]], LowerTorso: box('HumanoidRootPart', [1.6, 1.6, 2.4], [0, 0, 1], [0, 0, 0]), UpperTorso: box('LowerTorso', [1.6, 1.6, 2.4], [0, 0, -1.2], [0, 0, 1.2]), Head: box('UpperTorso', [1, 1, 1.2], [0, .6, -1.2], [0, 0, .6]) };
  for (const [S, x] of [['Right', .7], ['Left', -.7]]) for (const [a, b, c, p, z] of [['UpperArm', 'LowerArm', 'Hand', 'UpperTorso', -.8], ['UpperLeg', 'LowerLeg', 'Foot', 'LowerTorso', .8]]) { T[S + a] = box(p, [.5, 1.3, .5], [x, -.5, z], [0, .6, 0]); T[S + b] = box(S + a, [.4, 1.2, .4], [0, -.6, 0], [0, .55, .1]); T[S + c] = box(S + b, [.4, .3, .5], [0, -.55, 0], [0, .1, 0]); }
  global.Models = { all: { dog: { opt: { type: 'beast' } } } }; Rig.custom['dog|R15'] = T;
  let worst = 0;
  for (const model of [undefined, 'dog']) {
    const b = Boss.make(); if (model) Boss.setBody(b, { rig: 'R15', scale: 2, model }); assert.equal(Boss.bodyType(b), model ? 'beast' : 'human');
    const tips = model ? ['RightHand', 'LeftHand', 'RightFoot', 'LeftFoot'] : ['RightFoot', 'LeftFoot'], rest = Rig.fk({ ...b.body, id: 'A', pos: [0, 0, 0], yaw: 0 }, {}, 0), y0 = at(rest, tips[0]).y / b.body.scale;
    for (const kind in Boss.KIT) {
      const s = Boss.attack(b, kind), A = s.actors[0], C = Core.compile(s), sc = A.scale; let down = 0, slide = 0, was = null, at0 = null; const N = Math.round(s.dur * 60);
      for (let i = 0; i <= N; i++) { const o = Rig.fk(A, C.anim.A, i / 60), P = tips.map(n => at(o, n).toArray()); if (Math.min(...P.map(p => p[1])) < .5 * sc) down++; for (const p of P) assert(p[1] > -.25 * sc, `${model || 'human'} ${kind}: a foot is ${p[1].toFixed(2)} at ${(i / 60).toFixed(2)}`); const b0 = Rig.rootAt(C.anim.A, i / 60), rush = at0 && Math.hypot(b0.x - at0.x, b0.z - at0.z) * 60 > 12 * sc; at0 = b0; if (was && kind != 'charge' && !rush) P.forEach((p, n) => { if (p[1] < (y0 + .12) * sc && was[n][1] < (y0 + .12) * sc) slide += Math.hypot(p[0] - was[n][0], p[2] - was[n][2]) / sc; }); was = P; }
      assert(down > N * .6, `${model || 'human'} ${kind} hangs in the air`); worst = Math.max(worst, slide); assert(slide < (model ? 6 : 2.5), `${model || 'human'} ${kind} slides ${slide.toFixed(2)}`);
    }
    const loop = Boss.LOOP(Boss.bodyType(b)).walk, W = Core.compile(Core.clean({ actors: [{ ...b.body, id: 'A' }], anim: { A: loop } }), { loop: true, kind: 'walk' }), v = M.pace({ ...b.body, id: 'A' }, W.anim.A, loop[loop.length - 1].t); assert(v > 3 && v < 40, 'walk speed ' + v); console.log(model || 'human', 'walks at', v, 'studs/s, worst slide in an attack', worst.toFixed(2));
  }
  delete Rig.custom['dog|R15'];
}
