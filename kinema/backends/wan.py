"""Wan 2.2 TI2V-5B (Apache-2.0) and checkpoints distilled from it, text- or image-to-video.

The three networks are loaded one after another and freed in between, so peak memory is the largest one
(about 11 GB in bf16) rather than the sum. The sampler is written out here instead of calling the diffusers
pipeline because few-step DMD checkpoints need a re-noising loop that the stock pipeline does not have.
"""
import gc
import json
import os
import threading
from pathlib import Path

import numpy as np

from ..media import load_image, write_video
from .base import Caps, Engine, EngineError

NEGATIVE = ("Bright tones, overexposed, static, blurred details, subtitles, paintings, still image, overall gray, worst quality, "
            "low quality, JPEG artifacts, ugly, deformed, disfigured, extra fingers, poorly drawn hands, poorly drawn faces, "
            "fused fingers, messy background, three legs, walking backwards")
SIZES = {"720p": 1280 * 704, "480p": 832 * 480, "240p": 416 * 240}
RATIO = {"16:9": 16 / 9, "9:16": 9 / 16, "1:1": 1.0, "4:3": 4 / 3, "3:4": 3 / 4}
DMD_STEPS = (1000, 757, 522)     # published schedule of FastWan2.2-TI2V-5B


def dims(resolution, aspect):
    area, r = SIZES[resolution], RATIO[aspect]
    return round((area * r) ** 0.5 / 32) * 32, round((area / r) ** 0.5 / 32) * 32


class Wan(Engine):
    id = "wan"

    def __init__(self, path, device=None, lora=None):
        self.path = Path(path) if path else None
        self.device, self.lora, self._lock = device, lora or None, threading.Lock()
        self.caps = Caps("Wan 2.2 5B (open weights)", "open", (0.5, 5.05), tuple(SIZES), tuple(RATIO), first_frame=True,
                         note="Runs on your own GPU: 24 GB is enough at 720p. No sound. Trained for 720p; smaller sizes look softer.")

    def ready(self):
        if not self.path or not (self.path / "transformer").is_dir():
            return "Set KINEMA_WAN to a Wan 2.2 TI2V-5B diffusers folder (see README)."
        try:
            import diffusers, transformers  # noqa: F401
        except ImportError:
            return 'Install the open-weights extra: pip install -e ".[wan]"'
        return ""

    @property
    def distilled(self):
        return "DMD" in json.loads((self.path / "model_index.json").read_text())["_class_name"]

    def _dev(self):
        import torch
        return torch.device(self.device or ("cuda" if torch.cuda.is_available() else "cpu"))

    def _encode(self, texts, dev):
        import torch
        from transformers import AutoTokenizer, UMT5EncoderModel
        tok = AutoTokenizer.from_pretrained(self.path / "tokenizer")
        enc = UMT5EncoderModel.from_pretrained(self.path / "text_encoder", dtype=torch.bfloat16, low_cpu_mem_usage=True).to(dev).eval()
        out = []
        for t in texts:
            b = tok([" ".join(t.split())], padding="max_length", truncation=True, max_length=512, return_attention_mask=True, return_tensors="pt").to(dev)
            h = enc(b.input_ids, b.attention_mask).last_hidden_state
            out.append((h * b.attention_mask[..., None]).to(torch.bfloat16))     # Wan zeroes the padding
        return out

    def generate(self, r, out, progress=lambda f: None, steps=30, guidance=5.0, fps=24):
        import torch
        self.check(r)
        if self.ready():
            raise EngineError(self.ready())
        with self._lock, torch.inference_mode():
            return self._generate(torch, r, out, progress, steps, guidance, fps)

    def _generate(self, torch, r, out, progress, steps, guidance, fps):
        from diffusers import AutoencoderKLWan, UniPCMultistepScheduler, WanTransformer3DModel
        dev, dt = self._dev(), torch.bfloat16

        def free():
            gc.collect()
            if dev.type == "cuda":
                torch.cuda.empty_cache()

        w, h = dims(r.resolution, r.aspect)
        frames = max(1, round(r.seconds * fps / 4)) * 4 + 1
        emb = self._encode([r.prompt] if self.distilled else [r.prompt, NEGATIVE], dev)
        free()
        progress(0.08)

        load_vae = lambda: AutoencoderKLWan.from_pretrained(self.path / "vae", torch_dtype=dt).to(dev).eval()
        vae = load_vae()
        c, sp = vae.config, vae.config.scale_factor_spatial
        mean = torch.tensor(c.latents_mean).view(1, -1, 1, 1, 1).to(dev)
        std = torch.tensor(c.latents_std).view(1, -1, 1, 1, 1).to(dev)
        shape = (1, c.z_dim, (frames - 1) // c.scale_factor_temporal + 1, h // sp, w // sp)
        gen = torch.Generator().manual_seed(int(r.seed))
        noise = lambda: torch.randn(shape, generator=gen).to(dev)
        x, keep, first = noise(), torch.zeros(1, 1, *shape[2:], device=dev), None
        if r.first_frame:
            im = torch.from_numpy(load_image(r.first_frame, (w, h)).copy()).permute(2, 0, 1)[None, :, None].float() / 127.5 - 1
            first = (vae.encode(im.to(dev, dt)).latent_dist.mode().float() - mean) / std
            keep[:, :, 0] = 1
        del vae
        free()

        net = WanTransformer3DModel.from_pretrained(self.path / "transformer", torch_dtype=dt, low_cpu_mem_usage=True).to(dev).eval()
        if self.lora:
            net.load_lora_adapter(str(self.lora), prefix=None, weight_name="pytorch_lora_weights.safetensors")
        pin = (lambda z: z * (1 - keep) + first * keep) if first is not None else (lambda z: z)
        ph, pw = net.config.patch_size[1:]

        def velocity(z, t):
            z = pin(z).to(dt)
            # Wan 2.2 5B takes one timestep per token: known-clean tokens are told t = 0
            ts = ((1 - keep[0, 0, :, ::ph, ::pw]) * t).flatten()[None].expand(1, -1)
            v = net(z, ts, emb[0], return_dict=False)[0].float()
            if not self.distilled and guidance > 1:
                u = net(z, ts, emb[1], return_dict=False)[0].float()
                v = u + guidance * (v - u)
            return v

        if self.distilled:       # DMD: jump to the clean estimate, re-noise to the next level
            for i, t in enumerate(DMD_STEPS):
                s = t / 1000
                x0 = pin(x) - s * velocity(x, t)
                if i + 1 < len(DMD_STEPS):
                    s2 = DMD_STEPS[i + 1] / 1000
                    x = (1 - s2) * x0 + s2 * noise()
                else:
                    x = x0
                progress(0.12 + 0.73 * (i + 1) / len(DMD_STEPS))
        else:
            sch = UniPCMultistepScheduler.from_pretrained(self.path / "scheduler")
            sch.set_timesteps(steps, device=dev)
            for i, t in enumerate(sch.timesteps):
                x = sch.step(velocity(x, float(t)), t, x, return_dict=False)[0]
                progress(0.12 + 0.73 * (i + 1) / steps)
        x = pin(x)
        del net
        free()

        vae = load_vae()
        vae.enable_tiling()
        v = vae.decode((x * std + mean).to(dt), return_dict=False)[0].float().clamp(-1, 1)
        v = ((v[0].permute(1, 2, 3, 0) + 1) * 127.5).round().to(torch.uint8).cpu().numpy()
        del vae
        free()
        write_video(out, np.ascontiguousarray(v), fps)
        return dict(engine=self.caps.label, checkpoint=self.path.name, width=w, height=h, frames=frames,
                    steps=len(DMD_STEPS) if self.distilled else steps)


def from_env():
    return Wan(os.environ.get("KINEMA_WAN"), os.environ.get("KINEMA_DEVICE"), os.environ.get("KINEMA_WAN_LORA"))
