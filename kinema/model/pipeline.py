"""Load a trained Kinema checkpoint and generate video with audio."""
import json
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
from safetensors.torch import load_file, save_file

from . import audio as A
from .config import PRESETS, DiTConfig, TextConfig, VAEConfig, from_dict
from .dit import FRAMES_PER_LATENT, KinemaDiT
from .flow import guided_velocity, sample, schedule
from .text import TextEncoder, WordTokenizer
from .vae import VideoVAE


class Denoiser(nn.Module):
    """Text encoder and transformer trained as one module."""

    def __init__(self, dit: DiTConfig, text: TextConfig, vocab):
        super().__init__()
        self.tok = WordTokenizer(vocab, text.max_len)
        self.text = TextEncoder(text, len(self.tok))
        self.dit = KinemaDiT(dit)

    def tokens(self, captions):
        """captions: one list of shot captions per sample -> token ids (B, S*L) and shot index (B, S*L)."""
        s = max(len(c) for c in captions)
        ids = torch.stack([self.tok(c + [""] * (s - len(c))) for c in captions])
        shot = torch.arange(s)[None, :, None].expand(ids.shape)
        return ids, shot

    def encode_text(self, ids, shot):
        b, s, l = ids.shape
        x, m = self.text(ids.flatten(0, 1))
        return x.view(b, s * l, -1), m.view(b, s * l), shot.flatten(1)

    def forward(self, z, a, tv, ta, ids, shot, frame_shot, **kw):
        x, m, sh = self.encode_text(ids, shot)
        return self.dit(z, a, tv, ta, x, m, text_shot=sh, frame_shot=frame_shot, **kw)


def frame_shots(cuts, frames):
    """Pixel-frame index at which shot 2 starts -> shot index of every latent frame."""
    n = (frames - 1) // FRAMES_PER_LATENT + 1
    first = torch.tensor([0] + [FRAMES_PER_LATENT * k - 3 for k in range(1, n)])
    return (first[None] >= cuts[:, None]).long()


class Kinema:
    size, frames, fps = 64, 17, 8

    def __init__(self, root, device=None):
        root = Path(root)
        self.dev = torch.device(device or ("cuda" if torch.cuda.is_available() else "cpu"))
        self.cfg = c = json.loads((root / "config.json").read_text())
        self.vae = VideoVAE(from_dict(VAEConfig, c["vae"]))
        self.vae.load_state_dict(load_file(root / "vae.safetensors"))
        self.net = Denoiser(from_dict(DiTConfig, c["dit"]), from_dict(TextConfig, c["text"]), c["vocab"])
        self.net.load_state_dict(load_file(root / "dit.safetensors"))
        self.fast = c.get("fast_sigmas")       # set by kinema.train.distill
        if (root / "dit_fast.safetensors").exists():
            self.net_fast = Denoiser(from_dict(DiTConfig, c["dit"]), from_dict(TextConfig, c["text"]), c["vocab"])
            self.net_fast.load_state_dict(load_file(root / "dit_fast.safetensors"))
            self.net_fast.to(self.dev).eval()
        else:
            self.net_fast = None
        self.vae.to(self.dev).eval()
        self.net.to(self.dev).eval()

    def unknown_words(self, captions):
        return sorted({w for c in captions for w in self.net.tok.unknown(c)})

    def _latent(self, img):
        """(T, H, W, 3) uint8 -> latents (1, C, 1 + (T-1)/4, h, w)."""
        v = torch.from_numpy(np.ascontiguousarray(img)).permute(3, 0, 1, 2)[None].float() / 127.5 - 1
        return self.vae.encode(v.to(self.dev))

    @torch.no_grad()
    def generate(self, prompts, seeds=None, first=None, last=None, extend=None, reference=None, steps=24,
                 guidance=4.0, av_guidance=0.0, fast=False, solver="euler", callback=None):
        """prompts: list of samples, each a list of one or two shot captions.

        first / last: (H, W, 3) uint8 frames; extend: (1 + 4k, H, W, 3) clip whose content the result continues;
        reference: (H, W, 3) subject image. All apply to every sample in the batch.
        Returns uint8 video (B, T, H, W, 3) and float audio (B, samples).
        """
        if fast and self.net_fast is None:
            raise ValueError("this checkpoint has no distilled weights; run kinema.train.distill")
        net = self.net_fast if fast else self.net
        b, c = len(prompts), self.vae.cfg.z_dim
        t, h = (self.frames - 1) // 4 + 1, self.size // self.vae.cfg.spatial
        n = int(self.frames * A.TOKENS_PER_SECOND / self.fps)
        seeds = seeds or list(range(b))
        gens = [torch.Generator().manual_seed(int(s)) for s in seeds]
        z = torch.stack([torch.randn(c, t, h, h, generator=g) for g in gens]).to(self.dev)
        a = torch.stack([torch.randn(n, A.CHANNELS, generator=g) for g in gens]).to(self.dev)

        cond, mask = torch.zeros_like(z), torch.zeros(b, t, device=self.dev)
        if extend is not None:
            k = self._latent(extend)[:, :, : t - 1]
            cond[:, :, : k.shape[2]], mask[:, : k.shape[2]] = k, 1
        if first is not None:
            cond[:, :, :1], mask[:, 0] = self._latent(first[None]), 1
        if last is not None:
            # a latent frame covers 4 pixel frames, so the closing latent comes from a clip that holds on `last`
            cond[:, :, -1:], mask[:, -1] = self._latent(np.repeat(last[None], self.frames, 0))[:, :, -1:], 1
        ids, shot = net.tokens(prompts)
        two = torch.tensor([len(p) > 1 for p in prompts])
        fs = frame_shots(torch.where(two, 9, self.frames), self.frames).to(self.dev)
        refs = None if reference is None else self._latent(reference[None]).expand(b, -1, -1, -1, -1)
        base = dict(shot=shot.to(self.dev), frame_shot=fs, cond=cond, cond_mask=mask, refs=refs)
        con = dict(base, ids=ids.to(self.dev))
        unc = dict(base, ids=torch.zeros_like(ids).to(self.dev), refs=None)
        if fast:
            sig, guidance, av_guidance, solver = torch.tensor(self.fast, device=self.dev), 1.0, 0.0, "euler"
        else:
            sig = schedule(steps, self.cfg["shift"], self.dev)
        with torch.autocast(self.dev.type, torch.bfloat16):
            vel = lambda z, a, s: guided_velocity(net, z, a, s, con, unc, guidance, av_guidance)
            z, a = sample(vel, z, a, sig, solver, callback)
        m = mask[:, None, :, None, None]
        z = z.float() * (1 - m) + cond * m
        v = ((self.vae.decode(z) + 1) * 127.5).round().clamp(0, 255).to(torch.uint8)
        return v.permute(0, 2, 3, 4, 1).cpu().numpy(), A.decode(a.float().cpu()).numpy()


def write_config(root, preset, vocab, shift, **extra):
    p = PRESETS[preset]
    cfg = dict(preset=preset, vae=vars(p["vae"]), dit=vars(p["dit"]), text=vars(p["text"]), vocab=vocab, shift=shift, **extra)
    (Path(root) / "config.json").write_text(json.dumps(cfg, indent=1))


def save(path, module):
    save_file({k: v.contiguous() for k, v in module.items()}, str(path))
