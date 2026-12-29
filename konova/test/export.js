// node test/export.js <outdir>  Writes every preset (and one scene with every effect, on both rigs) as .rbxmx, plus expected poses.
global.THREE = require('../vendor/three.min.js'); global.Shapes = require('../js/shapes.js'); global.Sfx = require('../js/sfx.js'); global.Core = require('../js/core.js'); global.Rig = require('../js/rig.js'); require('../js/motion.js'); global.LUAU = require('../js/luau.js');
const Export = require('../js/export.js'), Presets = require('../js/presets.js'), fs = require('fs'), out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
const every = { name: 'Every effect', dur: 6, actors: [{ id: 'A', rig: 'R6', look: 'armored' }, { id: 'B', rig: 'R15', look: 'mage' }], anim: { A: [{ t: 0, pose: 'idle' }, { t: 1, pose: 'windup', ease: 'bounce' }, { t: 2, pose: 'slash', ease: 'back' }, { t: 4, pose: 'down' }] }, camera: [{ t: 0, pos: [9, 9, 9], look: [0, 3, 0] }], effects: Object.keys(Core.FX).map((type, i) => ({ type, t: i % 7 * .3, ...(i % 3 ? {} : { at: 'A.RightHand' }), soundId: '123', kind: type == 'sound' ? 'custom' : undefined, recipe: { layers: [{ w: 'sine', f0: 90, f1: 30 }] } })) };
const A = require('../js/assets.js'); global.Assets = A.Assets;
const mixes = Object.keys(A.FightStyles).map((style, i) => ({ ...A.Mixer.build({ style, ask: ['dribble then ground break', 'red punch barrage', 'dark sky lightning', 'ice spikes'][i], rig: i % 2 ? 'R6' : 'R15' }), name: 'Mix ' + style }));
for (const a of A.Assets.list) { Core.compile(A.Assets.demo(a)); A.Assets.sound(a, 0); }
// a creature with a jaw, wings and a tail, on both rigs
const bones = ['R15', 'R6'].map(rig => { const T = JSON.parse(JSON.stringify(Core.RIGS[rig])), up = rig == 'R6' ? 'Torso' : 'UpperTorso', lo = rig == 'R6' ? 'Torso' : 'LowerTorso'; for (const [n, p, at] of [['Jaw', 'Head', [0, -.3, -.4]], ['RightWing', up, [.5, .5, .5]], ['LeftWing', up, [-.5, .5, .5]], ['Tail1', lo, [0, 0, .5]], ['Tail2', 'Tail1', [0, 0, .5]], ['Tail3', 'Tail2', [0, 0, .5]]]) T[n] = [p, [.4, .4, 1], at, [0, 0, -.5], n, T.Head[5]]; const s = Core.clean({ name: 'Creature bones ' + rig, dur: 4, actors: [{ id: 'A', rig, model: 'mtest' }], anim: { A: [{ t: 0, pose: 'idle' }, { t: 1, pose: 'windup' }, { t: 1.4, pose: 'slash' }, { t: 3, pose: 'idle', pos: [0, 0, -6] }] }, effects: [] }); Rig.custom[Rig.key(s.actors[0])] = T; return s; });
const all = [...Presets, ...mixes, every, ...bones].map(Core.clean), exp = {};
for (const s of all) {
  const c = Core.compile(s); if (JSON.stringify(c.prims, (k, v) => typeof v == 'number' && !isFinite(v) ? 'BAD' : v).includes('BAD')) throw Error('non-finite number in ' + s.name);
  if (JSON.stringify(Core.clean(Core.copy(s))) != JSON.stringify(s)) throw Error('clean() is not stable for ' + s.name);
  if (/^Creature bones/.test(s.name)) { const tr = c.anim.A; for (const j in Core.EXTRA) if (!(tr[j]?.length > 2)) throw Error(s.name + ': no motion for ' + j); }
  const n = Export.safe(s.name), x = Export.scene(s, n.length % 2 ? { surface: '1', splash: '2', fire: '3', puff: '4', beam: '5' } : {}); // every other scene with uploaded textures
  fs.writeFileSync(`${out}/${n}.rbxmx`, x); console.log(n.padEnd(22), 'primitives', String(c.prims.length).padStart(4), ' file', Math.round(x.length / 1024) + ' KB', ' compiled', Math.round(JSON.stringify(c.prims).length / 1024) + ' KB');
  exp[n] = [.3, 1.13, 2.4, 3.55].flatMap(t => c.actors.map(a => { const w = Rig.fk(a, c.anim[a.id], t), o = {}; for (const k in w) { const e = w[k].elements; o[k] = [e[12], e[13], e[14], e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10]].map(q => +q.toFixed(4)); } return { t, id: a.id, parts: o }; }));
}
fs.writeFileSync(`${out}/expected.json`, JSON.stringify(exp)); fs.writeFileSync(`${out}/plugin.rbxmx_`, Export.plugin());
for (const junk of [null, 5, {}, { effects: [{ type: 'nope' }, { type: 'beam', width: 'NaN', to: [1] }, null], actors: 'x', anim: { A: [null, { pose: 4 }] }, camera: [{}] }, { effects: [{ type: 'drawing', lines: [[1, 2], [[0, 0, 0]]] }, { type: 'creature', path: [[0, 0, 0], [0, 0, 0]] }] }]) Core.compile(Core.clean(junk));
console.log('junk input survives');
