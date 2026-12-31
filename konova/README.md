# Konova

A studio for Roblox fight scenes: effects, sound, R6/R15 animation, cameras and cutscenes, with a live 3D preview, AI generation and export to Roblox Studio. Drag effects into the prompt, pick a fight style, press Generate.

Open `index.html` in a browser. There is nothing to install.

## Get a scene into Studio

1. **Send to Studio > Download everything**, then unzip.
2. In Studio, right-click `ReplicatedStorage` > **Insert from File** > `<Scene>.rbxmx`.
3. Press **Play**, then **F**. The scene plays on your own character.

From your own code (client side):

```lua
local kit = game.ReplicatedStorage.Konova_MyScene
require(kit.Runtime).play(require(kit.Scene), {
	caster = character,
	targets = { B = enemyCharacter },
	cinematic = true, -- false: skip camera, screen effects and world change (what other players should see)
})
```

`Server` inside the folder is where cooldown and damage belong. The exported scene never deals damage.

Optional:
- **Texture pack**: upload `textures/*.png` in Asset Manager and paste the image ids under *Texture ids* before exporting (or into `Runtime.Textures`). Without them built-in Roblox textures are used.
- **Plugin**: put `KonovaPlugin.rbxmx` in your Plugins folder to preview without pressing Play and to rig meshes.
- **Animations**: `Characters_and_animations.rbxmx` has rigs you can open in the Animation Editor and publish.

## Sound

Sounds are synthesised in the browser (`js/sfx.js`) and exported as `sounds/*.wav`. Roblox only plays uploaded audio, so upload those files in Asset Manager, paste the ids under *Send to Studio > Sound ids* and export again. Until then the scene is silent in Roblox.

## Import your own avatars and monsters

Rig > **Import character** takes `.glb`, `.vrm`, `.fbx` or `.obj` (up to 120k triangles), plus a separate texture picture if there is one. It is rigged at once:

- With a skeleton or named parts (Mixamo, Blender, VRM, Roblox exports) the joints come from there. Otherwise they are read off the shape, and in Claude the AI rigs it from a front and a side picture.
- **Rig with AI** does that again for any character, and turns it round if it faces the wrong way. **Move the skeleton** shows a dot on every joint: drag it onto the body, the other side follows.
- **Powers that suit it**: five ideas with a ready prompt, effects and colours. The AI looks at the character; without AI its colours decide. Use one on Create, or add it as a boss attack.
- Body types: humanoid, beast (four legs, use R15) and one piece (slime, ghost).
- Parts are rigid, like a classic Roblox character, not smoothly skinned. Animation inside the file is not used.
- It stays in this browser and travels inside saved project files. Every effect, animation and generated scene works on it.

In Roblox it arrives as coloured blocks, which need no upload. For the smooth mesh: 3D Import the `.glb` from `smooth_mesh/`, press **Rig as R15** in the plugin, then **Swap into kit**, which copies the exact joints from Konova. Real meshes stay stiff per part in Roblox; the soft bending is in the preview only. *Use a Roblox avatar* dresses a character as any username when the game runs.

## Boss fights

Boss > choose a body, then add attacks from the list, describe one to AI, or use your own scene. Every attack is an ordinary scene: edit its animation, effects and sound on the timeline. The red `telegraph` zone is also the hit zone, so damage lands exactly where and when it fills.

Attacks are staged (gather, strain, strike, follow through, recover) for people, four-legged and one-piece bodies. Bosses saved with the older animations get the new ones when opened, except attacks whose animation was edited.

**Put the boss in my game** downloads a folder for `ReplicatedStorage`: the rigged boss, attacks, entrance, defeat, health bar, and a server script that chases players, picks attacks in range, deals damage, gets angry at half health and respawns. Place a part named `KonovaBossSpawn` where it should stand. Settings are in the `Config` module. Clicking near the boss hurts it for testing; set `TestPunch = false` once you have weapons.

## Characters act out effects

Putting an effect in a scene (drop, tap or prompt) also animates the character: wind-up, strike on the beat, recovery, and whoever stands in the blast reacts. The selected character does it, otherwise the first. Movement you posed yourself is never overwritten. Under Effects: switch it off with **Character acts it out**, or press **Animate whole scene** for a scene that has effects but no movement. On a selected effect, **Character move** picks another move.

## 3D models

**Creatures** (default style, `js/creature.js` on top of `js/flesh.js`): soft rounded bodies with a painted, knitted-looking texture, illustrated eyes, and crisp hard details (gold trim, horns, gems, armour, layered fur, wings), 12,000 to 30,000 triangles each. Claude writes a short recipe, looks at pictures of the result and corrects it. Without Claude the words themselves choose the animal, element and extras. Twenty-four ready-made ones are on the page. Plans: four-legged beast, upright brute, coiled serpent, fish, bird, bug, octopus, prop.

Every plan moves its own way (`js/motion.js`): four-beat walk and gallop, alternating bug legs, rippling arms, swimming, slithering. Human poses used on an animal are translated to the moment they stand for (a punch becomes a bite). Attacks can key `Jaw`, wings and tail.

Each creature comes rigged: the 15 R15 parts (or 6 for R6) plus `Jaw`, `RightWing`, `LeftWing`, `Tail1`-`Tail3` where it has them, with exact joints saved in the .glb. Imported models get the same extra bones when their skeleton has bones named jaw, wing or tail. The motion engine moves them by itself: the mouth opens on strong moves, wings flap in the air and trail behind, tails sway and swing on. The Studio plugin rigs these parts too and fills in limbs a snake does not have. Files exported before this need exporting again, and the plugin needs reinstalling.

**Free form** style runs the Meshwright engine (`js/meshwright.js`, ported to plain scripts). Describe a model or add a picture, start from clay, or open a ready-made one. Sculpt with brushes (grab, build up, dig, smooth, flatten, pinch, crease, paint), change colours, then use it as a character, enemy or boss. It is baked to one mesh with one 2048 texture. Roblox takes at most 20,000 triangles per mesh; the rig splits a character into parts, so most models fit. For a one-piece import, pick the Light detail.

## Pictures and game UI

- Pictures: thumbnails (1920 x 1080), icons (1024 x 1024), and a line-up of up to 8 characters as a picture or a 6 second clip.
- Game UI: shop, HUD, daily rewards, index, rebirth, trade, battle and summon screens. Save, then in Studio right-click StarterGui > Insert from File. Buttons only print their name until you connect your code in the `Buttons` script. Icons are emoji.

## AI

On claude.ai the page uses the viewer's own Claude account. Opened as a file, use *Copy prompt* and *Use this answer* with any assistant. AI only returns scene data, never code, and `Core.clean` drops anything invalid.

Fonts: Kanit, Figtree and Bangers, all under the SIL Open Font License.

## Files

| Path | What |
|---|---|
| `js/motion.js` | Turns pose keys into natural movement (momentum, planted feet, paws and steps, weight, breathing) when a scene is compiled, for the preview and Roblox alike |
| `js/core.js` | Scene format, all effects, poses, looks. Add an effect to `FX` and it appears in the UI, the AI prompt and the export |
| `js/assets.js` | The draggable effects, the four fight styles and the instant (no AI) scene mixer |
| `js/act.js` | Body movement for effects: picks a move for every effect, times the strike to it, faces the target, makes the target react. `test/act.js` checks it |
| `js/sfx.js`, `js/audio.js` | Sound recipes and synthesiser, playback and imported audio |
| `previews/`, `test/previews.js` | Animated thumbnails and the script that renders them. Run it after changing an asset |
| `js/skin.js`, `js/powers.js` | Skeleton guess, joint weights, bending; power ideas |
| `js/view.js`, `js/rig.js` | Preview and joint maths |
| `js/app.js`, `js/ai.js`, `js/mesh.js`, `js/export.js` | Editor, AI, mesh import and splitting, `.rbxmx` writer |
| `js/flesh.js` | Smooth bodies from blended shapes, painted texture atlas, eyes |
| `js/creature.js` | Creature builder, ready-made creatures, recipe guide for Claude. `test/creature.js` checks them, `test/tiles.js` draws their buttons |
| `js/meshwright.js`, `js/clay.js`, `js/forge.js` | Model engine; triangle reduction, brushes and texture bake; the Model page |
| `js/shots.js`, `js/uikit.js` | Pictures page, Game UI page and its `.rbxmx` writer |
| `js/shapes.js`, `js/textures.js` | 3D effect meshes and baked fire, smoke and water sheets |
| `js/models.js`, `js/boss.js` | Imported character library, boss attacks and fight builder |
| `roblox/*.luau` | What runs in Roblox. Run `node build.js` after editing |
| `test/run.sh`, `test/ui.js` (parts: drag, page, desk, phone), `test/ui2.js`, `test/ui3.js`, `test/rig.js`, `test/ai.js`, `test/studio.js` (parts: model, shots, ui) | Runtime checks (needs [Lune](https://lune-org.github.io/docs)) and browser checks (needs Playwright) |

The preview adds shader detail Roblox has no match for: surfaces that tear open per pixel, water highlights and foam, the lit world floor. In Roblox the same shapes use feathered edges, vertex colours and the optional `surface` texture.

Not yet checked inside Roblox Studio itself: final look, the plugin's buttons, sound playback, avatar loading and the client/server scripts. The boss scripts were run outside Studio against a simulated player.
