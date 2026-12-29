"""Stage 2: flow-matching training of the audio-video transformer.

    python -m kinema.train.dit --out runs/nano            (CPU, minutes)
    torchrun --nproc_per_node=8 -m kinema.train.dit ...   (DDP)

One network learns every task by varying what it is shown:
    text only | first frame | first + last | extend a clip | last frame | subject reference
    joint audio+video | video given, make audio | audio given, make video
"""
import argparse
import os
import time

import torch
from safetensors.torch import load_file

from ..data import world
from ..data.source import make_source
from ..model import audio as A
from ..model.config import PRESETS
from ..model.flow import add_noise, resolution_shift, sample_sigma
from ..model.pipeline import Denoiser, frame_shots, save, write_config
from ..model.vae import VideoVAE
from .muon import Muon
from .common import EMA, Log, cosine_lr, setup, wrap


@torch.no_grad()
def build_cache(vae, src, n, dev, chunk=16):
    """Encode clips once. Real training does the same offline: the VAE never needs gradients here."""
    out = dict(z=[], a=[], ref=[], ref_ok=[], cut=[])
    caps, rcaps = [], []
    for _ in range(0, n, chunk):
        b = src.batch(chunk)
        with torch.autocast(dev.type, torch.bfloat16):
            out["z"].append(vae.encode(b["video"].to(dev)).half().cpu())
            out["ref"].append(vae.encode(b["refs"].to(dev)).half().cpu())
        out["a"].append(A.encode(b["audio"]).half())
        out["ref_ok"].append(b["ref_ok"])
        out["cut"].append(b["cut"])
        caps += b["captions"]
        rcaps += b["ref_captions"]
    return {k: torch.cat(v) for k, v in out.items()}, caps, rcaps


def condition_mask(b, t, g=None):
    """Which latent frames are given clean. 60% none, 18% first, 8% first+last, 9% prefix, 5% last."""
    m, r = torch.zeros(b, t), torch.rand(b, generator=g)
    m[(r >= .60) & (r < .86), 0] = 1
    m[(r >= .78) & (r < .86), -1] = 1
    pre = (r >= .86) & (r < .95)
    m[pre, : max(2, t // 2)] = 1
    m[r >= .95, -1] = 1
    return m


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--preset", default="nano", choices=[k for k, v in PRESETS.items() if v["text"]])
    p.add_argument("--data", default="world")
    p.add_argument("--out", required=True, help="folder that already holds vae.safetensors")
    p.add_argument("--steps", type=int, default=6000)
    p.add_argument("--batch", type=int, default=24)
    p.add_argument("--cache", type=int, default=12000, help="clips to pre-encode")
    p.add_argument("--lr", type=float, default=1e-2)
    p.add_argument("--audio-weight", type=float, default=0.5)
    p.add_argument("--minutes", type=float, default=0)
    p.add_argument("--resume", action="store_true")
    p.add_argument("--grad-checkpoint", action="store_true")
    a = p.parse_args()
    rank, world_size, dev = setup()
    torch.manual_seed(100 + rank)
    preset = PRESETS[a.preset]
    vae = VideoVAE(preset["vae"]).to(dev).eval()
    vae.load_state_dict(load_file(f"{a.out}/vae.safetensors"))
    src = make_source(a.data, seed=5000 + rank)

    data, caps, rcaps = build_cache(vae, src, a.cache, dev)
    N = len(caps)
    if a.data == "world":
        vocab = world.VOCAB
    else:
        from collections import Counter
        from ..model.text import WordTokenizer
        vocab = sorted(w for w, _ in Counter(w for c in caps for s in c for w in WordTokenizer.words(s)).most_common(20000))
    T = data["z"].shape[2]
    fshot = frame_shots(data["cut"], src.frames)
    shift = resolution_shift(data["z"][0, 0].numel())
    model = Denoiser(preset["dit"], preset["text"], vocab).to(dev)
    model.dit.grad_checkpoint = a.grad_checkpoint
    if a.resume:
        model.load_state_dict(load_file(f"{a.out}/dit.safetensors"))
    if rank == 0:
        write_config(a.out, a.preset, vocab, shift)
        print(f"{sum(p.numel() for p in model.parameters()) / 1e6:.1f}M parameters, {N} clips cached, shift {shift:.2f}", flush=True)
    net = wrap(model, world_size, dev)
    dit = model.dit
    keep = [*model.text.parameters(), *(q for m in (dit.v_in, dit.a_in, dit.x_in, dit.t_v, dit.t_a, dit.ada_v, dit.ada_x, dit.ada_a, dit.v_final,
                                                    dit.a_final, dit.v_out, dit.a_out) for q in m.parameters())]
    opt = Muon(model.parameters(), a.lr, adam_lr=a.lr / 5, skip=keep)
    ema, log, t0 = EMA(model, 0.9995 if a.steps > 20000 else 0.998), Log(f"{a.out}/dit.log.jsonl"), time.time()
    model.train()
    for step in range(1, a.steps + 1):
        frac = max(step / a.steps, (time.time() - t0) / 60 / a.minutes if a.minutes else 0)
        opt.scale_lr(cosine_lr(max(min(step, 100), int(frac * a.steps)), a.steps, 1.0, warmup=100))
        use_ref = data["ref_ok"].any() and torch.rand(()) < 0.2
        pool = data["ref_ok"].nonzero()[:, 0] if use_ref else torch.arange(N)
        i = pool[torch.randint(len(pool), (a.batch,))]
        z0, a0 = data["z"][i].float().to(dev), data["a"][i].float().to(dev)
        captions = [(rcaps if use_ref else caps)[j] for j in i.tolist()]
        captions = [[""] * len(c) if torch.rand(()) < 0.1 else c for c in captions]         # for text guidance
        refs = data["ref"][i].float().to(dev) if use_ref and torch.rand(()) > 0.1 else None

        s = sample_sigma(a.batch, shift, dev)
        sv, sa = s.clone(), s.clone()
        r = torch.rand(a.batch, device=dev)
        sv[r < 0.08], sa[r > 0.92] = 0.0, 0.0            # video-to-audio and audio-to-video
        ez, ea = torch.randn_like(z0), torch.randn_like(a0)
        mask = condition_mask(a.batch, T).to(dev)
        m5 = mask[:, None, :, None, None]
        ids, shot = model.tokens(captions)
        with torch.autocast(dev.type, torch.bfloat16):
            v, u = net(add_noise(z0, ez, sv), add_noise(a0, ea, sa), sv, sa, ids.to(dev), shot.to(dev), fshot[i].to(dev),
                       cond=z0 * m5, cond_mask=mask, refs=refs, av=bool(torch.rand(()) > 0.1))
        wv = (sv > 0).float()[:, None, None, None, None] * (1 - m5)
        wa = (sa > 0).float()[:, None, None]
        lv = ((v.float() - (ez - z0)) ** 2 * wv).sum() / wv.expand_as(z0).sum().clamp(min=1)
        la = ((u.float() - (ea - a0)) ** 2 * wa).sum() / wa.expand_as(a0).sum().clamp(min=1)
        opt.zero_grad(set_to_none=True)
        (lv + a.audio_weight * la).backward()
        gn = torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        opt.step()
        ema.update(model, step)
        if rank == 0:
            log(step, video=lv, audio=la, grad=gn)
            if step % 1000 == 0 or frac >= 1 or step == a.steps:
                save(f"{a.out}/dit.tmp", ema.shadow)
                os.replace(f"{a.out}/dit.tmp", f"{a.out}/dit.safetensors")
        if frac >= 1:
            break


if __name__ == "__main__":
    main()
