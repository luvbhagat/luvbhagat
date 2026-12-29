"""Turn a folder of raw video into a training set.

    python -m kinema.data.curate raw/ dataset/ [--caption]

split at cuts -> drop static, dark, soft, jittery and too-short clips -> drop near-duplicates -> caption -> clips.jsonl

This is the small-scale form of the pipeline in Seedance 1.0 (sec 2.1) and Wan 2.1 (sec 3). Use footage you have the
rights to. Captions come from `name.txt` next to `name.mp4`, or from Claude with --caption (paid, sends frames to the API).
"""
import argparse
import base64
import io
import json
from pathlib import Path

import numpy as np
from PIL import Image

from ..media import probe, read_video, run
from ..studio.quality import assess

EXT = {".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v"}


def cuts(path, fps=8):
    """Cut times in seconds: a colour-histogram jump that also stands out from its neighbours."""
    v = read_video(path, max_side=96, fps=fps)
    h = np.stack([np.concatenate([np.histogram(f[..., c], 16, (0, 256))[0] for c in range(3)]) for f in v]).astype(np.float32)
    d = np.abs(np.diff(h, axis=0)).sum(1) / (2 * 3 * v.shape[1] * v.shape[2])      # 0 = same colours, 1 = nothing shared
    out = []
    for i, x in enumerate(d):
        near = np.delete(d[max(0, i - 4): i + 5], min(i, 4))
        if x > 0.25 and x > 3 * (np.median(near) if len(near) else 0):
            out.append((i + 1) / fps)
    return out


def fingerprint(path):
    """64-bit difference hash of the first, middle and last frame."""
    v = read_video(path, max_side=64)
    bits = [np.asarray(Image.fromarray(v[i]).convert("L").resize((9, 8), Image.BILINEAR), np.int16) for i in (0, len(v) // 2, -1)]
    return np.concatenate([(b[:, 1:] > b[:, :-1]).ravel() for b in bits])


def caption_with_claude(path):
    import anthropic
    v = read_video(path, max_side=512)
    content = []
    for i in np.linspace(0, len(v) - 1, 5).astype(int):
        b = io.BytesIO()
        Image.fromarray(v[i]).save(b, "JPEG", quality=85)
        content.append(dict(type="image", source=dict(type="base64", media_type="image/jpeg", data=base64.b64encode(b.getvalue()).decode())))
    content.append(dict(type="text", text=(
        "These are five frames, in order, from one video clip. Write the caption a text-to-video model should be trained on: 60 to 120 "
        "words of plain present-tense prose covering subject and appearance, action from start to finish, setting, light, camera move and "
        "visual style. Describe only what the frames show. Reply with the caption alone.")))
    r = anthropic.Anthropic().beta.messages.create(
        model="claude-opus-5-6", max_tokens=4000, messages=[dict(role="user", content=content)], output_config=dict(effort="low"),
        betas=["server-side-fallback-2026-07-01"], fallbacks="default")
    return "".join(b.text for b in r.content if b.type == "text").strip() if r.stop_reason == "end_turn" else ""


def curate(src, dst, min_s=2.0, max_s=10.0, captioner=None, log=print):
    src, dst = Path(src), Path(dst)
    (dst / "clips").mkdir(parents=True, exist_ok=True)
    rows, hashes, dropped = [], [], {}

    def drop(why):
        dropped[why] = dropped.get(why, 0) + 1

    for f in sorted(p for p in src.rglob("*") if p.suffix.lower() in EXT):
        try:
            total, edges = probe(f)["seconds"], cuts(f)
        except (RuntimeError, ValueError, KeyError) as e:
            log(f"skip {f.name}: {e}")
            drop("unreadable")
            continue
        side = f.with_suffix(".txt")
        text = side.read_text().strip() if side.exists() else ""
        marks = [0.0, *edges, total]
        for a, b in zip(marks, marks[1:]):
            a, b = a + (0.13 if a else 0), b - (0.13 if b < total else 0)          # step off the cut itself
            if b - a < min_s:
                drop("too short")
                continue
            k = int(np.ceil((b - a) / max_s))
            for j in range(k):
                s, n = a + j * (b - a) / k, (b - a) / k
                out = dst / "clips" / f"{f.stem}_{len(rows) + sum(dropped.values()):05d}.mp4"
                run(["ffmpeg", "-y", "-v", "error", "-ss", f"{s:.3f}", "-i", f, "-t", f"{n:.3f}", "-map", "0:v:0", "-map", "0:a:0?",
                     "-c:v", "libx264", "-crf", 16, "-preset", "fast", "-pix_fmt", "yuv420p", "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-c:a", "aac", out])
                q = assess(out)
                h = fingerprint(out)
                why = q["flags"][0] if q["flags"] else "duplicate" if any((h != o).sum() <= 12 for o in hashes) else ""
                if why:
                    drop(why)
                    out.unlink()
                    continue
                hashes.append(h)
                i = probe(out)
                rows.append(dict(file=str(out.relative_to(dst)), caption=text or (captioner(out) if captioner else ""),
                                 seconds=round(i["seconds"], 3), width=i["width"], height=i["height"], fps=round(i["fps"], 3),
                                 audio=i["audio"], motion=q["motion"], sharpness=q["sharpness"], source=f.name))
    with open(dst / "clips.jsonl", "w") as o:
        o.writelines(json.dumps(r) + "\n" for r in rows)
    log(f"kept {len(rows)} clips ({sum(not r['caption'] for r in rows)} without a caption), dropped {dropped}")
    return rows


def main():
    p = argparse.ArgumentParser()
    p.add_argument("src")
    p.add_argument("dst")
    p.add_argument("--min-seconds", type=float, default=2)
    p.add_argument("--max-seconds", type=float, default=10)
    p.add_argument("--caption", action="store_true", help="caption uncaptioned clips with Claude (paid)")
    a = p.parse_args()
    curate(a.src, a.dst, a.min_seconds, a.max_seconds, caption_with_claude if a.caption else None)


if __name__ == "__main__":
    main()
