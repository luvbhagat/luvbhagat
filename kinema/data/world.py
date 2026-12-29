"""A procedural audio-visual world with captions and exact ground truth.

It exists so that the whole method (prompt following, camera control, multi-shot, references, audio sync)
can be trained on a CPU and *measured*: every caption maps to a scene whose colour, motion and impact times
are known. It is a test bench for the architecture, not a substitute for real footage.
"""
from dataclasses import dataclass, field

import numpy as np

SIZE, FRAMES, FPS, SR = 64, 17, 8, 8000
SAMPLES = FRAMES * SR // FPS

COLORS = {"red": (230, 45, 45), "green": (50, 200, 70), "blue": (50, 90, 240), "yellow": (245, 220, 50),
          "purple": (160, 60, 210), "orange": (250, 140, 30), "white": (245, 245, 245), "cyan": (60, 220, 230)}
SHAPES = ["ball", "square", "triangle", "ring"]
MOTIONS = {"moves left": (-1, 0), "moves right": (1, 0), "moves up": (0, -1), "moves down": (0, 1),
           "bounces": None, "circles": None, "stays still": (0, 0)}
SIZES = {"small": 7.0, "large": 12.0}
BACKDROPS = {"night": ((8, 10, 30), (25, 25, 60)), "desert": ((120, 80, 50), (170, 125, 80)),
             "ocean": ((10, 60, 90), (15, 100, 120)), "studio": ((70, 70, 74), (105, 105, 110))}
CAMERAS = {"static camera": 0, "camera pans left": -1, "camera pans right": 1}
SOUNDS = ["silence", "a low hum plays", "a siren plays"]
PITCH = {"ball": 220.0, "square": 330.0, "triangle": 520.0, "ring": 780.0}

VOCAB = sorted({w for s in [*COLORS, *SHAPES, *MOTIONS, *SIZES, *BACKDROPS, *CAMERAS, *SOUNDS,
                            "a at the in shot 1 2 reference object"] for w in s.split()})


@dataclass
class Shot:
    color: str
    shape: str
    motion: str
    size: str = "large"
    backdrop: str = "studio"
    camera: str = "static camera"
    sound: str = "silence"

    def caption(self, by_reference=False):
        who = "the reference object" if by_reference else f"a {self.size} {self.color} {self.shape}"
        return f"{who} {self.motion} in the {self.backdrop}, {self.camera}, {self.sound}"


@dataclass
class Clip:
    video: np.ndarray                      # (T, H, W, 3) uint8
    audio: np.ndarray                      # (samples,) float32
    shots: list
    cut: int                               # first frame of shot 2, FRAMES if single-shot
    impacts: list = field(default_factory=list)   # seconds


def mask(shape, dx, dy, r):
    """Anti-aliased coverage of a shape centred at the origin; dx, dy are pixel offsets."""
    d = np.sqrt(dx ** 2 + dy ** 2)
    if shape == "ball":
        s = d - r
    elif shape == "ring":
        s = np.abs(d - r * 0.78) - r * 0.24
    elif shape == "square":
        s = np.maximum(np.abs(dx), np.abs(dy)) - r * 0.88
    else:
        s = np.maximum(0.866 * np.abs(dx) - 0.5 * dy - r * 0.6, dy - r * 0.7)
    return np.clip(0.5 - s, 0, 1)


YY, XX = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32) + 0.5


def path(shot, t, rng):
    """Object centre for each time in seconds, and the times at which it hits the floor."""
    r, c = SIZES[shot.size], SIZE / 2
    span = t[-1] - t[0] + 1 / FPS
    u = t - t[0]
    impacts = []
    if shot.motion == "bounces":
        x = np.full_like(t, c + rng.uniform(-10, 10))
        floor, top = SIZE - r - 3, r + 8 + rng.uniform(0, 6)
        half = rng.uniform(0.36, 0.5)                    # seconds from apex to floor
        ph = rng.uniform(0, 0.9) * half
        k = (u + ph) / half
        frac = (k % 2)                                   # 0 apex, 1 floor, 2 apex
        y = top + (floor - top) * np.where(frac <= 1, frac ** 2, (2 - frac) ** 2)
        h = half - ph
        while h < span:
            impacts.append(float(t[0] + h))
            h += 2 * half
    elif shot.motion == "circles":
        w, p = 2 * np.pi / rng.uniform(1.6, 2.1), rng.uniform(0, 2 * np.pi)
        x, y = c + 15 * np.cos(w * u + p), c + 15 * np.sin(w * u + p)
    else:
        dx, dy = MOTIONS[shot.motion]
        travel = 30.0 if span > 1.2 else 22.0
        f = u / span - 0.5
        off = rng.uniform(-8, 8, 2)
        x = c + dx * travel * f + (0 if dx else off[0])
        y = c + dy * travel * f + (0 if dy else off[1])
        x, y = np.broadcast_to(x, t.shape), np.broadcast_to(y, t.shape)
    return x, y, impacts


def render_shot(shot, t, rng):
    x, y, impacts = path(shot, t, rng)
    lo, hi = (np.array(v, np.float32) for v in BACKDROPS[shot.backdrop])
    pan, ph = CAMERAS[shot.camera] * 14.0, rng.uniform(0, 16)
    col = np.array(COLORS[shot.color], np.float32)
    out = np.empty((len(t), SIZE, SIZE, 3), np.float32)
    grad = (YY / SIZE)[..., None]
    for i, ti in enumerate(t):
        world_x = XX + pan * (ti - t[0]) + ph            # panning right makes the backdrop slide left
        stripe = np.clip(np.abs((world_x % 16) - 8) - 6.5, 0, 1)[..., None]
        bg = (lo + (hi - lo) * grad) * (1 - 0.45 * stripe)
        m = mask(shot.shape, XX - x[i], YY - y[i], SIZES[shot.size])[..., None]
        out[i] = bg * (1 - m) + col * m
    return out, impacts


def soundtrack(shots, cut, impacts):
    t = np.arange(SAMPLES) / SR
    w = np.zeros(SAMPLES)
    edge = cut / FPS
    for i, s in enumerate(shots):
        on = (t < edge) if i == 0 else (t >= edge)
        if s.sound == "a low hum plays":
            w += on * 0.10 * (np.sin(2 * np.pi * 110 * t) + 0.5 * np.sin(2 * np.pi * 165 * t))
        elif s.sound == "a siren plays":
            w += on * 0.12 * np.sin(2 * np.pi * (1500 * t + 400 / (2 * np.pi * 2) * -np.cos(2 * np.pi * 2 * t)))
    for ti in impacts:
        s = shots[0] if ti < edge else shots[-1]
        d = t - ti
        w += (d >= 0) * 0.7 * np.exp(-np.clip(d, 0, None) * 22) * np.sin(2 * np.pi * PITCH[s.shape] * d)
    return np.clip(w, -1, 1).astype(np.float32)


def random_shot(rng, **fixed):
    pick = lambda d: list(d)[rng.integers(len(d))]
    kw = dict(color=pick(COLORS), shape=pick(SHAPES), size=pick(SIZES), backdrop=pick(BACKDROPS),
              motion=pick(MOTIONS) if rng.random() > 0.15 else "bounces",
              camera=pick(CAMERAS) if rng.random() < 0.6 else "static camera", sound=pick(SOUNDS))
    kw.update(fixed)
    return Shot(**kw)


def render(shots, rng):
    """One shot, or two shots with a hard cut on a latent-frame boundary."""
    t = np.arange(FRAMES) / FPS
    if len(shots) == 1:
        v, imp = render_shot(shots[0], t, rng)
        cut = FRAMES
    else:
        cut = 9
        a, i1 = render_shot(shots[0], t[:cut], rng)
        b, i2 = render_shot(shots[1], t[cut:], rng)
        v, imp = np.concatenate([a, b]), i1 + i2
    return Clip(np.clip(v, 0, 255).astype(np.uint8), soundtrack(shots, cut, imp), shots, cut, imp)


def reference_image(shot):
    """The subject alone on neutral grey, the way a user would supply a reference photo."""
    m = mask(shot.shape, XX - SIZE / 2, YY - SIZE / 2, SIZES[shot.size])[..., None]
    img = 128.0 * (1 - m) + np.array(COLORS[shot.color], np.float32) * m
    return img.astype(np.uint8)


def random_clip(rng, multi=0.25):
    if rng.random() < multi:
        # keep the subject across the cut half of the time: that is the consistency multi-shot video needs
        a = random_shot(rng)
        same = dict(color=a.color, shape=a.shape, size=a.size) if rng.random() < 0.5 else {}
        return render([a, random_shot(rng, **same)], rng)
    return render([random_shot(rng)], rng)
