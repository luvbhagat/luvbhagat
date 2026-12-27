// node test/ui2.js <outdir>  Pose rings on both rigs (does the limb go where it is dragged?), and mesh rigging of arms-down and GLB input.
const { chromium } = require('playwright'), path = require('path'), assert = require('assert');
(async () => {
  const out = process.argv[2], b = await chromium.launch({ args: ['--use-gl=swiftshader'] }), errs = [], c = await b.newContext({ viewport: { width: 1440, height: 860 } }); await c.route(/^https?:/, r => r.abort()); const p = await c.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto('file://' + path.resolve(__dirname, '../index.html')); await p.waitForTimeout(400);
  const scene = () => p.evaluate(() => new Promise(r => setTimeout(() => r(JSON.parse(localStorage['ultcraft.scene'])), 500)));
  await p.click('#docktabs [data-t=scenes]'); await p.click('text=New project'); await p.click('[data-c=free]');
  for (const rig of ['R15', 'R6']) {
    await p.click('[data-t=cast]'); await p.click(`text=${rig} (`); await p.click('[data-t=make]'); await p.click('[data-c=free]'); await p.waitForTimeout(200);
    // click the right arm where it is on screen
    const spot = part => p.evaluate(part => { const m = View.fk().A[part], v = new THREE.Vector3().setFromMatrixPosition(m), q = View.camPose(), cam = new THREE.PerspectiveCamera(60, View.canvas.clientWidth / View.canvas.clientHeight, .1, 999); cam.position.set(...q.pos); cam.lookAt(...q.look); cam.updateMatrixWorld(); v.project(cam); const r = View.canvas.getBoundingClientRect(); return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height]; }, part);
    const part = rig == 'R6' ? 'Right Arm' : 'RightUpperArm', [x, y] = await spot(part); await p.mouse.click(x, y); assert((await p.locator('#edit h2').innerText()).startsWith('A'), 'arm picked'); await p.waitForTimeout(200);
    const before = JSON.stringify((await scene()).anim.A), rot = () => p.evaluate(n => { const q = new THREE.Quaternion().setFromRotationMatrix(View.fk().A[n]); return q.toArray(); }, part), q0 = await rot();
    // drag on a ring: try points around the joint until one grabs
    let ok = false; for (let r = 30; r < 90 && !ok; r += 6) for (let a = 0; a < 6.28 && !ok; a += .5) { const X = x + Math.cos(a) * r, Y = y - 25 + Math.sin(a) * r; await p.mouse.move(X, Y); await p.mouse.down(); if (await p.evaluate(() => View.gizBusy)) { await p.mouse.move(X + 14, Y + 10, { steps: 4 }); ok = true; } await p.mouse.up(); } assert(ok, 'ring grabbed'); await p.waitForTimeout(200);
    const q1 = await rot(), after = JSON.stringify((await scene()).anim.A), ang = 2 * Math.acos(Math.min(1, Math.abs(q0.reduce((s, v, i) => s + v * q1[i], 0)))) * 57.3; assert(before != after, 'pose changed'); assert(ang > .5 && ang < 120, rig + ' limb turned ' + ang); console.log(rig, 'ring drag turned the arm', ang.toFixed(1), 'deg'); await p.screenshot({ path: `${out}/ring_${rig}.png` });
  }
  // R6 gizmo inverse: writing the world rotation back must reproduce it
  const res = await p.evaluate(async () => {
    const box = (x, y, z, w, h, d) => { const g = new THREE.BoxGeometry(w, h, d, 6, 14, 6); g.translate(x, y, z); return g; }, G = new THREE.Group(), M = new THREE.MeshStandardMaterial({ color: '#b07050' }), add = g => G.add(new THREE.Mesh(g, M));
    add(box(0, 12.5, 0, 5, 7, 3)); add(box(0, 17.8, 0, 3.4, 3.4, 3.4)); for (const s of [1, -1]) { add(box(s * 3.6, 11.5, 0, 1.6, 8.5, 1.8)); add(box(s * 1.4, 4.5, 0, 2, 9, 2)); }
    const glb = await new Promise(ok => new THREE.GLTFExporter().parse(G, ok, ok, { binary: true })), out = {}; for (const rig of ['R15', 'R6']) { const m = await MeshRig.load([{ name: 'x.glb', bytes: glb }]), r = MeshRig.split(m, { type: 'human' }, rig), again = await MeshRig.load([{ name: 'y.glb', bytes: (b => b.buffer || b)(await MeshRig.toGLB(r)) }]); out[rig] = { parts: Object.keys(r.parts).length, missing: r.missing, tris: m.tris, back: again.tris }; } return out;
  }); console.log(JSON.stringify(res)); for (const k in res) { assert.equal(res[k].missing.length, 0, k + ' parts missing'); assert(res[k].back >= res[k].tris, 'triangles kept'); }
  await b.close(); assert(!errs.length, errs.join()); console.log('UI2 PASS');
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
