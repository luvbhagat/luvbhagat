"""ffmpeg helpers."""
import json
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image


def run(args, **kw):
    p = subprocess.run([str(a) for a in args], capture_output=True, **kw)
    if p.returncode:
        raise RuntimeError(f"{Path(str(args[0])).name} failed: {p.stderr.decode(errors='replace')[-600:]}")
    return p.stdout


def write_video(path, frames, fps, audio=None, sr=8000, scale=1):
    """frames: (T,H,W,3) uint8. `scale` enlarges with nearest-neighbour, for tiny native clips."""
    t, h, w, _ = frames.shape
    vf = [f"scale={w * scale}:{h * scale}:flags=neighbor"] if scale > 1 else []
    vf += ["pad=ceil(iw/2)*2:ceil(ih/2)*2"]
    with tempfile.TemporaryDirectory() as d:
        cmd = ["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-r", fps, "-i", "-"]
        if audio is not None:
            raw = Path(d) / "a.f32"
            raw.write_bytes(np.asarray(audio, np.float32).tobytes())
            cmd += ["-f", "f32le", "-ar", sr, "-ac", 1, "-i", raw, "-c:a", "aac", "-b:a", "160k", "-ar", 44100]
        cmd += ["-vf", ",".join(vf), "-c:v", "libx264", "-crf", 14, "-preset", "medium", "-pix_fmt", "yuv420p",
                "-movflags", "+faststart", path]
        run(cmd, input=np.ascontiguousarray(frames).tobytes())


def probe(path):
    j = json.loads(run(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", path]))
    v = next((s for s in j["streams"] if s["codec_type"] == "video"), None)
    if v is None:
        raise RuntimeError("the file has no video stream")
    a, b = v["avg_frame_rate"].split("/")
    return dict(width=v["width"], height=v["height"], fps=float(a) / max(float(b), 1),
                seconds=float(j["format"]["duration"]), audio=any(s["codec_type"] == "audio" for s in j["streams"]))


def read_video(path, max_side=None, fps=None):
    i = probe(path)
    w, h, vf = i["width"], i["height"], []
    if max_side and max(w, h) > max_side:
        k = max_side / max(w, h)
        w, h = max(2, round(w * k)), max(2, round(h * k))
        vf.append(f"scale={w}:{h}")
    if fps:
        vf.append(f"fps={fps}")
    raw = run(["ffmpeg", "-v", "error", "-i", path, *(["-vf", ",".join(vf)] if vf else []), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"])
    return np.frombuffer(raw, np.uint8).reshape(-1, h, w, 3)


def grab_frame(path, out, last=False):
    """Save the first or the final frame as an image; the final one is what chains one shot into the next."""
    if last:     # -update keeps overwriting, so the last decoded frame wins
        run(["ffmpeg", "-y", "-v", "error", "-sseof", "-1", "-i", path, "-update", 1, "-q:v", 2, out])
    else:
        run(["ffmpeg", "-y", "-v", "error", "-i", path, "-frames:v", 1, "-q:v", 2, out])


def load_image(path, size=None):
    """RGB uint8, centre-cropped to `size` (width, height)."""
    im = Image.open(path).convert("RGB")
    if size:
        w, h = size
        k = max(w / im.width, h / im.height)
        im = im.resize((max(w, round(im.width * k)), max(h, round(im.height * k))), Image.LANCZOS)
        x, y = (im.width - w) // 2, (im.height - h) // 2
        im = im.crop((x, y, x + w, y + h))
    return np.asarray(im)
