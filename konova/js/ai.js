// AI: builds the prompt, asks Claude when the page is open on claude.ai, and reads the JSON back.
// Opened as a plain file there is no built-in Claude, so the same prompt can be copied to any assistant.
'use strict';
const AI = (() => {
  let sample = null, images = false; const SCOPES = { all: ['Whole scene', 'name, dur, actors, anim, camera, effects'], effects: ['Effects', 'effects'], anim: ['Animation', 'anim'], camera: ['Camera', 'camera'], actors: ['Characters', 'actors'] };
  const CRAFT = `You design cinematic Roblox abilities and cutscenes for a tool called Konova. You write scene JSON; the tool renders it.
What makes these look expensive:
- Beats: anticipation 0.4-1.2s (charge, pull inward, dimmer), a 0.1s pause, release, impact, slow aftermath 1-2s. Put "impact" for about 0.1s right on the hit, never more than two in a scene, never strobe flashes.
- At impact stack different jobs: flash, explosion or splash, ring, smash, burst, shake. Offset them by 0.02-0.15s.
- Ultimates swap to a dark void with "world" for most of the scene and have ONE giant hero shape (creature, blackhole, drawing, blade, moon plus circle) 15-60 studs wide, placed at z -30 to -55, shot from low behind the caster.
- Palette: two or three related hues, near-white cores, dark sky. color is the saturated hue, color2 its lighter or contrasting partner.
- Animation: hold poses, move fast. Reach key poses with expo, back or in easing in 0.1-0.4s, then hold with a repeated key. Put a wind-up pose (windup, charge, crouch, overhead) before every strike, vary the strikes (punch, kick, uppercut, slash, slam), use dash in the middle of fast travel and land after a jump. Move root forward 1-3 studs with each strike and push victims back. Victims react: hit, float, launched, down.
- Never leave the caster standing still while effects play. Every attack effect needs a body move in "anim": wind-up 0.3-0.8s before it, the strike pose exactly at its time, a hold, then recovery. Write "anim" for every actor.
- Camera: 3 to 7 shots. Close-up on the caster 5-8 studs away and in front (negative z, look at y 4.5), wide hero shot from behind, side shot for travel. Start each new shot with "ease":"cut" and drift slowly to its next key.
- Design something original. Take energy and technique from a reference, not a franchise character, name or signature move.
- Use "afterimage" under every dash, "speedlines" for at most 0.6s at the fastest moment, "telegraph" before a boss attack, and "title" with style "ko" or "impact" for slam text.
- Give every hit, release, dash and summon a "sound" effect at the same time. Layer two at the biggest impact.
- Use "drawing" with your own polylines for shapes no effect covers (animals, weapons, sigils): 6 to 25 lines, points in about -1..1.`;
  const strip = s => { const o = Core.copy(s); delete o.v; return o; };
  function prompt({ cast, ask, scope, scene, fresh, frames, selected, style, mix = [], pal, dur, rig, sound = true }) {
    const ex = Presets.find(p => p.name == 'Glacier fang');
    let out = `${CRAFT}\n\n${Core.aiSpec()}\n\nSHORT EXAMPLE (style of data, not something to copy):\n${JSON.stringify(ex)}\n\n`;
    if (selected) return out + `Change ONE effect from this scene.\nIts JSON now:\n${JSON.stringify(selected)}\nRequest: ${ask}\n\nReply with only the full JSON object of that effect.`;
    if (!fresh) out += `CURRENT SCENE:\n${JSON.stringify(strip(scene))}\n\n`;
    if (cast) out += `CAST. These characters are fixed, use exactly these ids and do not describe their colors or gear:\n${cast.map(a => `${a.id}: ${Models.all[a.model]?.name || a.user || 'default body'}, ${Core.R3(5.2 * (a.scale || 1))} studs tall${Models.beast(a) ? ', four legs: the arm joints are its FRONT legs, keep their swings small and rear up with LowerTorso x=+30' : ''}`).join('\n')}\n\n`;
    if (style) out += `FIGHT STYLE\n${FightStyles[style].ai}\n\n`;
    if (mix.length) out += `EFFECTS THE USER DRAGGED IN. Build the scene around these: use every one of them, at the moment in the fight where it belongs. Keep their effect types and character; you may retime, resize, recolour, move and extend them. Coordinates below assume the target stands at z -14.\n${mix.map(a => `${a.name}${Act.moveFor(a) ? ` (body move: ${Act.MOVES[Act.moveFor(a)][0].toLowerCase()})` : ''}: ${JSON.stringify(a.fx)}`).join('\n')}\n\n`;
    if (pal) out += `Main colours: ${pal[0]} and ${pal[1]}.\n`; if (fresh && dur) out += `Length: about ${dur} seconds. Every actor uses rig ${rig}.\n`; if (!sound) out += 'Do not add sound effects.\n';
    out += `REQUEST: ${ask || (frames ? 'Recreate the feel of the reference with an original design.' : 'Surprise me with something spectacular that uses the effects above.')}\n`; if (frames) out += 'The attached image is a contact sheet of frames from a reference video, in reading order. Work out its beats, camera shots, palette, hero shape and layers, and build an original scene with the same energy.\n';
    return out + `\nReply with only one JSON object and no other text. ${scope == 'all' ? (fresh ? 'Include every key: name, dur, actors, anim, camera, effects.' : 'Include only the top-level keys you change; each key you include replaces the old one completely.') : `Include only the key "${SCOPES[scope][1]}", complete, because it replaces the old one.`} Keep numbers to 2 decimals, at most 36 effects, and leave out params that stay at their default.`;
  }
  const bossPrompt = (b, ask) => `${CRAFT}\n\n${Core.aiSpec()}\n\n${Boss.spec(b)}\n\nEXAMPLE ATTACK for this boss (timing and format, not something to copy):\n${JSON.stringify((({ v, move, actors, ...r }) => r)(Boss.attack(b, 'slam')))}\n\nREQUEST: ${ask}\n\nReply with only one JSON object with the keys name, dur, anim, camera, effects. At most 22 effects.`;
  const rigPrompt = () => `You are a character rigger. The picture shows ONE 3D character twice: FRONT (camera in front of it) on the left and SIDE (camera on its right-hand side) on the right. Each half has its own grid, 0 to 100 from left to right and 0 to 100 from TOP to BOTTOM.

Find the joints a skeleton needs. Give the centre of the joint INSIDE the body, not a spot on its surface or on clothing. For each point give [x, y, sx]: x and y read off the FRONT half, sx the horizontal position of the same joint in the SIDE half.
Points: ${Object.keys(Skin.WORDS).join(', ')}.
"right" and "left" mean the CHARACTER's own right and left. When it faces the camera in FRONT, its right hand is on the left of the picture.
hips = middle of the pelvis. waist = where the spine bends above the pelvis. neck = where the head turns on the body. headTop = top of the skull, not of horns or hair. shoulder = where the arm turns, inside the shoulder pad. handTip = end of the fingers or claws. toe = front end of the foot.
For a four-legged body use the front legs as arms: shoulder = top of the front leg, elbow = its knee, wrist = its ankle, handTip = front end of its paw. hips = above the back legs, waist = middle of the back, neck = where the neck leaves the body, headTop = end of the head.
Ignore weapons, wings, tails, capes and hair when placing limbs. If a joint is hidden, estimate it from the other side and from anatomy.

Reply with only this JSON:
{"body":"human" (stands on two legs, has arms) or "beast" (walks on four legs) or "single" (no legs: slime, ghost, ball),"facing":"front" or "back" or "left" or "right" (where its face points in the FRONT half: front = at the camera, left = to the left edge),"points":{"hips":[x,y,sx],...}}`;
  const powerPrompt = ({ name, type, look, boss }) => `You design signature powers for a character in a Roblox fighting game. ${look ? `The character: ${look}.` : 'The picture shows the character.'} Its name is "${name}" and it ${type == 'beast' ? 'walks on four legs' : type == 'single' ? 'is one piece without limbs' : 'has arms and legs'}. ${boss ? 'It is a BOSS: think of heavy, readable attacks that players can dodge.' : 'A player controls it.'}
Look at its shape, colours, weapon, material and mood, and suggest 5 different powers that could only belong to this character: a quick hit, a ranged one, an area one, a movement or defence one, and an ultimate. Original ideas, no names or moves from existing shows or games.
For each: "name" (2-3 words), "why" (one short sentence: what about its look makes it fit), "prompt" (2-3 sentences describing the move beat by beat with body movement, effects, colours and camera, ready to hand to a scene generator), "effects" (2 to 4 ids from the list), "element" (one of ${Object.keys(ELEMENTS).join(', ')}), "attack" (closest of ${Object.entries(Boss.KIT).map(([k, q]) => `${k} = ${q.note}`).join('; ')}).
Effect ids: ${Assets.list.filter(a => a.cat != 'Blocks' && a.cat != 'Boss').map(a => a.id).join(', ')}.
Reply with only JSON: {"powers":[{"name":"","why":"","prompt":"","effects":[],"element":"","attack":""}]}`;
  // Only ids that exist get through
  const cleanPowers = got => { const l = (Array.isArray(got) ? got : got?.powers || []).filter(q => q && typeof q.name == 'string' && typeof q.prompt == 'string').slice(0, 6).map(q => ({ name: q.name.slice(0, 40), why: String(q.why || '').slice(0, 200), prompt: q.prompt.slice(0, 700), effects: (Array.isArray(q.effects) ? q.effects : []).filter(k => Assets.get(k)).slice(0, 4), element: ELEMENTS[q.element] ? q.element : 'fire', attack: Boss.KIT[q.attack] ? q.attack : 'slam' })); if (!l.length) throw Error('That answer had no usable powers. Try again.'); return l; };
  function parse(text) {
    const a = text.indexOf('{'), z = text.lastIndexOf('}'); if (a < 0 || z < a) throw Error('No JSON found in that answer.');
    try { return JSON.parse(text.slice(a, z + 1)); } catch { throw Error('The answer was not complete JSON. Try again, or ask for something shorter.'); }
  }
  // Only the keys the scope allows are taken; everything passes through Core.clean
  function merge(scene, got, scope, fresh) {
    if (got.scene && typeof got.scene == 'object') got = got.scene; const keys = scope == 'all' ? ['name', 'dur', 'actors', 'anim', 'camera', 'effects'] : [scope], used = keys.filter(k => got[k] !== undefined); if (!used.length) throw Error('The answer did not contain ' + SCOPES[scope][1] + '.');
    const base = fresh && scope == 'all' ? {} : Core.copy(scene); for (const k of used) base[k] = got[k]; const out = Core.clean(base); if (used.includes('effects') && !out.effects.length) throw Error('None of the effects in that answer were usable.'); return out;
  }
  // Eight frames of a video, or one image, as a single contact sheet
  async function sheet(file) {
    const c = document.createElement('canvas'), x = c.getContext('2d'), url = URL.createObjectURL(file);
    try {
      if (file.type.startsWith('image/')) { const i = new Image(); await new Promise((ok, no) => { i.onload = ok; i.onerror = () => no(Error('Could not read that image.')); i.src = url; }); const s = Math.min(1, 1280 / Math.max(i.width, i.height)); c.width = i.width * s; c.height = i.height * s; x.drawImage(i, 0, 0, c.width, c.height); }
      else { const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; const ev = (n, ms = 9000) => new Promise((ok, no) => { const k = setTimeout(() => no(Error('This browser could not read that video.')), ms); v.addEventListener(n, () => { clearTimeout(k); ok(); }, { once: true }); v.addEventListener('error', () => { clearTimeout(k); no(Error('This browser cannot play that video format.')); }, { once: true }); }); const m = ev('loadeddata'); v.src = url; v.load(); await m; const w = 420, h = Math.round(w * v.videoHeight / v.videoWidth), N = 12; c.width = w * 3; c.height = h * 4; for (let i = 0; i < N; i++) { const s = ev('seeked'); v.currentTime = v.duration * (i + .5) / N; await s; x.drawImage(v, i % 3 * w, Math.floor(i / 3) * h, w, h); } }
      return { canvas: c, blob: await new Promise(ok => c.toBlob(ok, 'image/jpeg', .85)) };
    } finally { URL.revokeObjectURL(url); }
  }
  const soundPrompt = text => `You are a game sound designer. Design one sound effect as a synthesiser recipe.\n${Sfx.SPEC}\nExamples: ${JSON.stringify({ explosion: Sfx.LIB.explosion[1], slash: Sfx.LIB.slash[1], magic: Sfx.LIB.magic[1] })}\nRequest: ${text}\nUse 3 to 7 layers, up to 3 seconds. Reply with only the recipe object: {"layers":[...],"drive":n,"rev":n}`;
  const WORDS = { not_granted: 'Claude was not allowed for this page. Reload to be asked again.', sampling_disabled: 'Claude is not available on this account.', rate_limited: 'Too many requests, or your usage limit is reached. Try again later.', refused: 'Claude declined that request. Try describing it differently.', session_expired: 'Please sign in again.', image_rejected: 'That reference could not be used. Try another file.', images_unavailable: 'References cannot be sent from this view.', empty_completion: 'Claude sent back nothing. Try simpler wording.', prompt_too_large: 'The scene is too large to send. Ask for one part at a time.' };
  async function ask(text, { onText, signal, image, big, partial }) {
    const r = await sample(text, { onText, signal, cache: false, modelTier: big ? 'complex' : 'default', ...(image ? { images: [image] } : {}) }); if (r.truncated && !partial) throw Error('The answer was cut off. Ask for a shorter scene, or one part at a time.'); return r.text;
  }
  const ready = (async () => { try { sample = await window.claude?.use?.('sample') || null; if (sample) images = !!(await sample.limits().catch(() => null))?.images; } catch { sample = null; } })();
  return { SCOPES, rigPrompt, powerPrompt, cleanPowers, prompt, bossPrompt, soundPrompt, parse, merge, sheet, ask, ready, get on() { return !!sample; }, get images() { return images; }, explain: e => WORDS[e?.code] || (e instanceof Error && e.message) || 'Something interrupted the answer. Try again.' };
})();
