"""Cheap defect checks on finished takes.

These catch broken output (black, frozen, flickering, soft). They are not a taste model: the published systems use
learned reward models for aesthetics and motion, and the person looking at the takes does that job here.
"""
import numpy as np

from ..media import read_video


def assess(path):
    v = read_video(path, max_side=256).astype(np.float32)
    g = v @ np.array([0.299, 0.587, 0.114], np.float32)
    if len(g) < 3:
        return dict(score=0.0, flags=["too short"])
    d = np.abs(np.diff(g, axis=0)).mean((1, 2))
    lum = g.mean((1, 2))
    jerk = np.abs(np.diff(lum, 2)).mean()                   # brightness that jitters rather than drifts
    lap = (-4 * g[:, 1:-1, 1:-1] + g[:, :-2, 1:-1] + g[:, 2:, 1:-1] + g[:, 1:-1, :-2] + g[:, 1:-1, 2:])
    sharp = float(lap.std())
    still = float((d < 0.15).mean())
    cuts = int(((d > 6 * np.median(d) + 12)).sum())
    flags = []
    if lum.mean() < 8 or g.std((1, 2)).mean() < 4:
        flags.append("nearly blank")
    if still > 0.8:
        flags.append("almost no motion")
    if jerk > 2.5 and not cuts:
        flags.append("flicker")
    if sharp < 3.0:
        flags.append("soft")
    score = 1.0 - 0.5 * ("nearly blank" in flags) - 0.25 * ("almost no motion" in flags) - 0.2 * ("flicker" in flags) - 0.1 * ("soft" in flags)
    return dict(score=round(max(score, 0.0), 2), flags=flags, motion=round(float(d.mean()), 2), sharpness=round(sharp, 2),
                flicker=round(float(jerk), 2), cuts=cuts)
