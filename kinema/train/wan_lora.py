"""Fine-tune Wan 2.2 TI2V-5B on your own footage with LoRA.

    python -m kinema.train.wan_lora --wan <Wan2.2-TI2V-5B-Diffusers> --data dataset/ --out runs/my-look
    KINEMA_WAN=<...> KINEMA_WAN_LORA=runs/my-look python -m kinema.studio.app

This is the realistic way to own a model with photoreal output: the open 5B base already knows the world, and a LoRA teaches it
a style, a product or a character. `--data` is a folder made by kinema.data.curate. Train on the full base model; the result also
loads on checkpoints distilled from it. The text encoder and VAE run once to fill a cache and are then freed.
"""
import argparse
import gc
import json
import time
from pathlib import Path

import numpy as np
import torch

from ..backends.wan import Wan, dims
from ..media import probe, run
from .common import Log, cosine_lr

TARGETS = ["to_q", "to_k", "to_v", "to_out.0"]


def load_clip(path, w, h, frames, fps=24):
    vf = f"fps={fps},scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h}"
    raw = run(["ffmpeg", "-v", "error", "-i", path, "-vf", vf, "-frames:v", frames, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"])
    v = np.frombuffer(raw, np.uint8).reshape(-1, h, w, 3)
    v = v[: (len(v) - 1) // 4 * 4 + 1]                       # the VAE wants 4k + 1 frames
    return torch.from_numpy(v.copy()).permute(3, 0, 1, 2)[None].float() / 127.5 - 1


@torch.no_grad()
def build_cache(wan, root, resolution, seconds, dev, encode_text=None):
    """Latents and text features for every captioned clip, kept on disk so a restart does not re-encode."""
    from diffusers import AutoencoderKLWan
    root = Path(root)
    rows = [r for r in map(json.loads, open(root / "clips.jsonl")) if r["caption"]]
    if not rows:
        raise SystemExit(f"{root}/clips.jsonl has no captioned clips.")
    cache = root / f"wan-{resolution}-{seconds:g}s"
    cache.mkdir(exist_ok=True)
    todo = [(i, r) for i, r in enumerate(rows) if not (cache / f"{Path(r['file']).stem}.pt").exists()]
    if todo:
        # one batch call loads the 11 GB encoder once; the empty caption is what guidance is trained on
        emb = (encode_text or wan._encode)([r["caption"] for _, r in todo] + [""], dev)
        torch.save(emb.pop().cpu().clone(), cache / "empty.pt")
        gc.collect()
        vae = AutoencoderKLWan.from_pretrained(wan.path / "vae", torch_dtype=torch.bfloat16).to(dev).eval()
        c = vae.config
        mean, std = (torch.tensor(x).view(1, -1, 1, 1, 1).to(dev) for x in (c.latents_mean, c.latents_std))
        for (_, r), e in zip(todo, emb):
            p = root / r["file"]
            i = probe(p)
            ar = min(("16:9", "9:16", "1:1", "4:3", "3:4"), key=lambda a: abs(np.log(np.divide(*map(int, a.split(":"))) * i["height"] / i["width"])))
            x = load_clip(p, *dims(resolution, ar), round(seconds * 24 / 4) * 4 + 1).to(dev, torch.bfloat16)
            z = (vae.encode(x).latent_dist.mode().float() - mean) / std
            torch.save(dict(z=z.half().cpu().clone(), e=e.cpu().clone()), cache / f"{Path(r['file']).stem}.pt")
    return [cache / f"{Path(r['file']).stem}.pt" for r in rows], torch.load(cache / "empty.pt")


def main(argv=None, encode_text=None):
    p = argparse.ArgumentParser()
    p.add_argument("--wan", required=True)
    p.add_argument("--data", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--resolution", default="480p", choices=["240p", "480p", "720p"])
    p.add_argument("--seconds", type=float, default=2)
    p.add_argument("--rank", type=int, default=32)
    p.add_argument("--steps", type=int, default=2000)
    p.add_argument("--lr", type=float, default=1e-4)
    p.add_argument("--accumulate", type=int, default=4, help="clips per optimiser step")
    p.add_argument("--shift", type=float, default=5.0)
    p.add_argument("--image-prob", type=float, default=0.3, help="how often the first frame is given, to keep image-to-video working")
    a = p.parse_args(argv)
    from diffusers import WanTransformer3DModel
    from peft import LoraConfig
    dev = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    wan = Wan(a.wan)
    if wan.ready():
        raise SystemExit(wan.ready())
    if wan.distilled:
        print("warning: this is a few-step distilled checkpoint; train on Wan2.2-TI2V-5B-Diffusers and load the LoRA here afterwards")
    files, empty = build_cache(wan, a.data, a.resolution, a.seconds, dev, encode_text)
    gc.collect()
    net = WanTransformer3DModel.from_pretrained(Path(a.wan) / "transformer", torch_dtype=torch.bfloat16, low_cpu_mem_usage=True).to(dev)
    net.requires_grad_(False)
    net.add_adapter(LoraConfig(r=a.rank, lora_alpha=a.rank, target_modules=TARGETS))
    params = [q for q in net.parameters() if q.requires_grad]
    for q in params:
        q.data = q.data.float()                              # small updates vanish in bf16
    net.enable_gradient_checkpointing()
    net.train()
    ph, pw = net.config.patch_size[1:]
    opt = torch.optim.AdamW(params, a.lr, weight_decay=0.01)
    Path(a.out).mkdir(parents=True, exist_ok=True)
    log, rng, t0 = Log(f"{a.out}/lora.log.jsonl", 10), np.random.default_rng(0), time.time()
    print(f"{len(files)} clips, {sum(q.numel() for q in params) / 1e6:.1f}M trainable of {sum(q.numel() for q in net.parameters()) / 1e6:.0f}M")
    for step in range(1, a.steps + 1):
        for g in opt.param_groups:
            g["lr"] = cosine_lr(step, a.steps, a.lr, warmup=min(100, a.steps // 10))
        for _ in range(a.accumulate):
            d = torch.load(files[rng.integers(len(files))])
            z, e = d["z"].float().to(dev), (empty if rng.random() < 0.1 else d["e"]).to(dev)
            s = torch.sigmoid(torch.randn(()))
            s = float(a.shift * s / (1 + (a.shift - 1) * s))
            keep = torch.zeros(1, 1, *z.shape[2:], device=dev)
            if z.shape[2] > 1 and rng.random() < a.image_prob:
                keep[:, :, 0] = 1
            n = torch.randn_like(z)
            x = ((1 - s) * z + s * n) * (1 - keep) + z * keep
            t = ((1 - keep[0, 0, :, ::ph, ::pw]) * s * 1000).flatten()[None]
            with torch.autocast(dev.type, torch.bfloat16):
                v = net(x, t, e, return_dict=False)[0]
            loss = ((v.float() - (n - z)) ** 2 * (1 - keep)).sum() / (1 - keep).expand_as(z).sum()
            (loss / a.accumulate).backward()
        gn = torch.nn.utils.clip_grad_norm_(params, 1.0)
        opt.step()
        opt.zero_grad(set_to_none=True)
        log(step, loss=loss, grad=gn)
        if step % 500 == 0 or step == a.steps:
            net.save_lora_adapter(a.out)
    print(f"saved {a.out} in {time.time() - t0:.0f} s")


if __name__ == "__main__":
    main()
