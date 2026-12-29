"""Measure prompt following and audio sync with an analytic oracle (no learned judge).

    python -m kinema.train.evaluate --ckpt runs/nano

The oracle reads colour, shape, motion, camera and impact times straight off the pixels and the waveform.
Its accuracy on ground-truth renders is reported first: that is the ceiling, and the check that the metric works.
"""
import argparse
import json

import numpy as np

from ..data import world as W

PAL = np.array(list(W.COLORS.values()), np.float32)
NAMES = list(W.COLORS)


def segment(v):
    """(T,H,W,3) -> (colour name, per-frame coverage maps)."""
    d = np.linalg.norm(v[..., None, :].astype(np.float32) - PAL, axis=-1)
    near = d.argmin(-1)
    hit = d.min(-1) < 70
    counts = [(hit & (near == i)).sum() for i in range(len(PAL))]
    i = int(np.argmax(counts))
    return NAMES[i], (hit & (near == i))


def track(m):
    n = m.sum((1, 2))
    if (n < 12).any():
        return None
    return np.stack([(m * W.XX).sum((1, 2)) / n, (m * W.YY).sum((1, 2)) / n], 1), n


def classify_motion(p):
    d = p[-1] - p[0]
    ext = p.max(0) - p.min(0)
    if ext.max() < 5:
        return "stays still"
    if ext[0] > 14 and ext[1] > 14:
        return "circles"
    if ext[0] >= ext[1]:
        return "moves right" if d[0] > 0 else "moves left"
    mono = abs(d[1]) / ext[1]
    if mono > 0.92 and np.abs(np.diff(p[:, 1], 2)).max() < 2.2:
        return "moves down" if d[1] > 0 else "moves up"
    return "bounces"


def classify_shape(m, p, n):
    best = {}
    for s in W.SHAPES:
        iou = []
        for i in range(0, len(m), 4):
            r = max(np.linspace(5, 14, 19), key=lambda r: -abs(W.mask(s, W.XX - 32, W.YY - 32, r).sum() - n[i]))
            t = W.mask(s, W.XX - 32, W.YY - 32, r)
            cx, cy = (t * W.XX).sum() / t.sum() - 32, (t * W.YY).sum() / t.sum() - 32
            t = W.mask(s, W.XX - p[i, 0] + cx, W.YY - p[i, 1] + cy, r) > 0.5
            iou.append((t & m[i]).sum() / max((t | m[i]).sum(), 1))
        best[s] = np.mean(iou)
    return max(best, key=best.get)


def classify_camera(v, m):
    """Backdrop drift between consecutive frames from the best integer/half-pixel shift of its column profile."""
    g = v.astype(np.float32).mean(-1)
    keep = ~m
    prof = (g * keep).sum(1) / np.maximum(keep.sum(1), 1)
    prof = prof - prof.mean(1, keepdims=True)
    x = np.arange(W.SIZE)
    best = {}
    for name, s in W.CAMERAS.items():
        dx = s * 14.0 / W.FPS
        e = [np.mean((np.interp(x[4:-4] + dx, x, a) - b[4:-4]) ** 2) for a, b in zip(prof, prof[1:])]
        best[name] = np.mean(e)
    return min(best, key=best.get)


def video_impacts(p):
    y = p[:, 1]
    out = []
    for i in range(1, len(y) - 1):
        if y[i] >= y[i - 1] and y[i] > y[i + 1] and y[i] > y.min() + 0.6 * np.ptp(y):
            a, b, c = y[i - 1], y[i], y[i + 1]
            out.append((i + np.clip(0.5 * (c - a) / max(2 * b - a - c, 1e-3), -0.5, 0.5)) / W.FPS)
    return out


def audio_onsets(w, pitch):
    """Rising edges of energy at the object's pitch."""
    hop, n = 100, 512
    t = np.arange(n) / W.SR
    k = np.exp(-2j * np.pi * pitch * t) * np.hanning(n)
    x = np.pad(w, (n // 2, n // 2))
    e = np.array([abs(np.dot(x[i:i + n], k)) for i in range(0, len(w), hop)])
    if e.max() < 8:
        return []
    r = np.maximum(e[3:] - e[:-3], 0)
    on = [i for i in range(1, len(r) - 1) if r[i] >= r[i - 1] and r[i] > r[i + 1] and r[i] > 0.4 * r.max()]
    keep = []
    for i in on:
        if not keep or i - keep[-1] > 12:
            keep.append(i)
    return [(i + 1.5) * hop / W.SR for i in keep]


def hum_or_siren(w):
    """Loudest of the two bands by RMS. Band energy, not peak height: the siren sweeps, so its peak depends on phase."""
    n = min(len(w), W.SAMPLES)
    s = np.abs(np.fft.rfft(w[:n] * np.hanning(n))) ** 2
    f = np.fft.rfftfreq(n, 1 / W.SR)
    rms = lambda a, b: np.sqrt(2 * s[(f > a) & (f < b)].sum() / (n * np.sum(np.hanning(n) ** 2)))
    low, high = rms(95, 180), rms(1050, 1950)
    if max(low, high) < 0.02:
        return "silence"
    return "a low hum plays" if low > high else "a siren plays"


def score(shot, v, w):
    """Dict of checks for a single-shot clip (or None where the check does not apply)."""
    out = dict(color=False, shape=False, motion=False, camera=False, sync=None, sound=None)
    color, m = segment(v)
    out["color"] = color == shot.color
    tr = track(m)
    if tr is not None:
        p, n = tr
        out["motion"] = classify_motion(p) == shot.motion
        out["shape"] = classify_shape(m, p, n) == shot.shape
        out["camera"] = classify_camera(v, m) == shot.camera
        if shot.motion == "bounces":
            vi, on = video_impacts(p), audio_onsets(w, W.PITCH[shot.shape])
            vi = [t for t in vi if 0.12 < t < 1.9]
            if vi:
                out["sync"] = np.mean([bool(on) and min(abs(t - o) for o in on) < 0.1 for t in vi])
    if shot.motion != "bounces":
        out["sound"] = hum_or_siren(w) == shot.sound
    return out


def summarise(rows):
    keys = rows[0].keys()
    return {k: round(float(np.mean([r[k] for r in rows if r[k] is not None])), 3) for k in keys}


def main():
    import torch
    from ..data.source import to_tensor
    from ..model import audio as A
    from ..model.pipeline import Kinema
    ap = argparse.ArgumentParser()
    ap.add_argument("--ckpt", required=True)
    ap.add_argument("--n", type=int, default=64)
    ap.add_argument("--steps", type=int, default=24)
    ap.add_argument("--guidance", type=float, default=4.0)
    ap.add_argument("--av-guidance", type=float, default=0.0)
    ap.add_argument("--fast", action="store_true")
    ap.add_argument("--modes", default="codec,text,first,reference,multishot")
    ap.add_argument("--out")
    a = ap.parse_args()
    k = Kinema(a.ckpt)
    rng = np.random.default_rng(777)
    clips = [W.render([W.random_shot(rng)], rng) for _ in range(a.n)]
    modes, res = a.modes.split(","), {}
    if "codec" in modes:
        res["oracle on ground truth"] = summarise([score(c.shots[0], c.video, c.audio) for c in clips])
        with torch.no_grad():
            x = to_tensor(np.stack([c.video for c in clips]))
            y = ((k.vae.decode(k.vae.encode(x.to(k.dev))).cpu() + 1) * 127.5).permute(0, 2, 3, 4, 1).numpy()
            w = A.decode(A.encode(torch.from_numpy(np.stack([c.audio for c in clips])))).numpy()
        res["after VAE + mel round trip"] = summarise([score(c.shots[0], v, u) for c, v, u in zip(clips, y, w)])
    gen = dict(steps=a.steps, guidance=a.guidance, av_guidance=a.av_guidance, fast=a.fast)

    def batched(ps, **kw):
        vs, ws = [], []
        for i in range(0, len(ps), 32):
            v, w = k.generate(ps[i:i + 32], seeds=list(range(i, i + len(ps[i:i + 32]))), **gen, **kw)
            vs.append(v), ws.append(w)
        return np.concatenate(vs), np.concatenate(ws)

    if "text" in modes:
        v, w = batched([[c.shots[0].caption()] for c in clips])
        res["text to video+audio"] = summarise([score(c.shots[0], x, y) for c, x, y in zip(clips, v, w)])
    if "first" in modes:
        rows, err = [], []
        for i, c in enumerate(clips[:16]):
            v, w = k.generate([[c.shots[0].caption()]], seeds=[i], first=c.video[0], **gen)
            rows.append(score(c.shots[0], v[0], w[0]))
            err.append(np.mean((v[0, 0].astype(float) - c.video[0]) ** 2))
        res["first frame to video"] = dict(summarise(rows), first_frame_psnr=round(float(10 * np.log10(255 ** 2 / np.mean(err))), 1))
    if "reference" in modes:
        rows = []
        for i, c in enumerate(clips[:16]):
            v, w = k.generate([[c.shots[0].caption(True)]], seeds=[i], reference=W.reference_image(c.shots[0]), **gen)
            rows.append(score(c.shots[0], v[0], w[0]))
        res["reference to video (prompt never names colour or shape)"] = summarise(rows)
    if "multishot" in modes:
        rows, pairs = [], [(W.random_shot(rng), W.random_shot(rng)) for _ in range(32)]
        v, _ = batched([[x.caption(), y.caption()] for x, y in pairs])
        for (x, y), f in zip(pairs, v):
            rows.append(dict(shot1_color=segment(f[:9])[0] == x.color, shot2_color=segment(f[9:])[0] == y.color))
        res["two-shot"] = summarise(rows)
    print(json.dumps(res, indent=1))
    if a.out:
        with open(a.out, "w") as f:
            json.dump(dict(settings=dict(sampler="distilled, %d steps, no guidance" % (len(k.fast) - 1) if a.fast else gen, n=a.n), results=res), f, indent=1)


if __name__ == "__main__":
    main()
