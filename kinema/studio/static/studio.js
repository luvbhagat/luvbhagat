{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let P = null, E = [], cur = null, viewing = null, poll = null, saving = Promise.resolve();
const eng = id => E.find(e => e.id === id);
const shot = () => P?.shots.find(s => s.id === cur);

function say(text, keep) {
  $('msg').textContent = text; $('msg').hidden = !text;
  clearTimeout(say.t); if (text && !keep) say.t = setTimeout(() => $('msg').hidden = true, 9000);
}
async function api(path, method = 'GET', body) {
  const o = {method};
  if (body instanceof FormData) o.body = body;
  else if (body) { o.body = JSON.stringify(body); o.headers = {'content-type': 'application/json'}; }
  let r;
  try { r = await fetch('/api/' + path, o); } catch { throw Error('The studio server is not responding.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(Error(typeof j.detail === 'string' ? j.detail : 'That value is not allowed.'), {status: r.status});
  return j;
}
const guard = f => async (...a) => { try { say(''); await f(...a); } catch (e) { say(e.message, true); } };

function ask(title, text, yes) {
  $('asktitle').textContent = title; $('asktext').textContent = text; $('askyes').textContent = yes;
  $('ask').returnValue = ''; $('ask').showModal();
  return new Promise(r => $('ask').addEventListener('close', () => r($('ask').returnValue === 'yes'), {once: true}));
}

function set(p) {                      // server state is the only state
  P = p;
  if (!shot()) { cur = P.shots[0]?.id ?? null; viewing = null; }
  try { localStorage.kinema = P.id; } catch {}
  draw();
  clearTimeout(poll);
  if (P.shots.some(s => s.takes.some(t => /queued|running/.test(t.status))) || P.exports.some(x => x.status === 'running'))
    poll = setTimeout(async () => { try { await saving; set(await api('projects/' + P.id)); } catch (e) { say(e.message, true); } }, 1200);
}
const options = (list, v) => list.map(([k, t]) => `<option value="${esc(k)}" ${k === v ? 'selected' : ''}>${esc(t)}</option>`).join('');
const put = (el, v) => { if (document.activeElement !== el) el.value = v ?? ''; };

function draw() {
  const e = eng(P.engine);
  put($('name'), P.name); put($('style'), P.style); if (P.brief && !$('idea').value) $('idea').value = P.brief;
  $('engine').innerHTML = options(E.map(x => [x.id, x.label + (x.missing ? ' (not set up)' : '')]), P.engine);
  $('enginenote').textContent = e.missing ? e.missing : e.note;
  $('aspect').innerHTML = options(e.aspects.map(a => [a, a]), P.aspect);
  $('planner').textContent = P.planner ? `Shot list by ${P.planner}.` : '';
  drawStrip(); drawTakes(); drawShot();
  if ($('export').open) drawExport();
}

function drawStrip() {
  const el = $('strip'), x = el.scrollLeft;
  el.innerHTML = P.shots.map((s, i) => `<li draggable="true" data-id="${s.id}" style="--n:${Number(s.seconds) || 1}">
    <button aria-current="${s.id === cur}" ${s.take ? `style="background-image:url(/media/takes/${s.take}.jpg)"` : ''}>
    <b>${i + 1}. ${esc(s.title || 'Shot')}</b><small>${+Number(s.seconds).toFixed(1)} s${s.link === 'continue' ? ', continues' : ''}${s.take ? '' : ', no take'}</small></button></li>`).join('');
  el.scrollLeft = x;
}

function drawTakes() {
  const s = shot(), v = $('view');
  if (!s) { v.innerHTML = '<p class="empty">Write a brief and plan the shots, or add one yourself.</p>'; v.dataset.k = ''; $('takes').innerHTML = ''; return; }
  const t = s.takes.find(t => t.id === viewing) || s.takes.find(t => t.id === s.take) || s.takes.at(-1);
  const key = s.id + (t ? t.id + t.status : '');
  if (v.dataset.k !== key) {
    v.dataset.k = key;
    v.innerHTML = !t ? '<p class="empty">No takes yet. Check the prompt on the right, then generate.</p>'
      : t.status === 'done' ? `<video src="/media/takes/${t.id}.mp4" poster="/media/takes/${t.id}.jpg" controls loop playsinline></video>`
      : t.status === 'failed' ? `<p class="empty">This take failed. ${esc(t.error)}</p>`
      : '<p class="empty">Rendering. You can keep working on other shots.</p>';
  }
  $('takes').innerHTML = s.takes.map((k, i) => {
    const q = k.quality?.flags || [];
    const line = k.status === 'done' ? (k.id === s.take ? '<em class="picked">In the film</em>' : q.length ? esc(q.join(', ')) : 'Ready')
      : k.status === 'failed' ? 'Failed' : k.status === 'queued' ? 'Waiting' : Math.round(k.progress * 100) + '%';
    return `<button class="take" data-take="${k.id}" aria-pressed="${k.id === t?.id}">${k.status === 'done' ? `<img alt="" src="/media/takes/${k.id}.jpg">`
      : `<div class="bar"><i style="width:${k.progress * 100}%"></i></div>`}<span>Take ${i + 1}<br>${line}</span></button>`; }).join('');
}

function drawShot() {
  const s = shot(), box = $('shot');
  if (!s) { box.innerHTML = ''; box.dataset.id = ''; return; }
  const c = eng(s.engine), sig = s.id + s.engine + s.link + JSON.stringify([s.first_frame, s.last_frame, s.refs, s.resolution, s.audio]);
  if (box.dataset.id !== sig) {        // rebuild only when its structure changes, so typing is never interrupted
    box.dataset.id = sig;
    const pics = (k, ids) => ids.map(a => `<button data-drop="${k}" data-asset="${a}" title="Remove" aria-label="Remove image"><img alt="" src="/media/assets/${a}"></button>`).join('');
    const pick = (k, label, ids, more) => `<label for="f-${k}">${label}</label>${more ? `<input id="f-${k}" data-file="${k}" type="file" accept="image/*" ${k === 'refs' ? 'multiple' : ''}>` : ''}<div class="thumbs">${pics(k, ids)}</div>`;
    const native = c.kind === 'native';
    box.innerHTML = `<h2>Shot</h2>
      <label for="s-title">Title</label><input id="s-title" data-f="title" value="${esc(s.title)}">
      <label for="s-prompt">Prompt</label><textarea id="s-prompt" data-f="prompt" rows="8">${esc(s.prompt)}</textarea>
      ${native ? '<p class="note">Two shots in one clip: separate two captions with |</p>' : `
      <label for="s-camera">Camera</label><input id="s-camera" data-f="camera" value="${esc(s.camera)}">
      ${c.audio ? `<label for="s-sound">Sound and dialogue</label><textarea id="s-sound" data-f="sound" rows="2">${esc(s.sound)}</textarea>` : ''}`}
      <label for="s-engine">Engine</label><select id="s-engine" data-f="engine">${options(E.filter(x => x.aspects.includes(P.aspect)).map(x => [x.id, x.label + (x.missing ? ' (not set up)' : '')]), s.engine)}</select>
      <div class="row"><div><label for="s-sec">Seconds</label><input id="s-sec" data-f="seconds" type="number" step="${c.kind === 'hosted' ? 1 : .1}" min="${c.durations[0]}" max="${c.durations[1]}" value="${+Number(s.seconds).toFixed(2)}"></div>
      <div><label for="s-res">Resolution</label><select id="s-res" data-f="resolution">${options(c.resolutions.map(r => [r, r]), s.resolution)}</select></div></div>
      ${c.audio ? `<label class="check"><input type="checkbox" data-f="audio" ${s.audio ? 'checked' : ''}> Generate sound</label>` : '<p class="note">This engine makes silent video.</p>'}
      ${c.first_frame && P.shots[0].id !== s.id ? `<label for="s-link">Start</label><select id="s-link" data-f="link">${options([['cut', 'New setup'], ['continue', 'Last frame of the previous shot']], s.link)}</select>` : ''}
      ${c.first_frame && s.link !== 'continue' ? pick('first_frame', 'Start frame', [s.first_frame].filter(Boolean), !s.first_frame) : ''}
      ${c.last_frame && (s.first_frame || s.link === 'continue') ? pick('last_frame', 'End frame', [s.last_frame].filter(Boolean), !s.last_frame) : ''}
      ${c.references && s.link !== 'continue' && !s.first_frame ? pick('refs', `Reference images, up to ${c.references}`, s.refs, s.refs.length < c.references) : ''}
      <div class="row"><div><label for="g-n">Takes</label><input id="g-n" type="number" min="1" max="8" value="1"></div>
      ${c.seed ? '<div><label for="g-seed">Seed</label><input id="g-seed" type="number" min="0" placeholder="Random"></div>' : ''}</div>
      <button id="gen" class="main wide">Generate</button><div id="takebox"></div>
      <div class="row" style="margin-top:18px"><div><label for="s-in">Trim from</label><input id="s-in" data-f="trim_start" type="number" min="0" step=".1" value="${s.trim_start}"></div>
      <div><label for="s-out">to (0 = end)</label><input id="s-out" data-f="trim_end" type="number" min="0" step=".1" value="${s.trim_end}"></div></div>
      <button id="rmshot" class="quiet wide">Delete shot</button>`;
  }
  $('gen').disabled = !!c.missing; $('gen').title = c.missing;
  const t = s.takes.find(t => t.id === viewing) || s.takes.find(t => t.id === s.take) || s.takes.at(-1);
  const html = !t || t.status !== 'done' ? (t?.status === 'failed' ? '<button class="quiet wide" data-act="rm">Remove failed take</button>' : '')
    : `<p class="note">${esc(eng(t.engine)?.label)}, ${t.meta.width}×${t.meta.height}, ${t.meta.seconds.toFixed(1)} s, seed ${t.seed}, made in ${Math.round(t.seconds)} s.${t.meta.ignored_words?.length ? ' Unknown words ignored: ' + esc(t.meta.ignored_words.join(', ')) + '.' : ''}</p>
       <div class="row" style="margin-top:8px"><button data-act="use" ${t.id === s.take ? 'disabled' : ''}>${t.id === s.take ? 'In the film' : 'Use this take'}</button><button class="quiet" data-act="rm">Delete take</button></div>`;
  if ($('takebox').innerHTML !== html) { $('takebox').innerHTML = html; $('takebox').dataset.t = t?.id || ''; }
}

let typed = null;                      // {id, fields, timer}: text not yet sent
const save = (path, body) => saving = saving.then(async () => { await flush(); set(await api(path, 'PATCH', body)); }).catch(e => say(e.message, true));
async function flush() {
  if (!typed) return;
  const t = typed; typed = null; clearTimeout(t.timer);
  P = await api('shots/' + t.id, 'PATCH', t.fields);
}
$('shot').addEventListener('input', e => {
  const t = e.target; if (!t.matches('textarea[data-f], input[data-f]:not([type])')) return;
  clearTimeout(typed?.timer);
  typed = {id: cur, fields: {...(typed?.id === cur ? typed.fields : {}), [t.dataset.f]: t.value}, timer: setTimeout(() => save('shots/' + cur, {}), 700)};
});

async function loadProjects() {
  const list = await api('projects');
  if (!list.length) return set(await api('projects', 'POST', {})), loadList();
  let id; try { id = localStorage.kinema; } catch {}
  set(await api('projects/' + (list.some(p => p.id === id) ? id : list[0].id)));
  await loadList();
}
async function loadList() { $('projects').innerHTML = options((await api('projects')).map(p => [p.id, p.name]), P.id); }

$('projects').onchange = guard(async e => { $('idea').value = ''; cur = null; set(await api('projects/' + e.target.value)); });
$('new').onclick = guard(async () => { $('idea').value = ''; cur = null; set(await api('projects', 'POST', {engine: P?.engine, aspect: P?.aspect})); await loadList(); $('idea').focus(); });
$('del').onclick = guard(async () => {
  if (!await ask('Delete this project?', `"${P.name}" and all of its takes will be removed from disk.`, 'Delete project')) return;
  await api('projects/' + P.id, 'DELETE'); cur = null; $('idea').value = ''; await loadProjects(); });
$('name').onchange = async e => { await save('projects/' + P.id, {name: e.target.value || 'Untitled'}); loadList(); };
$('style').onchange = e => save('projects/' + P.id, {style: e.target.value});
$('aspect').onchange = e => save('projects/' + P.id, {aspect: e.target.value});
$('engine').onchange = e => save('projects/' + P.id, {engine: e.target.value});
$('plan').onclick = guard(async e => {
  if ($('idea').value.trim().length < 3) return $('idea').focus(), say('Write a sentence about what happens first.');
  const b = e.target; b.disabled = true; b.textContent = 'Planning';
  try { await saving; const p = await api(`projects/${P.id}/plan`, 'POST', {brief: $('idea').value, seconds: +$('total').value, shots: +$('count').value}); cur = p.shots.find(s => !s.takes.length)?.id; viewing = null; set(p); await loadList(); }
  finally { b.disabled = false; b.textContent = 'Plan the shots'; }
});
$('add').onclick = guard(async () => { const p = await api(`projects/${P.id}/shots`, 'POST'); cur = p.shots.at(-1).id; viewing = null; set(p); });

$('strip').onclick = e => { const li = e.target.closest('li'); if (li) { cur = li.dataset.id; viewing = null; draw(); } };
$('strip').onkeydown = guard(async e => {       // reorder without a mouse
  const d = e.altKey && {ArrowLeft: -1, ArrowRight: 1}[e.key]; if (!d) return; e.preventDefault();
  const ids = P.shots.map(s => s.id), i = ids.indexOf(e.target.closest('li').dataset.id), j = i + d;
  if (j < 0 || j >= ids.length) return; [ids[i], ids[j]] = [ids[j], ids[i]];
  set(await api(`projects/${P.id}/order`, 'PUT', {ids})); $('strip').children[j].firstElementChild.focus(); });
let drag = null;
$('strip').ondragstart = e => { drag = e.target.closest('li')?.dataset.id; };
$('strip').ondragover = e => { const li = e.target.closest('li'); if (!li || !drag) return; e.preventDefault(); for (const x of $('strip').children) x.classList.toggle('over', x === li); };
$('strip').ondrop = guard(async e => { e.preventDefault(); const to = e.target.closest('li')?.dataset.id, from = drag; drag = null; if (!to || !from || to === from) return draw();
  const ids = P.shots.map(s => s.id).filter(i => i !== from), before = P.shots.findIndex(s => s.id === from) > P.shots.findIndex(s => s.id === to);
  ids.splice(ids.indexOf(to) + (before ? 0 : 1), 0, from); set(await api(`projects/${P.id}/order`, 'PUT', {ids})); });
$('strip').ondragend = () => { drag = null; for (const x of $('strip').children) x.classList.remove('over'); };
$('takes').onclick = e => { const b = e.target.closest('[data-take]'); if (b) { viewing = b.dataset.take; drawTakes(); drawShot(); } };

$('shot').addEventListener('change', guard(async e => {
  const t = e.target, s = shot();
  if (t.dataset.f) {
    const v = t.type === 'checkbox' ? t.checked : t.type === 'number' ? +t.value : t.value;
    if (t.type === 'number' && !t.reportValidity()) return;
    return save('shots/' + s.id, {[t.dataset.f]: v});
  }
  if (t.dataset.file) {
    const ids = [];
    for (const f of t.files) { const d = new FormData(); d.append('file', f); const a = await api('assets', 'POST', d); if (a.kind !== 'image') throw Error('Choose an image file.'); ids.push(a.id); }
    if (ids.length) save('shots/' + s.id, t.dataset.file === 'refs' ? {refs: [...s.refs, ...ids]} : {[t.dataset.file]: ids[0]});
  }
}));
$('shot').addEventListener('click', guard(async e => {
  const b = e.target.closest('button'), s = shot(); if (!b) return;
  if (b.dataset.drop) return save('shots/' + s.id, b.dataset.drop === 'refs' ? {refs: s.refs.filter(r => r !== b.dataset.asset)} : {[b.dataset.drop]: null});
  if (b.dataset.act === 'use') return save('shots/' + s.id, {take: $('takebox').dataset.t});
  if (b.dataset.act === 'rm') { const t = $('takebox').dataset.t || s.takes.at(-1).id; viewing = null; return set(await api('takes/' + t, 'DELETE')); }
  if (b.id === 'rmshot') { if (!s.takes.length || await ask('Delete this shot?', `Its ${s.takes.length} take(s) will be removed from disk.`, 'Delete shot')) { cur = null; set(await api('shots/' + s.id, 'DELETE')); } return; }
  if (b.id === 'gen') {
    await save('shots/' + s.id, {});
    const c = eng(shot().engine), n = Math.min(8, Math.max(1, +$('g-n').value || 1)), seed = $('g-seed')?.value;
    if (c.paid && !await ask('Generate with ' + c.label + '?', `This sends ${n} request${n > 1 ? 's' : ''} of ${s.seconds} s at ${s.resolution} to fal.ai and charges your account.`, 'Generate and pay')) return;
    viewing = null; const p = await api(`shots/${s.id}/generate`, 'POST', {count: n, confirm_paid: !!c.paid, ...(seed ? {seed: +seed} : {})});
    viewing = p.shots.find(x => x.id === s.id).takes.at(-n).id; set(p);
  }
}));

function drawExport() {
  const inFilm = P.shots.filter(s => s.take), miss = P.shots.length - inFilm.length;
  $('exportsum').textContent = `${inFilm.length} of ${P.shots.length} shots have a take.` + (miss ? ` The other ${miss} will be left out.` : '');
  $('go').disabled = !inFilm.length;
  $('musicnote').textContent = P.music ? 'A music bed is attached. Choose another file to replace it.' : '';
  $('exports').innerHTML = P.exports.map(x => x.status === 'done' ? `<a href="/media/exports/${x.id}.mp4" download="${esc(P.name)}.mp4">Download ${x.meta.width}×${x.meta.height}, ${x.meta.seconds} s</a>`
    : `<p class="note">${x.status === 'failed' ? 'Export failed: ' + esc(x.error) : 'Exporting'}</p>`).join('');
}
$('openexport').onclick = () => { $('export').showModal(); drawExport(); };
$('music').onchange = guard(async e => { const d = new FormData(); d.append('file', e.target.files[0]); const a = await api('assets', 'POST', d); if (a.kind !== 'audio') throw Error('Choose an audio file.'); save('projects/' + P.id, {music: a.id}); });
$('go').onclick = guard(async e => { e.preventDefault(); await saving; set(await api(`projects/${P.id}/export`, 'POST', {short_side: +$('size').value, fade: +$('fade').value, music_gain: +$('gain').value})); });

guard(async () => { const r = await api('engines'); E = r.engines; await loadProjects(); })();
}
