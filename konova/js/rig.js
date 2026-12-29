// Pose sampling and forward kinematics for R15 and R6. The Luau runtime mirrors localPose().
'use strict';
const Rig = (() => {
  const { D, RIGS, seg, J, EXTRA } = Core, V = (a = [0, 0, 0]) => new THREE.Vector3(...a);
  const quat = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x * D, y * D, z * D, 'XYZ'));
  const I = new THREE.Quaternion();
  function sample(tr, joint, t) { const k = tr?.[joint]; if (!k) return I.clone(); const [a, z, u] = seg(k, t, q => q[0], q => q[4]); return quat(a[1], a[2], a[3]).slerp(quat(z[1], z[2], z[3]), u); }
  function rootAt(tr, t) { const k = tr?.root; if (!k) return V(); const [a, z, u] = seg(k, t, q => q[0], q => q[4]); return V(a.slice(1, 4)).lerp(V(z.slice(1, 4)), u); }
  // Part name -> {q, p}: the motion each joint adds, in part space. R6 folds the 15 joints into 6.
  function localPose(rig, tr, t) {
    const q = {}; for (const j of J) q[j] = sample(tr, j, t); const o = {}, p = rootAt(tr, t); for (const j in EXTRA) if (tr?.[j]) o[j] = { q: sample(tr, j, t), p: V() }; const part = (a, k) => I.clone().slerp(a, k);
    if (rig === 'R15') { for (const j of J) o[j] = { q: q[j], p: V() }; o.LowerTorso.p = p; return o; }
    const back = q.UpperTorso.clone().invert();
    o.Torso = { q: q.LowerTorso.clone().multiply(q.UpperTorso), p }; o.Head = { q: q.Head, p: V() };
    for (const s of ['Right', 'Left']) { o[s + ' Arm'] = { q: q[s + 'UpperArm'].clone().multiply(part(q[s + 'LowerArm'], .4)), p: V() }; o[s + ' Leg'] = { q: back.clone().multiply(q[s + 'UpperLeg']).multiply(part(q[s + 'LowerLeg'], .35)), p: V() }; }
    return o;
  }
  const custom = {}; // 'model|rig' -> joint table of an imported character
  const key = a => a.model ? a.model + '|' + a.rig : '', cache = new WeakMap();
  // Joint table of an actor, with its own joints if imported and scaled to its size
  function table(a) { const R = custom[key(a)] || RIGS[a.rig], s = a.scale || 1; if (s == 1) return R; let m = cache.get(R); if (!m) cache.set(R, m = {}); return m[s] ||= Object.fromEntries(Object.entries(R).map(([n, [p, z, c0, c1, ...r]]) => [n, [p, z.map(x => x * s), c0?.map(x => x * s), c1?.map(x => x * s), ...r]])); }
  const cf = (p, q = I) => new THREE.Matrix4().compose(V(p), q, V([1, 1, 1]));
  // World matrix of every part. Actor origin is on the ground under the character.
  function fk(actor, tr, t) {
    const R = table(actor), L = localPose(actor.rig, tr, t), o = {}; o.HumanoidRootPart = cf([actor.pos[0], actor.pos[1] + 3 * (actor.scale || 1), actor.pos[2]], quat(0, actor.yaw, 0));
    for (const n in R) { const [par, , c0, c1] = R[n]; if (!par) continue; o[n] = o[par].clone().multiply(cf(c0)).multiply(new THREE.Matrix4().compose(L[n]?.p || V(), L[n]?.q || I, V([1, 1, 1]))).multiply(cf(c1.map(x => -x))); } return o;
  }
  // Matrix at a canonical R15 part name on either rig
  function attach(actor, parts, name) { if (actor.rig === 'R15') return parts[name]; const [n, y] = Core.R6PART[name]; return parts[n].clone().multiply(cf([0, y * (actor.scale || 1), 0])); }
  return { quat, localPose, fk, attach, cf, sample, rootAt, custom, key, table };
})();
if (typeof module !== 'undefined') module.exports = Rig;
