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

## Rig your own mesh

Rig > *Rig your own mesh*: load a `.glb` or `.obj`, adjust the joint sliders, download the split mesh, 3D Import it in Studio, then press **Rig as R15** or **Rig as R6** in the plugin. Each triangle goes to one body part, so joints are rigid like a classic Roblox character, not smoothly skinned.

## AI

On claude.ai the page uses the viewer's own Claude account. Opened as a file, use *Copy prompt* and *Use this answer* with any assistant. AI only returns scene data, never code, and `Core.clean` drops anything invalid.

Fonts: Kanit, Figtree and Bangers, all under the SIL Open Font License.

## Files

| Path | What |
|---|---|
| `js/core.js` | Scene format, all effects, poses, looks. Add an effect to `FX` and it appears in the UI, the AI prompt and the export |
| `js/assets.js` | The draggable effects, the four fight styles and the instant (no AI) scene mixer |
| `js/sfx.js`, `js/audio.js` | Sound recipes and synthesiser, playback and imported audio |
| `previews/`, `test/previews.js` | Animated thumbnails and the script that renders them. Run it after changing an asset |
| `js/view.js`, `js/rig.js` | Preview and joint maths |
| `js/app.js`, `js/ai.js`, `js/mesh.js`, `js/export.js` | Editor, AI, mesh splitting, `.rbxmx` writer |
| `roblox/*.luau` | What runs in Roblox. Run `node build.js` after editing |
| `test/run.sh`, `test/ui.js` (parts: drag, page, desk, phone), `test/ui2.js`, `test/ai.js` | Runtime checks (needs [Lune](https://lune-org.github.io/docs)) and browser checks (needs Playwright) |

Not yet checked inside Roblox Studio itself: final look, the plugin's buttons, sound playback and the client/server scripts.
