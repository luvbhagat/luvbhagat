// Mesh splitter: cuts one character mesh into R15 or R6 parts and finds the joints.
// The .glb it writes goes through Studio's 3D Importer; the plugin then adds the Motor6Ds.
'use strict';
const MeshRig = (() => {
  const V = (x, y, z) => new THREE.Vector3(x, y, z), H = 5.2, MAX = 120000;
  // Any object tree -> flat triangle list, 5.2 studs tall, feet on y=0, centred
  function flatten(root) {
    root.updateMatrixWorld(true); const pos = [], uv = [], col = [], mats = new Set(); let map = null, bad = false;
    root.traverse(m => { if (!m.isMesh || !m.geometry?.attributes.position) return; const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry, p = g.attributes.position, u = g.attributes.uv, c = g.attributes.color, list = Array.isArray(m.material) ? m.material : [m.material], t = V(0, 0, 0); list.forEach(q => mats.add(q));
      const matOf = i => { if (list.length == 1) return list[0]; const G = g.groups.find(q => i >= q.start && i < q.start + q.count); return list[G?.materialIndex || 0]; };
      for (let i = 0; i < p.count; i++) { if (m.isSkinnedMesh) { t.fromBufferAttribute(p, i); m.boneTransform(i, t); } else t.fromBufferAttribute(p, i); t.applyMatrix4(m.matrixWorld); if (!isFinite(t.x + t.y + t.z)) bad = true; pos.push(t.x, t.y, t.z); uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0); const k = matOf(i)?.color || { r: 1, g: 1, b: 1 }; col.push(k.r * (c ? c.getX(i) : 1), k.g * (c ? c.getY(i) : 1), k.b * (c ? c.getZ(i) : 1)); } });
    if (!pos.length || bad) throw Error('No usable mesh in that file.'); if (pos.length / 9 > MAX) throw Error(`That mesh has ${Math.round(pos.length / 9000)}k triangles. Reduce it below ${MAX / 1000}k first.`);
    if (mats.size == 1) map = [...mats][0].map || null; const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < pos.length; i++) { const a = i % 3; lo[a] = Math.min(lo[a], pos[i]); hi[a] = Math.max(hi[a], pos[i]); }
    const s = H / Math.max(1e-6, hi[1] - lo[1]), cx = (lo[0] + hi[0]) / 2, cz = (lo[2] + hi[2]) / 2; for (let i = 0; i < pos.length; i += 3) { pos[i] = (pos[i] - cx) * s; pos[i + 1] = (pos[i + 1] - lo[1]) * s; pos[i + 2] = (pos[i + 2] - cz) * s; } return { pos, uv, col, map, tris: pos.length / 9, textured: !!map, manyMaterials: mats.size > 1 };
  }
  function turn(m) { for (let i = 0; i < m.pos.length; i += 3) { m.pos[i] *= -1; m.pos[i + 2] *= -1; } }
  // First guess at the joints from the silhouette
  function guess(m) {
    const p = m.pos; let tip = 0, tipY = 3; for (let i = 0; i < p.length; i += 3) if (p[i + 1] > H * .3 && p[i + 1] < H * .9 && p[i] > tip) { tip = p[i]; tipY = p[i + 1]; }
    const T = tip > H * .3, near = []; for (let i = 0; i < p.length; i += 3) if (Math.abs(p[i + 1] - H * .56) < H * .03) near.push(Math.abs(p[i])); near.sort((a, b) => a - b); const half = near.length ? Math.min(near[Math.floor(near.length * .9)], T ? 1.2 : tip * .68) : .8;
    return { neck: 4.25, waist: 2.95, hip: 2.55, knee: 1.4, ankle: .35, legX: half * .5, shoulderX: Math.max(.35, half), shoulderY: 3.95, handX: T ? tip : tip * .92, handY: T ? tipY : 2.2 };
  }
  const SPEC = { neck: ['Neck height', 3, 5], shoulderY: ['Shoulder height', 2.5, 4.8], shoulderX: ['Shoulder width', .2, 2.5], handX: ['Hand reach', .3, 4], handY: ['Hand height', .5, 5], waist: ['Waist height', 1.8, 4], hip: ['Hip height', 1, 3.6], legX: ['Leg spacing', .1, 1.6], knee: ['Knee height', .5, 2.6], ankle: ['Ankle height', .08, 1.2] };
  function split(m, k, kind) {
    const S = V(k.shoulderX, k.shoulderY, 0), T = V(k.handX, k.handY, 0), arm = T.clone().sub(S), AL = Math.max(.3, arm.length()), ad = arm.clone().normalize(), p = m.pos, bins = {}, c = V(0, 0, 0), t = V(0, 0, 0);
    const distSeg = (P, A, B) => { const ab = t.copy(B).sub(A), q = Math.min(1, Math.max(0, (P.x - A.x) * ab.x + (P.y - A.y) * ab.y) / Math.max(1e-6, ab.x ** 2 + ab.y ** 2)); return Math.hypot(P.x - A.x - ab.x * q, P.y - A.y - ab.y * q); }, hipP = V(k.legX, k.hip, 0), foot = V(k.legX, 0, 0);
    for (let i = 0; i < p.length; i += 9) {
      c.set((p[i] + p[i + 3] + p[i + 6]) / 3, (p[i + 1] + p[i + 4] + p[i + 7]) / 3, 0); const side = c.x >= 0 ? 'Right' : 'Left'; c.x = Math.abs(c.x); let n; const a = ((c.x - S.x) * ad.x + (c.y - S.y) * ad.y) / AL;
      if (c.y > k.neck && c.x < Math.max(1, k.shoulderX * 1.4) && !(c.x > k.shoulderX && distSeg(c, S, T) < .35)) n = 'Head';
      else if (c.x > k.shoulderX * .98 && a > -.25 && distSeg(c, S, T) < distSeg(c, hipP, foot)) n = side + (a > .87 ? 'Hand' : a > .46 ? 'LowerArm' : 'UpperArm');
      else if (c.y < k.hip) n = side + (c.y < k.ankle ? 'Foot' : c.y < k.knee ? 'LowerLeg' : 'UpperLeg'); else n = c.y < k.waist ? 'LowerTorso' : 'UpperTorso';
      if (kind == 'R6') n = Core.R6PART[n][0]; (bins[n] ||= []).push(i);
    }
    // Swing each arm so it hangs straight down, the rest pose every Roblox animation expects
    const swing = {}; for (const [g, s] of [[1, 'Right'], [-1, 'Left']]) swing[s] = { q: new THREE.Quaternion().setFromUnitVectors(V(ad.x * g, ad.y, 0), V(0, -1, 0)), o: V(S.x * g, S.y, 0) };
    const parts = {}, center = {}, table = { HumanoidRootPart: [null, [2, 2, 1]] }, names = Object.keys(Core.RIGS[kind]).filter(n => n != 'HumanoidRootPart'), missing = names.filter(n => !bins[n]), mat = new THREE.MeshLambertMaterial(m.map ? { map: m.map, side: THREE.DoubleSide } : { vertexColors: true, side: THREE.DoubleSide });
    for (const n of names) { const b = bins[n] || [], P = new Float32Array(b.length * 9), U = new Float32Array(b.length * 6), C = new Float32Array(b.length * 9), sw = /Arm|Hand/.test(n) && swing[n.startsWith('Right') ? 'Right' : 'Left']; b.forEach((i, j) => { for (let v = 0; v < 3; v++) { t.set(p[i + v * 3], p[i + v * 3 + 1], p[i + v * 3 + 2]); if (sw) t.sub(sw.o).applyQuaternion(sw.q).add(sw.o); P.set([t.x, t.y, t.z], j * 9 + v * 3); U.set([m.uv[(i / 3 + v) * 2], m.uv[(i / 3 + v) * 2 + 1]], j * 6 + v * 2); C.set([m.col[i + v * 3], m.col[i + v * 3 + 1], m.col[i + v * 3 + 2]], j * 9 + v * 3); } });
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); if (m.map) g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); else g.setAttribute('color', new THREE.BufferAttribute(C, 3)); let o = V(0, 3, 0), size = [.5, .5, .5]; if (b.length) { g.computeBoundingBox(); o = g.boundingBox.getCenter(V(0, 0, 0)); size = g.boundingBox.getSize(V(0, 0, 0)).toArray(); g.translate(-o.x, -o.y, -o.z); g.computeVertexNormals(); } center[n] = o; const mesh = new THREE.Mesh(g, mat); mesh.name = n; mesh.userData.size = size; parts[n] = mesh; }
    center.HumanoidRootPart = V(0, 3, 0); const joint = n => { const g = n.startsWith('Right') ? 1 : -1; if (/UpperArm| Arm/.test(n)) return V(S.x * g, S.y, 0); if (/LowerArm/.test(n)) return V(S.x * g, S.y - AL * .46, 0); if (/Hand/.test(n)) return V(S.x * g, S.y - AL * .87, 0); if (/UpperLeg| Leg/.test(n)) return V(k.legX * g, k.hip, 0); if (/LowerLeg/.test(n)) return V(k.legX * g, k.knee, 0); if (/Foot/.test(n)) return V(k.legX * g, k.ankle, 0); if (n == 'Head') return V(0, k.neck, 0); if (n == 'UpperTorso') return V(0, k.waist, 0); return center[n].clone(); };
    for (const n of names) { const [par, , , , jn, slot] = Core.RIGS[kind][n], J = joint(n); table[n] = [par, parts[n].userData.size, J.clone().sub(center[par]).toArray(), J.clone().sub(center[n]).toArray(), jn, slot]; }
    return { parts, table, center, missing, big: names.filter(n => (bins[n]?.length || 0) > 20000) };
  }
  const load = file => new Promise((ok, no) => { const r = new FileReader(); r.onerror = () => no(Error('Could not read that file.')); r.onload = () => { try { if (/\.obj$/i.test(file.name)) ok(flatten(new THREE.OBJLoader().parse(new TextDecoder().decode(r.result)))); else new THREE.GLTFLoader().parse(r.result, '', g => { try { ok(flatten(g.scene)); } catch (e) { no(e); } }, () => no(Error('That file is not a readable .glb.'))); } catch (e) { no(Error(e.message || 'Could not read that file.')); } }; r.readAsArrayBuffer(file); });
  const toGLB = res => new Promise((ok, no) => { const g = new THREE.Group(); g.name = 'Character'; for (const n in res.parts) { if (!res.parts[n].geometry.attributes.position.count) continue; const s = res.parts[n], m = new THREE.Mesh(s.geometry, new THREE.MeshStandardMaterial({ map: s.material.map, vertexColors: !s.material.map, roughness: .9, metalness: 0 })); m.name = n; m.position.copy(res.center[n]); g.add(m); } new THREE.GLTFExporter().parse(g, b => ok(new Uint8Array(b)), no, { binary: true }); });
  return { flatten, load, guess, split, turn, toGLB, SPEC };
})();
