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
    const R = RIGS[a.rig], id = n => `P${a.id}_${n.replace(' ', '_')}`; let kids = ''; const world = Rig.fk({ ...a, pos: [0, 0, 0], yaw: 0 }, {}, 0), base = (sz, m, h, x = '') => P.v3('size', sz) + P.cf('CFrame', m) + P.col('Color3uint8', h) + P.b('Anchored', 0) + P.t('TopSurface', 0) + P.t('BottomSurface', 0) + P.t('Material', 256) + x;
    for (const n in R) {
      const [par, size, c0, c1, joint, slot] = R[n]; let sub = '';
      if (par) { const tw = a.rig == 'R6' ? rot(R6ROT[joint]) : M4(); const props = P.cf('C0', T(c0).multiply(tw)) + P.cf('C1', T(c1).multiply(tw)) + P.ref('Part0', id(par)) + P.ref('Part1', id(n)); sub += item('Motor6D', joint, props); }
      if (n == 'Head') sub += item('SpecialMesh', 'Mesh', P.t('MeshType', 0) + P.v3('Scale', [1.25, 1.25, 1.25])) + item('Decal', 'face', P.t('Face', 5) + '<Content name="Texture"><url>rbxasset://textures/face.png</url></Content>');
      const headSize = n == 'Head' ? (a.rig == 'R6' ? size : [1.2, 1.2, 1.2]) : size;
      kids += item('Part', n, base(headSize, world[n], par ? a.colors[slot] : '#888888', P.f('Transparency', par ? 0 : 1) + P.b('CanCollide', !par || /Torso|Head/.test(n))).replace(P.b('Anchored', 0), P.b('Anchored', !par)), sub, id(n));
    }
    a.gear.forEach((g, i) => { let host = g.part, y = 0; if (a.rig == 'R6') { [host, y] = Core.R6PART[host]; if (host == 'Torso') y = g.part == 'UpperTorso' ? .2 : -.8; if (host == 'Head') y = .1; } const off = T([g.pos[0], g.pos[1] + y, g.pos[2]]).multiply(rot(g.rot)), ref = `G${a.id}_${i}`, cyl = g.shape == 'cyl', m = cyl ? off.clone().multiply(rot([0, 0, 90])) : off, size = cyl ? [g.size[1], g.size[0], g.size[2]] : g.size;
      kids += item(g.shape == 'wedge' ? 'WedgePart' : 'Part', `Gear${i + 1}`, base(size, world[host].clone().multiply(m), g.color, P.b('CanCollide', 0) + P.b('Massless', 1) + (g.shape == 'ball' && size[0] == size[1] && size[1] == size[2] ? P.t('shape', 0) : cyl ? P.t('shape', 2) : g.shape == 'wedge' ? '' : P.t('shape', 1))).replace(g.neon ? P.t('Material', 256) : '\0', P.t('Material', 288)), item('Weld', 'Weld', P.cf('C0', m) + P.cf('C1', M4()) + P.ref('Part0', id(host)) + P.ref('Part1', ref)) + (g.shape == 'ball' && !(size[0] == size[1] && size[1] == size[2]) ? item('SpecialMesh', 'Mesh', P.t('MeshType', 3)) : ''), ref); });
    kids += item('Humanoid', 'Humanoid', P.t('RigType', a.rig == 'R15' ? 1 : 0) + P.f('HipHeight', a.rig == 'R15' ? 2 : 0), item('Animator', 'Animator')); if (animKids) kids += item('Model', 'AnimSaves', '', animKids);
    return item('Model', a.id, P.ref('PrimaryPart', id('HumanoidRootPart')), kids);
  }
  // Baked at 12 poses a second, so every ease survives and the Animation Editor can still edit it.
  function keyframes(c, a, name) {
    const tr = c.anim[a.id]; if (!tr || !Object.keys(tr).length) return ''; const R = RIGS[a.rig], end = Math.max(...Object.values(tr).map(k => k[k.length - 1][0])), times = new Set([0, Core.R3(end)]); for (let t = 0; t < end; t += 1 / 12) times.add(Core.R3(t)); Object.values(tr).forEach(k => k.forEach(q => times.add(Core.R3(q[0]))));
    const kf = [...times].sort((x, y) => x - y).map(t => { const L = Rig.localPose(a.rig, tr, t); const tree = n => { let m = M4(); if (L[n]) { m = M4().compose(L[n].p, L[n].q, new THREE.Vector3(1, 1, 1)); if (a.rig == 'R6') { const B = rot(R6ROT[R[n][4]]); m = B.clone().invert().multiply(m).multiply(B); } } return item('Pose', n, P.cf('CFrame', m) + P.f('Weight', L[n] ? 1 : 0) + P.t('EasingStyle', 0) + P.t('EasingDirection', 0), Object.keys(R).filter(k => R[k][0] == n).map(tree).join('')); }; return item('Keyframe', 'Keyframe', P.f('Time', t), tree('HumanoidRootPart')); }).join('');
    return item('KeyframeSequence', name, P.b('Loop', 0) + P.t('Priority', 2), kf);
  }
  const safe = s => s.replace(/[^A-Za-z0-9 _-]/g, '').trim().replace(/\s+/g, '_') || 'Scene';
  function scene(sc, tex = {}, snd = {}) {
    refs = 0; const c = Core.compile(sc); for (const p of c.prims) if (p.k == 'sn') { if (!p.id && /^\d+$/.test(snd[p.key] || '')) p.id = snd[p.key]; p.id ||= ''; delete p.key; } const data = JSON.stringify({ name: c.name, dur: c.dur, actors: c.actors.map(a => ({ id: a.id, rig: a.rig, pos: a.pos, yaw: a.yaw })), anim: c.anim, camera: c.camera, prims: c.prims }), chunks = []; for (let i = 0; i < data.length; i += 150000) chunks.push(data.slice(i, i + 150000));
    const textures = LUAU.Textures.replace(/(\w+) = ""/g, (m, k) => /^\d+$/.test(tex[k] || '') ? `${k} = "${tex[k]}"` : m), sceneSrc = `-- Compiled scene "${c.name.replace(/[^\w -]/g, '')}". Edit it in Konova and export again.\nlocal parts = {}\nfor i = 1, ${chunks.length} do parts[i] = script:WaitForChild("Data" .. i).Value end\nreturn game:GetService("HttpService"):JSONDecode(table.concat(parts))\n`;
    return file(item('Folder', 'Konova_' + safe(sc.name), '', module('Runtime', LUAU.Runtime, module('Textures', textures)) + module('Scene', sceneSrc, chunks.map((d, i) => item('StringValue', 'Data' + (i + 1), P.s('Value', d))).join('')) + item('Script', 'Client', P.src(LUAU.Client) + P.t('RunContext', 2)) + item('Script', 'Server', P.src(LUAU.Server) + P.t('RunContext', 1)) + item('Folder', 'Rigs', '', c.actors.map(a => rigModel(a)).join('')) + item('Folder', 'Animations', '', c.actors.map(a => keyframes(c, a, `${safe(sc.name)}_${a.id}_${a.rig}`)).join(''))));
  }
  const rigs = sc => { refs = 0; const c = Core.compile(sc); return file(c.actors.map(a => rigModel(a, keyframes(c, a, safe(sc.name)))).join('')); };
  const plugin = () => { refs = 0; return file(item('Script', 'KonovaPlugin', P.src(LUAU.Plugin))); };

  // Minimal store-only zip
  const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ n >>> 1 : n >>> 1; return n >>> 0; }), crc = b => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ c >>> 8; return ~c >>> 0; };
  function zip(files) {
    const out = [], dir = []; let at = 0, size = 0; const enc = new TextEncoder(); for (const [name, data] of files) { const n = enc.encode(name), d = typeof data == 'string' ? enc.encode(data) : data, h = (sig, extra) => { const b = new DataView(new ArrayBuffer(sig == 0x04034b50 ? 30 : 46)); let o = 0; const w2 = v => { b.setUint16(o, v, true); o += 2; }, w4 = v => { b.setUint32(o, v, true); o += 4; }; w4(sig); if (extra) w2(20); w2(20); w2(0x800); w2(0); w2(0); w2(0x21); w4(crc(d)); w4(d.length); w4(d.length); w2(n.length); w2(0); if (extra) { w2(0); w2(0); w2(0); w4(0); w4(at); } return new Uint8Array(b.buffer); }; const c = h(0x02014b50, 1), l = h(0x04034b50); dir.push(c, n); size += c.length + n.length; out.push(l, n, d); at += l.length + n.length + d.length; }
    const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, at, true); return new Blob([...out, ...dir, new Uint8Array(e.buffer)], { type: 'application/zip' });
  }
  return { scene, rigs, plugin, zip, safe };
})();
if (typeof module !== 'undefined') module.exports = Export;
