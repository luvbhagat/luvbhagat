"""Stage 3: distil guidance and step count into a few-step student.

    python -m kinema.train.distill --ckpt runs/nano --sigmas 4

Trajectory-segment distillation, the family Seedance 1.0 uses (TSCD): the schedule is cut into N segments and
the student learns to jump each segment in one evaluation, matching where the teacher lands after several
guided steps. Guidance is absorbed, so 4 student evaluations replace 48 (24 steps x cond/uncond).
"""
import argparse
import json
import os
import time

import torch

from ..data.source import make_source
from ..model.flow import add_noise, guided_velocity, schedule
from ..model.pipeline import Denoiser, Kinema, frame_shots, save
from .common import EMA, Log, cosine_lr
from .dit import build_cache, condition_mask


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--ckpt", required=True)
    p.add_argument("--data", default="world")
    p.add_argument("--sigmas", type=int, default=4, help="number of student steps")
    p.add_argument("--substeps", type=int, default=3, help="teacher steps per segment")
    p.add_argument("--guidance", type=float, default=4.0)
    p.add_argument("--steps", type=int, default=800)
    p.add_argument("--batch", type=int, default=12)
    p.add_argument("--cache", type=int, default=2048)
    p.add_argument("--lr", type=float, default=2e-4)
    p.add_argument("--minutes", type=float, default=0)
    a = p.parse_args()
    k = Kinema(a.ckpt)
    dev, teacher = k.dev, k.net.requires_grad_(False)
    torch.manual_seed(9)
    src = make_source(a.data, seed=9000)
    data, caps, rcaps = build_cache(k.vae, src, a.cache, dev)
    T, fshot = data["z"].shape[2], frame_shots(data["cut"], src.frames)
    student = Denoiser(k.net.dit.cfg, _text_cfg(k), k.cfg["vocab"]).to(dev)
    student.load_state_dict(teacher.state_dict())
    opt = torch.optim.AdamW(student.parameters(), a.lr, betas=(0.9, 0.99), weight_decay=0.01)
    ema, log, t0 = EMA(student, 0.99), Log(f"{a.ckpt}/distill.log.jsonl", 25), time.time()
    knots = schedule(a.sigmas, k.cfg["shift"], dev)
    ok = data["ref_ok"].nonzero()[:, 0]
    for step in range(1, a.steps + 1):
        frac = max(step / a.steps, (time.time() - t0) / 60 / a.minutes if a.minutes else 0)
        for g in opt.param_groups:
            g["lr"] = cosine_lr(max(min(step, 50) * 4, int(frac * a.steps)) if step < 50 else max(200, int(frac * a.steps)), a.steps + 200, a.lr)
        use_ref = len(ok) > 0 and torch.rand(()) < 0.2
        i = ok[torch.randint(len(ok), (a.batch,))] if use_ref else torch.randint(len(caps), (a.batch,))
        z0, a0 = data["z"][i].float().to(dev), data["a"][i].float().to(dev)
        ids, shot = teacher.tokens([(rcaps if use_ref else caps)[j] for j in i.tolist()])
        mask = condition_mask(a.batch, T).to(dev)
        base = dict(shot=shot.to(dev), frame_shot=fshot[i].to(dev), cond=z0 * mask[:, None, :, None, None], cond_mask=mask)
        con = dict(base, ids=ids.to(dev), refs=data["ref"][i].float().to(dev) if use_ref else None)
        unc = dict(base, ids=torch.zeros_like(ids).to(dev))
        n = int(torch.randint(a.sigmas, ()))                       # one segment per step
        hi, lo = knots[n], knots[n + 1]
        zt, at = add_noise(z0, torch.randn_like(z0), hi.expand(a.batch)), add_noise(a0, torch.randn_like(a0), hi.expand(a.batch))
        with torch.autocast(dev.type, torch.bfloat16):
            z, u = zt, at
            grid = torch.linspace(float(hi), float(lo), a.substeps + 1, device=dev)
            for s, e in zip(grid, grid[1:]):
                dz, da = guided_velocity(teacher, z, u, s, con, unc, a.guidance)
                z, u = z + (e - s) * dz.float(), u + (e - s) * da.float()
            pv, pa = student(zt, at, hi.expand(a.batch), hi.expand(a.batch), **con)
        free = (1 - mask)[:, None, :, None, None]
        tv, ta = (z - zt) / (lo - hi), (u - at) / (lo - hi)        # average velocity over the segment
        lv = ((pv.float() - tv) ** 2 * free).mean()
        la = ((pa.float() - ta) ** 2).mean()
        opt.zero_grad(set_to_none=True)
        (lv + 0.5 * la).backward()
        torch.nn.utils.clip_grad_norm_(student.parameters(), 1.0)
        opt.step()
        ema.update(student, step)
        log(step, video=lv, audio=la)
        if frac >= 1:
            break
    save(f"{a.ckpt}/dit_fast.tmp", ema.shadow)
    os.replace(f"{a.ckpt}/dit_fast.tmp", f"{a.ckpt}/dit_fast.safetensors")
    k.cfg["fast_sigmas"] = [round(float(s), 6) for s in knots]
    with open(f"{a.ckpt}/config.json", "w") as f:
        json.dump(k.cfg, f, indent=1)


def _text_cfg(k):
    from ..model.config import TextConfig, from_dict
    return from_dict(TextConfig, k.cfg["text"])


if __name__ == "__main__":
    main()
