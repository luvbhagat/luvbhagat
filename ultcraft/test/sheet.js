// node test/sheet.js <outdir> [presetIndex...]  Contact sheets of every preset, for eyeballing.
const { chromium } = require('playwright'), path = require('path');
(async () => {
  const out = process.argv[2], b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] }), p = await b.newPage({ viewport: { width: 640, height: 360 } }); p.on('pageerror', e => console.log('ERR', e.message)); p.on('console', m => m.type() == 'error' && console.log('CON', m.text()));
  await p.goto('file://' + path.resolve(__dirname, 'shot.html')); const all = await p.evaluate(() => Presets.map(q => [q.name, q.dur, q.camera.length]));
  const want = process.argv.slice(3).map(Number); for (const i of want.length ? want : all.keys()) { const fr = []; for (let n = 0; n < 12; n++) { const t = all[i][1] * (n + .6) / 12.4; const q = await p.evaluate(([i, t, f]) => go(i, t, f), [i, t, all[i][2] ? 0 : [[22, 11, 6], [0, 5, -13]]]); fr.push((await p.screenshot()).toString('base64')); if (n == 7) console.log(all[i][0], 'quads', q); }
    const c = await b.newPage({ viewport: { width: 1284, height: 966 } }); await c.setContent('<body style="margin:0;background:#333;display:grid;grid-template-columns:repeat(3,1fr);gap:2px">' + fr.map(f => `<img style="width:100%" src="data:image/png;base64,${f}">`).join('')); await c.screenshot({ path: `${out}/p${i}.png` }); await c.close(); }
  await b.close();
})();
