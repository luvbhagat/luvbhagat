"""Training data sources. Both yield the same batch layout, so the trainers do not care which is used."""
import json
import subprocess
from pathlib import Path

import numpy as np
import torch

from . import world


def to_tensor(v):
    """uint8 (B,T,H,W,3) -> float (B,3,T,H,W) in [-1, 1]."""
    return torch.from_numpy(np.ascontiguousarray(v)).permute(0, 4, 1, 2, 3).float() / 127.5 - 1


class WorldSource:
    fps, frames = world.FPS, world.FRAMES

    def __init__(self, seed=0):
        self.rng = np.random.default_rng(seed)

    def clips(self, n):
        return [world.random_clip(self.rng) for _ in range(n)]

    def video(self, n):
        return to_tensor(np.stack([c.video for c in self.clips(n)]))

    def batch(self, n):
        cs = self.clips(n)
        return dict(video=to_tensor(np.stack([c.video for c in cs])),
                    audio=torch.from_numpy(np.stack([c.audio for c in cs])),
                    captions=[[s.caption() for s in c.shots] for c in cs],
                    ref_captions=[[s.caption(by_reference=True) for s in c.shots] for c in cs],
                    refs=to_tensor(np.stack([world.reference_image(c.shots[0])[None] for c in cs])),
                    # a reference describes one subject, so it is only valid if every shot shows that subject
                    ref_ok=torch.tensor([len({(s.color, s.shape, s.size) for s in c.shots}) == 1 for c in cs]),
                    cut=torch.tensor([c.cut for c in cs]))


class FolderSource:
    """Clips listed in <root>/clips.jsonl as {"file", "caption", ...}; see kinema.data.curate."""

    def __init__(self, root, size=(64, 64), frames=17, fps=8, seed=0):
        self.root, self.size, self.frames, self.fps = Path(root), size, frames, fps
        self.rows = [json.loads(l) for l in open(self.root / "clips.jsonl")]
        self.rows = [r for r in self.rows if r.get("caption")]
        if not self.rows:
            raise ValueError(f"{root}/clips.jsonl has no captioned clips")
        self.rng = np.random.default_rng(seed)

    def _load(self, row):
        h, w = self.size
        need = self.frames / self.fps
        start = self.rng.uniform(0, max(0.0, row["seconds"] - need))
        f = str(self.root / row["file"])
        vf = f"fps={self.fps},scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h}"
        raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{start:.3f}", "-i", f, "-vf", vf, "-frames:v", str(self.frames),
                              "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, check=True).stdout
        v = np.frombuffer(raw, np.uint8).reshape(-1, h, w, 3)
        if len(v) < self.frames:
            v = np.concatenate([v, np.repeat(v[-1:], self.frames - len(v), 0)])
        n = self.frames * world.SR // self.fps
        p = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{start:.3f}", "-i", f, "-t", f"{need:.3f}", "-vn", "-ac", "1",
                            "-ar", str(world.SR), "-f", "f32le", "-"], capture_output=True)
        a = np.frombuffer(p.stdout, np.float32)[:n]          # empty when the clip has no audio track
        return v, np.pad(a, (0, n - len(a)))

    def _pick(self, n):
        return [self.rows[i] for i in self.rng.integers(len(self.rows), size=n)]

    def video(self, n):
        return to_tensor(np.stack([self._load(r)[0] for r in self._pick(n)]))

    def batch(self, n):
        rows = self._pick(n)
        va = [self._load(r) for r in rows]
        v = to_tensor(np.stack([x[0] for x in va]))
        caps = [[r["caption"]] for r in rows]
        return dict(video=v, audio=torch.from_numpy(np.stack([x[1] for x in va])), captions=caps, ref_captions=caps,
                    refs=v[:, :, -1:], ref_ok=torch.zeros(n, dtype=torch.bool), cut=torch.full((n,), self.frames))


def make_source(spec, seed=0):
    return WorldSource(seed) if spec == "world" else FolderSource(spec, seed=seed)
