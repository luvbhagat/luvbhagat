// Turns a scene into files Roblox Studio opens: .rbxmx models, KeyframeSequences, the plugin, a zip.
'use strict';
const Export = (() => {
  const { D, RIGS, R6ROT } = Core, esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]).replace(/[^\t\n\r\x20-\uFFFD]/g, '');
  let refs = 0; const f = x => +x.toFixed(5) || 0;
  const P = { // property writers
    s: (n, v) => `<string name="${n}">${esc(v)}</string>`, src: v => `<ProtectedString name="Source"><![CDATA[${v.replace(/]]>/g, ']]]]><![CDATA[>')}]]></ProtectedString>`,
    b: (n, v) => `<bool name="${n}">${!!v}</bool>`, t: (n, v) => `<token name="${n}">${v}</token>`, f: (n, v) => `<float name="${n}">${f(v)}</float>`, ref: (n, v) => `<Ref name="${n}">${v}</Ref>`,
    v3: (n, v) => `<Vector3 name="${n}"><X>${f(v[0])}</X><Y>${f(v[1])}</Y><Z>${f(v[2])}</Z></Vector3>`, col: (n, h) => `<Color3uint8 name="${n}">${(0xff000000 + parseInt(h.slice(1), 16)) >>> 0}</Color3uint8>`,
    cf: (n, m) => { const e = m.elements; return `<CoordinateFrame name="${n}"><X>${f(e[12])}</X><Y>${f(e[13])}</Y><Z>${f(e[14])}</Z><R00>${f(e[0])}</R00><R01>${f(e[4])}</R01><R02>${f(e[8])}</R02><R10>${f(e[1])}</R10><R11>${f(e[5])}</R11><R12>${f(e[9])}</R12><R20>${f(e[2])}</R20><R21>${f(e[6])}</R21><R22>${f(e[10])}</R22></CoordinateFrame>`; },
  };
  const item = (cls, name, props = '', kids = '', ref = 'U' + refs++) => `<Item class="${cls}" referent="${ref}"><Properties>${P.s('Name', name)}${props}</Properties>${kids}</Item>`;
  const file = body => `<roblox xmlns:xmime="http://www.w3.org/2005/05/xmlmime" version="4">${body}</roblox>`;
  const module = (name, src, kids) => item('ModuleScript', name, P.src(src), kids);
  const M4 = () => new THREE.Matrix4(), T = v => M4().makeTranslation(...v), rot = r => M4().makeRotationFromQuaternion(Rig.quat(...r));

  function rigModel(a, animKids) {
    const sc = a.scale || 1, boxes = a.model && typeof Models != 'undefined' ? Models.boxes(a) : null, R = Rig.table(a), id = n => `P${a.id}_${n.replace(' ', '_')}`; let kids = ''; const world = Rig.fk({ ...a, pos: [0, 0, 0], yaw: 0 }, {}, 0), base = (sz, m, h, x = '') => P.v3('size', sz) + P.cf('CFrame', m) + P.col('Color3uint8', h) + P.b('Anchored', 0) + P.t('TopSurface', 0) + P.t('BottomSurface', 0) + P.t('Material', 256) + x;
    for (const n in R) {
      const [par, size, c0, c1, joint, slot] = R[n]; let sub = '';
      if (par) { const tw = a.rig == 'R6' && R6ROT[joint] ? rot(R6ROT[joint]) : M4(); const props = P.cf('C0', T(c0).multiply(tw)) + P.cf('C1', T(c1).multiply(tw)) + P.ref('Part0', id(par)) + P.ref('Part1', id(n)); sub += item('Motor6D', joint, props); }
      if (n == 'Head' && !boxes) sub += item('SpecialMesh', 'Mesh', P.t('MeshType', 0) + P.v3('Scale', [1.25, 1.25, 1.25])) + item('Decal', 'face', P.t('Face', 5) + '<Content name="Texture"><url>rbxasset://textures/face.png</url></Content>');
      const headSize = size.map(x => Math.max(.05, x));
      kids += item('Part', n, base(headSize, world[n], par ? a.colors[slot] : '#888888', P.f('Transparency', par && !boxes ? 0 : 1) + P.b('CanCollide', !par || /Torso|Head/.test(n))).replace(P.b('Anchored', 0), P.b('Anchored', !par)), sub, id(n));
      // An imported character is rebuilt from small blocks welded to each body part, so it needs no upload
      (boxes?.[n] || []).forEach((b, i) => { const off = T(b.p.map(x => x * sc)), ref = `B${a.id}_${n.replace(' ', '_')}_${i}`; kids += item('Part', 'Block', base(b.s.map(x => Math.max(.05, x * sc)), world[n].clone().multiply(off), b.c, P.b('CanCollide', 0) + P.b('CanQuery', 0) + P.b('CanTouch', 0) + P.b('Massless', 1) + P.b('CastShadow', b.s[0] * b.s[1] * b.s[2] > .2)), item('Weld', 'Weld', P.cf('C0', off) + P.cf('C1', M4()) + P.ref('Part0', id(n)) + P.ref('Part1', ref)), ref); });
    }
    if (!boxes) a.gear.forEach((g, i) => { let host = g.part, y = 0; if (a.rig == 'R6') { [host, y] = Core.R6PART[host]; if (host == 'Torso') y = g.part == 'UpperTorso' ? .2 : -.8; if (host == 'Head') y = .1; } g = { ...g, size: g.size.map(x => x * sc) }; const off = T([g.pos[0], g.pos[1] + y, g.pos[2]].map(x => x * sc)).multiply(rot(g.rot)), ref = `G${a.id}_${i}`, cyl = g.shape == 'cyl', m = cyl ? off.clone().multiply(rot([0, 0, 90])) : off, size = cyl ? [g.size[1], g.size[0], g.size[2]] : g.size;
      kids += item(g.shape == 'wedge' ? 'WedgePart' : 'Part', `Gear${i + 1}`, base(size, world[host].clone().multiply(m), g.color, P.b('CanCollide', 0) + P.b('Massless', 1) + (g.shape == 'ball' && size[0] == size[1] && size[1] == size[2] ? P.t('shape', 0) : cyl ? P.t('shape', 2) : g.shape == 'wedge' ? '' : P.t('shape', 1))).replace(g.neon ? P.t('Material', 256) : '\0', P.t('Material', 288)), item('Weld', 'Weld', P.cf('C0', m) + P.cf('C1', M4()) + P.ref('Part0', id(host)) + P.ref('Part1', ref)) + (g.shape == 'ball' && !(size[0] == size[1] && size[1] == size[2]) ? item('SpecialMesh', 'Mesh', P.t('MeshType', 3)) : ''), ref); });
    kids += item('Humanoid', 'Humanoid', P.t('RigType', a.rig == 'R15' ? 1 : 0) + P.f('HipHeight', a.rig == 'R15' ? 2 * sc : 0), item('Animator', 'Animator')) + item('NumberValue', 'GroundOffset', `<double name="Value">${f(3 * sc)}</double>`) + (a.user ? item('StringValue', 'AvatarUser', P.s('Value', a.user)) : ''); if (animKids) kids += item('Model', 'AnimSaves', '', animKids);
    return item('Model', a.id, P.ref('PrimaryPart', id('HumanoidRootPart')), kids);
  }
  // Baked at 20 poses a second, so every ease survives and the Animation Editor can still edit it.
  function keyframes(c, a, name) {
    const tr = c.anim[a.id]; if (!tr || !Object.keys(tr).length) return ''; const R = Rig.table(a), end = Math.max(...Object.values(tr).map(k => k[k.length - 1][0])), times = new Set([0, Core.R3(end)]); for (let t = 0; t < end; t += 1 / 20) times.add(Core.R3(t)); Object.values(c.raw[a.id]).forEach(k => k.forEach(q => times.add(Core.R3(Math.min(end, q[0])))));
    const kf = [...times].sort((x, y) => x - y).map(t => { const L = Rig.localPose(a.rig, tr, t); const tree = n => { let m = M4(); if (L[n]) { m = M4().compose(L[n].p, L[n].q, new THREE.Vector3(1, 1, 1)); if (a.rig == 'R6' && R6ROT[R[n][4]]) { const B = rot(R6ROT[R[n][4]]); m = B.clone().invert().multiply(m).multiply(B); } } return item('Pose', n, P.cf('CFrame', m) + P.f('Weight', L[n] ? 1 : 0) + P.t('EasingStyle', 0) + P.t('EasingDirection', 0), Object.keys(R).filter(k => R[k][0] == n).map(tree).join('')); }; return item('Keyframe', 'Keyframe', P.f('Time', t), tree('HumanoidRootPart')); }).join('');
    return item('KeyframeSequence', name, P.b('Loop', 0) + P.t('Priority', 2), kf);
  }
  const safe = s => s.replace(/[^A-Za-z0-9 _-]/g, '').trim().replace(/\s+/g, '_') || 'Scene';
  const textures = tex => LUAU.Textures.replace(/(\w+) = ""/g, (m, k) => /^\d+$/.test(tex[k] || '') ? `${k} = "${tex[k]}"` : m), split = d => { const o = []; for (let i = 0; i < d.length; i += 150000) o.push(d.slice(i, i + 150000)); return o; };
  // A ModuleScript holding one compiled scene. still = keep the caster's root in place sideways (the boss server moves it)
  function sceneModule(id, sc, snd, still) {
    const c = Core.compile(sc); for (const p of c.prims) if (p.k == 'sn') { if (!p.id && /^\d+$/.test(snd[p.key] || '')) p.id = snd[p.key]; p.id ||= ''; delete p.key; } if (still && c.anim.A?.root) c.anim.A.root = c.anim.A.root.map(k => [k[0], 0, k[2], 0, k[4]]); const data = JSON.stringify({ name: c.name, dur: c.dur, actors: c.actors.map(a => ({ id: a.id, rig: a.rig, pos: a.pos, yaw: a.yaw, scale: a.scale })), anim: c.anim, camera: c.camera, prims: c.prims }), chunks = split(data), src = `-- Compiled scene "${c.name.replace(/[^\w -]/g, '')}". Edit it in Konova and export again.\nlocal parts = {}\nfor i = 1, ${chunks.length} do parts[i] = script:WaitForChild("Data" .. i).Value end\nreturn game:GetService("HttpService"):JSONDecode(table.concat(parts))\n`;
    return module(id, src, chunks.map((d, i) => item('StringValue', 'Data' + (i + 1), P.s('Value', d))).join(''));
  }
  const script = (name, src, ctx) => item('Script', name, P.src(src) + P.t('RunContext', ctx)), runtime = (tex, scenes = []) => module('Runtime', LUAU.Runtime, module('Textures', textures(tex)) + item('Folder', 'Meshes', '', Shapes.used(scenes.flatMap(s => Core.compile(s).prims)).map(n => module(n, `-- Shape data made by Konova\nreturn game:GetService("HttpService"):JSONDecode([[${JSON.stringify(Shapes.pack(n))}]])\n`)).join('')));
  // Every shape as a named mesh, for games that cannot build meshes while running. Brightness is baked in; the scene adds the colour
  function shapesGLB() {
    const bin = [], views = [], acc = [], meshes = [], nodes = []; let at = 0; const put = (a, extra, target) => { bin.push(new Uint8Array(a.buffer)); views.push({ buffer: 0, byteOffset: at, byteLength: a.byteLength, target }); at += a.byteLength; acc.push({ bufferView: views.length - 1, ...extra }); return acc.length - 1; };
    for (const n of Shapes.NAMES) { const s = Shapes.get(n), c = []; for (const h of s.h) { const k = /^(rock|slab)/.test(n) ? .5 + h * .5 : .45 + Math.min(1, h) * .55; c.push(k, k, k); } const lo = s.mid.map((m, i) => m - s.size[i] / 2), hi = s.mid.map((m, i) => m + s.size[i] / 2); nodes.push({ name: n, mesh: meshes.length }); meshes.push({ name: n, primitives: [{ material: 0, attributes: { POSITION: put(new Float32Array(s.v), { componentType: 5126, count: s.h.length, type: 'VEC3', min: lo, max: hi }, 34962), COLOR_0: put(new Float32Array(c), { componentType: 5126, count: s.h.length, type: 'VEC3' }, 34962), TEXCOORD_0: put(new Float32Array(s.u.map((x, i) => i % 2 ? x : x / 3)), { componentType: 5126, count: s.h.length, type: 'VEC2' }, 34962) }, indices: put(new Uint32Array(s.t), { componentType: 5125, count: s.t.length, type: 'SCALAR' }, 34963) }] }); }
    let j = JSON.stringify({ asset: { version: '2.0', generator: 'Konova' }, scene: 0, scenes: [{ name: 'Shapes', nodes: nodes.map((_, i) => i) }], nodes, meshes, materials: [{ name: 'Shape', doubleSided: true, pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: .8 } }], accessors: acc, bufferViews: views, buffers: [{ byteLength: at }] }); while (j.length % 4) j += ' ';
    const out = new Uint8Array(28 + j.length + at), d = new DataView(out.buffer); [0x46546C67, 2, out.length, j.length, 0x4E4F534A].forEach((v, i) => d.setUint32(i * 4, v, true)); out.set(new TextEncoder().encode(j), 20); let p = 20 + j.length; d.setUint32(p, at, true); d.setUint32(p + 4, 0x4E4942, true); p += 8; for (const b of bin) { out.set(b, p); p += b.length; } return out;
  }
  function scene(sc, tex = {}, snd = {}) {
    refs = 0; const c = Core.compile(sc);
    return file(item('Folder', 'Konova_' + safe(sc.name), '', runtime(tex, [sc]) + sceneModule('Scene', sc, snd) + script('Client', LUAU.Client, 2) + script('Server', LUAU.Server, 1) + item('Folder', 'Rigs', '', c.actors.map(a => rigModel(a)).join('')) + item('Folder', 'Animations', '', c.actors.map(a => keyframes(c, a, `${safe(sc.name)}_${a.id}_${a.rig}`)).join(''))));
  }
  // A whole playable boss: brain, attacks, entrance, defeat and body in one folder
  function boss(b, tex = {}, snd = {}) {
    refs = 0; const body = { ...b.body, id: 'Boss', pos: [0, 0, 0], yaw: 0 }, loop = Boss.LOOP(Boss.bodyType(b)), loops = {}; for (const k in loop) { const c = Core.compile(Core.clean({ actors: [{ ...b.body, id: 'A' }], anim: { A: loop[k] } }), { loop: true, kind: k }), dur = loop[k][loop[k].length - 1].t; loops[k] = { anim: c.anim.A, dur, pace: k == 'walk' && typeof Motion != 'undefined' ? Motion.pace({ ...b.body, id: 'A' }, c.anim.A, dur) : 0 }; }
    const data = JSON.stringify({ attacks: b.attacks.map(Boss.facts), introTime: b.intro.dur, deathTime: b.death.dur + 1, loops }), q = s => JSON.stringify(String(s).replace(/[^\x20-\x7e]/g, ''));
    const config = `-- Everything you may want to change about this boss.\nreturn {\n\tName = ${q(b.name)},\n\tHealth = ${b.health},\n\tDamage = ${b.damage}, -- of a normal hit; some zones multiply it\n\tWalkSpeed = ${b.speed},\n\tCooldown = 1.2, -- seconds between attacks\n\tSightRange = 140, -- studs at which it notices players\n\tEnrageAt = 0.5, -- part of its health at which it gets faster and stronger\n\tRespawnTime = 20, -- 0 = never comes back\n\tCutscenes = true, -- entrance and defeat take the camera of players nearby\n\tTestPunch = true, -- clicking near the boss hurts it; turn off once you have weapons\n\tBarColor = "${Boss.pal(b)[0]}",\n\tAvatarUser = ${q(b.body.user || '')}, -- a Roblox username: the boss wears that avatar\n}\n`;
    return file(item('Folder', 'KonovaBoss_' + safe(b.name), '', runtime(tex, Boss.all(b).map(a => a.scene)) + module('Config', config) + item('StringValue', 'Data', P.s('Value', data)) + item('Folder', 'Attacks', '', Boss.all(b).map(a => sceneModule(a.id, a.scene, snd, true)).join('')) + item('Folder', 'Rigs', '', rigModel(body)) + script('BossClient', LUAU.BossClient, 2) + script('BossServer', LUAU.BossServer, 1)));
  }
  const rigs = sc => { refs = 0; const c = Core.compile(sc); return file(c.actors.map(a => rigModel(a, keyframes(c, a, safe(sc.name)))).join('')); };
  const plugin = () => { refs = 0; return file(item('Script', 'KonovaPlugin', P.src(LUAU.Plugin))); };

  // Minimal store-only zip
  const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ n >>> 1 : n >>> 1; return n >>> 0; }), crc = b => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ c >>> 8; return ~c >>> 0; };
  function zip(files) {
    const out = [], dir = []; let at = 0, size = 0; const enc = new TextEncoder(); for (const [name, data] of files) { const n = enc.encode(name), d = typeof data == 'string' ? enc.encode(data) : data, h = (sig, extra) => { const b = new DataView(new ArrayBuffer(sig == 0x04034b50 ? 30 : 46)); let o = 0; const w2 = v => { b.setUint16(o, v, true); o += 2; }, w4 = v => { b.setUint32(o, v, true); o += 4; }; w4(sig); if (extra) w2(20); w2(20); w2(0x800); w2(0); w2(0); w2(0x21); w4(crc(d)); w4(d.length); w4(d.length); w2(n.length); w2(0); if (extra) { w2(0); w2(0); w2(0); w4(0); w4(at); } return new Uint8Array(b.buffer); }; const c = h(0x02014b50, 1), l = h(0x04034b50); dir.push(c, n); size += c.length + n.length; out.push(l, n, d); at += l.length + n.length + d.length; }
    const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, at, true); return new Blob([...out, ...dir, new Uint8Array(e.buffer)], { type: 'application/zip' });
  }
  return { shapesGLB, scene, boss, rigs, plugin, zip, safe };
})();
if (typeof module !== 'undefined') module.exports = Export;
