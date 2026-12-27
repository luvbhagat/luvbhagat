// Library of imported characters. Files and rig settings stay in this browser (IndexedDB); scenes refer to them by key.
'use strict';
const Models = (() => {
  const all = {}, cache = {}; let open; const DETAIL = { low: 150, mid: 400, high: 900 };
  const db = () => open ||= new Promise((ok, no) => { const r = indexedDB.open('konova-models', 1); r.onupgradeneeded = () => r.result.createObjectStore('m'); r.onsuccess = () => ok(r.result); r.onerror = no; });
  const put = async (k, v) => { try { const s = (await db()).transaction('m', 'readwrite').objectStore('m'); v ? s.put(v, k) : s.delete(k); return true; } catch { return false; } };
  const save = k => put(k, { name: all[k].name, files: all[k].files, opt: all[k].opt });
  async function build(k, rec) { const m = await MeshRig.load(rec.files), type = rec.opt?.type || MeshRig.kindOf(m), opt = { type, look: 'mesh', detail: 'mid', turn: 0, ...rec.opt }; opt.pts = Skin.cleanPts(opt.pts); if (opt.hand && !opt.pts) opt.own = false; delete opt.k; delete opt.hand; try { opt.tips = AI.cleanPowers(opt.tips); } catch { delete opt.tips; } opt.turn = opt.turn === true ? 2 : opt.turn | 0; MeshRig.turn(m, opt.turn); all[k] = { key: k, name: rec.name, files: rec.files, opt, m }; for (const rig of ['R15', 'R6']) refresh(k, rig); return all[k]; }
  // Cut it again after a setting changed. Beasts and one-piece bodies need the joints only R15 has.
  function refresh(k, rig) { const M = all[k], key = k + '|' + rig, res = MeshRig.split(M.m, M.opt, rig); cache[key] = { res }; View.setCustom(key, M.opt.look == 'blocks' ? MeshRig.blockMeshes(blocksOf(key)) : res.parts, res.table, M.opt.look == 'mesh' ? res.skin : null); return res; }
  const blocksOf = key => cache[key].blocks ||= MeshRig.blocks(cache[key].res, DETAIL[all[key.split('|')[0]].opt.detail]);
  function set(k, opt) { const M = all[k]; Object.assign(M.opt, opt); for (const rig of ['R15', 'R6']) refresh(k, rig); clearTimeout(M.timer); M.timer = setTimeout(() => save(k), 500); }
  const tips = (k, l) => { if (!all[k]) return; all[k].opt.tips = l; save(k); }; // power ideas from the AI
  async function add(files) { const rec = { name: files.find(f => /\.(glb|vrm|fbx|obj)$/i.test(f.name))?.name.replace(/\.\w+$/, '').replace(/[_-]+/g, ' ').slice(0, 30) || 'Character', files }, k = 'm' + Date.now().toString(36); await build(k, rec); return { key: k, kept: await save(k) }; }
  const ready = (async () => { try { const s = (await db()).transaction('m').objectStore('m'), get = f => new Promise((ok, no) => { f.onsuccess = () => ok(f.result); f.onerror = no; }), [k, v] = await Promise.all([get(s.getAllKeys()), get(s.getAll())]); for (let i = 0; i < k.length; i++) await build(k[i], v[i]).catch(() => { }); } catch { } return Object.keys(all).length; })();
  const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
  // Imported characters travel inside project files
  const pack = keys => Object.fromEntries([...new Set(keys)].filter(k => all[k]).map(k => [k, { name: all[k].name, opt: all[k].opt, files: all[k].files.map(f => ({ name: f.name, b64: b64(new Uint8Array(f.bytes)) })) }]));
  async function unpack(o) { for (const k in o || {}) if (/^[a-z0-9]{1,24}$/.test(k) && !all[k] && Array.isArray(o[k].files)) { const files = o[k].files.map(f => ({ name: String(f.name), bytes: Uint8Array.from(atob(f.b64), c => c.charCodeAt(0)).buffer })), t = o[k].opt?.type; await build(k, { name: String(o[k].name).slice(0, 30), files, opt: { ...o[k].opt, type: ['human', 'beast', 'single'].includes(t) ? t : 'human' } }); await save(k); } }
  return { all, add, set, tips, ready, pack, unpack, refresh, boxes: a => cache[Rig.key(a)] ? blocksOf(Rig.key(a)).parts : null, info: a => { const key = Rig.key(a); return cache[key] && { res: cache[key].res, get blocks() { return blocksOf(key); } }; }, remove(k) { delete all[k]; put(k); for (const r of ['R15', 'R6']) { delete cache[k + '|' + r]; View.setCustom(k + '|' + r); } }, beast: a => all[a.model]?.opt.type == 'beast' };
})();
