# How to build a Seedance / Kling class video model

Researched 29 December 2026. Sources are linked inline. "Not disclosed" means the vendor has published nothing I could find.

## The short answer

You cannot get Seedance 2.5 or Kling 4.5 quality by writing code alone. The method is largely public; the data and the compute are what the
companies own. The cheapest published run to a "commercial-level" model cost about **$200,000 for one training pass**, and it started from
an existing 11B image model and 70M video clips ([Open-Sora 2.0](https://huggingface.co/papers/2503.09642), table 3).

So this repository takes three routes at once:

| Route | What you get | What it costs |
|---|---|---|
| Hosted engines | Seedance 2.5 and Kling 4.5 themselves, through fal.ai | Per clip, on your fal.ai account |
| Open weights plus LoRA | A photoreal 5B model on your own GPU that you can fine-tune | A 24 GB GPU |
| Kinema, trained from scratch | Your own architecture, code and weights, proven at toy scale | Nothing here; see the roadmap for scaling |

## What is known about the two targets

| | Seedance 2.5 (ByteDance) | Kling 4.5 Preview (Kuaishou) |
|---|---|---|
| Single clip | up to 30 s | up to 45 s, with sound |
| Resolution on fal.ai | 480p, 720p, 1080p | 480p draft, 1080p |
| References | up to 30 images, 10 videos, 10 audio files | start and end frame on the endpoints used here |
| Technical report | none found | none found |
| Architecture | not disclosed; reports exist for 1.0, 1.5 pro and 2.0 | not disclosed |
| Sources | [ByteDance](https://seed.bytedance.com/en/blog/one-take-creation-flexible-referencing-introducing-seedance-2-5), [fal schema](https://github.com/fal-ai/seedance-2.5-api) | [TechNode](https://technode.global/2026/12/15/kuaishou-kling-4-5-preview-subscribers/), [fal schema](https://fal.ai/models/kling/v4.5-preview/text-to-video/api) |

Sources disagree on two points: some list 4K for Seedance 2.5 on fal.ai, and Kling 4.5 is dated 12 December by
[Wikipedia](https://en.wikipedia.org/wiki/Kling_AI) and 14 December elsewhere.

Because neither target is documented, Kinema follows the newest published relatives.

## The recipe, and what Kinema does with it

| Part | Published practice | Kinema (`kinema/model`, `kinema/train`) |
|---|---|---|
| Video codec | Causal 3D VAE, 4x16x16 compression, 48 channels ([Seedance 1.0](https://huggingface.co/papers/2506.09113)); RMSNorm to stay causal ([Wan](https://huggingface.co/papers/2503.20314)) | Same design. 4x8x8, 16 channels at nano size |
| Codec losses | L1, KL, LPIPS, GAN | L1, L2, gradients, KL. **No LPIPS or GAN** |
| Backbone | Separate spatial layers (joint with text) and windowed temporal layers (Seedance 1.0 §2) | Same |
| Sound | Second transformer branch joined by cross-attention ([Seedance 1.5 pro](https://huggingface.co/papers/2512.13507), [LTX-2](https://huggingface.co/papers/2601.03233)) | Same, with time-only positions so sound and picture align |
| Multi-shot | A caption per shot, with shared positions (Seedance 1.0) | Same; the attention mask limits each shot's frames to its own caption in the spatial layers |
| Conditioning | Clean latents plus a mask, joined to the input channels | Same: first frame, last frame, extension, reference |
| Objective | Flow matching, logit-normal timesteps, resolution-dependent shift | Same |
| Text | Fine-tuned LLM (Seedance), umT5 (Wan), Gemma 3 (LTX-2) | Small trained encoder at nano size; umT5 features at larger sizes |
| Audio codec | Learned audio VAE and vocoder (LTX-2) | **Mel spectrogram and Griffin-Lim.** Fine for effects, not speech |
| Prompt rewriting | A 14B LLM turns ideas into dense captions (Seedance 1.0 §2.4) | Claude does this in the studio, with a rule-based fallback |
| Preference tuning | Three reward models: basic quality, motion, aesthetics | **Not implemented.** It needs human preference data |
| High resolution | 480p base plus a diffusion refiner to 1080p | **Not implemented** |
| Speed | Trajectory distillation, then score distillation; over 10x faster | Trajectory distillation only |

Three things found while building it:

1. **The codec can fail silently.** The first codec kept backdrops and erased every object, because absolute-error loss barely notices small
   objects. It reached 19 dB PSNR. Squared error, residual down- and upsampling and a better optimiser fixed it.
2. **Muon beats AdamW by a wide margin at this size.** Overfitting four frames, Muon reached 34.5 dB in 106 steps; AdamW was near 21 dB
   after 181 with the same network. This is a small test and may not hold for a 10B model.
3. **A synthetic world makes progress measurable.** Every caption fixes the colour, motion and impact times, so prompt following and sound
   sync are read directly from pixels and waveform instead of guessed by another model.

## Results of the nano model

Trained on 4 CPU cores: 9 minutes for the codec, 60 for the transformer (2,800 steps, 9.8M parameters), 14 for distillation. Scores are the
share of clips where the property read from pixels and sound matches the prompt. Each prompt was drawn at random and not selected.

| | Ground truth | Codec round trip | Text, 24 steps | Text, distilled 4 steps |
|---|---|---|---|---|
| Colour | 100% | 100% | 100% | 100% |
| Motion | 100% | 95% | 93% | 94% |
| Camera | 100% | 94% | 91% | 93% |
| Shape | 100% | 93% | 86% | 86% |
| Impact sound within 0.1 s of the visible bounce | 100% | 100% | 78% | 70% |
| Right background sound | 100% | 100% | 89% | 83% |

96 prompts per column. The codec round trip is the practical ceiling, so most remaining picture errors come from the codec.

| Other modes, 24 steps | Colour | Shape | Motion | Camera | Clips |
|---|---|---|---|---|---|
| Start frame to video | 100% | 88% | 81% | 88% | 16 |
| Reference image, prompt never names colour or shape | 100% | 62% | 81% | 88% | 16 |
| Two shots in one clip | 100% / 100% | | | | 32 |

With 16 clips, one clip moves a score by 6 points. Weak spots: shape from a reference image, and sound timing. The prompts come from the same
44-word grammar as the training data, so this shows the method works; it says nothing about photoreal quality. Raw numbers:
[eval-nano.json](eval-nano.json) and [eval-nano-fast.json](eval-nano-fast.json).

## The open-weights engine, checked on real weights

FastWan 2.2 5B ran through `backends/wan.py` on the same 4-core CPU, with no GPU. A 1280x704, 2-second text-to-video clip took 23 minutes and
came out photoreal, with one visible flaw (a band across the fox's hips). A 416x224, 1-second clip took 79 seconds and looks crude, because the
model was trained for 720p. Image-to-video kept the subject and scene of its start frame. The non-distilled sampler and the LoRA trainer were
tested only with tiny random networks of the same classes. GPU speed was not measured.

## Open weights worth building on

| Model | Size | Licence | Notes |
|---|---|---|---|
| [Wan 2.2 TI2V-5B](https://huggingface.co/Wan-AI/Wan2.2-TI2V-5B-Diffusers) | 5B | Apache-2.0 | 720p at 24 fps, text or image input, no sound. **Used here** |
| [FastWan 2.2 5B](https://huggingface.co/FastVideo/FastWan2.2-TI2V-5B-FullAttn-Diffusers) | 5B | Apache-2.0 | The same model distilled to 3 steps. **Used here** |
| [LTX-2.5](https://huggingface.co/Lightricks/LTX-2.5) | 22B | Community licence, gated | Has sound. Read the revenue limit before commercial use |
| [MiniMax H3](https://huggingface.co/MiniMaxAI/MiniMax-H3) | see card | Community licence | Has sound. Reported to exclude the US, EU, UK and South Korea |

I found no open weights for Wan versions after 2.2.

## Roadmap from here to a serious model

| Stage | Work | Rough scale |
|---|---|---|
| 0 | Nano model on synthetic data | Done here, on 4 CPU cores |
| 1 | LoRA on Wan 2.2 5B with 20 to 200 of your own clips | One 24 to 48 GB GPU, hours |
| 2 | Full fine-tune of Wan 5B, sound branch added | 8 GPUs, days to weeks |
| 3 | Own large model, starting from open image or video weights | 4,160 GPU-days on H200, about $200k at $2 per GPU-hour (Open-Sora 2.0) |
| 4 | Preference tuning, refiner, distillation, long clips | Not published for Seedance 2.5 or Kling 4.5; expect well above stage 3 |

Stage 1 is the best value by far. Stages 1 and 2 are my own estimates. Stage 3 covers one successful run and excludes failed runs, data
licensing and staff.

Before stage 2, settle the rights to your training footage and to any recognisable people in it.
