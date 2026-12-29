"""Stage 1: train the causal video VAE.   python -m kinema.train.vae --out runs/nano"""
import argparse
import os
import time

import torch
import torch.nn.functional as F
from safetensors.torch import save_file

from ..data.source import make_source
from ..model.config import PRESETS
from ..model.vae import VideoVAE
from .muon import Muon
from .common import EMA, Log, cosine_lr, setup, wrap


def recon_loss(y, x):
    """L1 plus spatial and temporal gradient terms.

    The published VAEs add LPIPS and a GAN loss; those matter for real texture and need pretrained
    networks, so the gradient terms stand in for them on this synthetic data.
    """
    d = lambda a, k: a.diff(dim=k)
    # the squared term matters: with absolute errors alone the codec settles on empty backdrops, because
    # a small moving object covers too few pixels to outvote them
    loss = F.l1_loss(y, x) + 4 * F.mse_loss(y, x)
    loss = loss + 0.25 * (F.l1_loss(d(y, 3), d(x, 3)) + F.l1_loss(d(y, 4), d(x, 4)))
    if x.shape[2] > 1:
        loss = loss + 0.25 * F.l1_loss(d(y, 2), d(x, 2))
    return loss


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--preset", default="nano", choices=PRESETS)
    p.add_argument("--data", default="world", help="'world' or a folder made by kinema.data.curate")
    p.add_argument("--out", required=True)
    p.add_argument("--steps", type=int, default=2500)
    p.add_argument("--batch", type=int, default=8)
    p.add_argument("--lr", type=float, default=1e-2)
    p.add_argument("--kl", type=float, default=1e-5)
    p.add_argument("--minutes", type=float, default=0, help="stop and save after this long (0 = no limit)")
    a = p.parse_args()
    rank, world, dev = setup()
    torch.manual_seed(rank)
    os.makedirs(a.out, exist_ok=True)
    vae = VideoVAE(PRESETS[a.preset]["vae"]).to(dev)
    net = wrap(vae, world, dev)
    opt = Muon(vae.parameters(), a.lr, adam_lr=2e-3, weight_decay=1e-4)
    ema, log, src = EMA(vae), Log(f"{a.out}/vae.log.jsonl"), make_source(a.data, seed=1000 + rank)
    t0 = time.time()
    for step in range(1, a.steps + 1):
        frac = max(step / a.steps, (time.time() - t0) / 60 / a.minutes if a.minutes else 0)
        opt.scale_lr(cosine_lr(max(min(step, 50), int(frac * a.steps)), a.steps, 1.0, warmup=50))
        x = src.video(a.batch).to(dev)
        if step % 4 == 0:                      # still images share the codec
            x = x[:, :, :1]
        with torch.autocast(dev.type, torch.bfloat16):
            y, mu, logvar = net(x)
        mu, logvar = mu.float(), logvar.float()
        rec = recon_loss(y.float(), x)
        kl = 0.5 * (mu ** 2 + logvar.exp() - 1 - logvar).sum(1).mean()
        opt.zero_grad(set_to_none=True)
        (rec + a.kl * kl).backward()
        torch.nn.utils.clip_grad_norm_(vae.parameters(), 1.0)
        opt.step()
        ema.update(vae, step)
        if rank == 0:
            log(step, rec=rec, kl=kl)
        if frac >= 1:
            break
    if rank == 0:
        vae.load_state_dict(ema.shadow)
        vae.eval()
        with torch.no_grad():                  # latent statistics, so diffusion sees unit variance per channel
            mus = torch.cat([vae.moments(src.video(8).to(dev))[0] for _ in range(24)])
            vae.mean.copy_(mus.mean((0, 2, 3, 4), keepdim=True))
            vae.std.copy_(mus.std((0, 2, 3, 4), keepdim=True).clamp(min=1e-3))
            x = src.video(32).to(dev)
            mse = (vae.decode(vae.encode(x)) - x).pow(2).mean((1, 2, 3, 4)) / 4
            print("reconstruction PSNR %.2f dB" % (-10 * torch.log10(mse)).mean())
        save_file(vae.state_dict(), f"{a.out}/vae.safetensors")


if __name__ == "__main__":
    main()
