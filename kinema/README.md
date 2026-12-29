# Kinema

An AI video studio. Write a brief, get a shot list, generate takes for each shot, pick the best, and export one film with sound and music.

It runs three kinds of engine behind one interface:

| Engine | Quality | Needs |
|---|---|---|
| Seedance 2.5 and Kling 4.5 (hosted) | The real models | `FAL_KEY`; every take costs money |
| Wan 2.2 5B (open weights) | Photoreal, silent, fine-tunable | A 24 GB GPU and a 24 to 34 GB download |
| Kinema nano (trained from scratch here) | Coloured shapes at 64x64, 2 s, with sound | A CPU |

Kinema nano proves the architecture. It is not a Seedance competitor; [docs/RESEARCH.md](../docs/RESEARCH.md) explains what that takes.

## Start

Needs Python 3.11 or newer and ffmpeg. From the repository root:

```bash
pip install -e ".[hosted,wan,dev]"
python -m kinema.studio.app          # http://127.0.0.1:8420
```

That is enough for Kinema nano, whose weights are in `runs/nano`. To turn on the rest, set these before starting:

```bash
export FAL_KEY=...                   # Seedance 2.5 and Kling 4.5, from the fal.ai dashboard
ant auth login                       # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
export KINEMA_WAN=/models/wan5b      # Wan, after: hf download FastVideo/FastWan2.2-TI2V-5B-FullAttn-Diffusers --local-dir /models/wan5b
```

The Claude sign-in is for the shot planner. Without it, a simple rule-based planner splits your brief. The planner uses Claude Opus 5.6,
which requires 30-day data retention on your Anthropic organisation.

The studio has no login. It listens on your own machine only; put your own authentication in front before exposing it.

## Fine-tune Wan on your own footage

```bash
python -m kinema.data.curate raw/ dataset/ --caption      # split, filter, dedupe; --caption is paid and sends frames to Claude
python -m kinema.train.wan_lora --wan /models/Wan2.2-TI2V-5B-Diffusers --data dataset/ --out runs/my-look
KINEMA_WAN=/models/wan5b KINEMA_WAN_LORA=runs/my-look python -m kinema.studio.app
```

Without `--caption`, put the caption for `name.mp4` in `name.txt` beside it.

## Train Kinema

```bash
python -m kinema.train.vae      --out runs/nano --minutes 9       # codec
python -m kinema.train.dit      --out runs/nano --minutes 45      # audio-video transformer
python -m kinema.train.distill  --ckpt runs/nano --minutes 10     # 24 guided steps down to 4
python -m kinema.train.evaluate --ckpt runs/nano
```

`--data dataset/` trains on your clips instead of the synthetic world. `torchrun --nproc_per_node=N` uses several GPUs. The `small` (1.7B) and
`large` (15.5B) presets define the same network at real sizes; they build, but nobody has trained them, and their trainer still needs umT5
features wired into the data cache.

## Layout

| Path | Contents |
|---|---|
| `model/` | Causal video codec, dual-stream transformer, audio tokens, flow matching, sampling |
| `train/` | Codec, transformer, distillation, Wan LoRA, evaluation |
| `data/` | Synthetic world with ground truth, folder dataset, curation |
| `backends/` | One adapter per engine, each declaring what it can do |
| `studio/` | Server, planner, defect checks, export, interface |

Run the tests with `python -m pytest`.
