import threading
from pathlib import Path

from ..media import load_image, write_video
from .base import Caps, Engine, EngineError


class Native(Engine):
    """The model trained by this repository."""
    id = "kinema"

    def __init__(self, ckpt):
        self.ckpt, self._m, self._lock = Path(ckpt), None, threading.Lock()
        self.caps = Caps("Kinema nano", "native", (2, 2.2), ("64p",), ("1:1",), audio=True, first_frame=True, last_frame=True,
                         references=1, note="Trained from scratch in this repo on a synthetic world: coloured shapes, 64x64, "
                                            "2 seconds, 44-word vocabulary. A working proof of the architecture, not a photoreal engine.")

    def ready(self):
        return "" if (self.ckpt / "dit.safetensors").exists() else f"No trained checkpoint in {self.ckpt}."

    def model(self):
        with self._lock:
            if self._m is None:
                from ..model.pipeline import Kinema
                self._m = Kinema(self.ckpt)
            return self._m

    def generate(self, r, out, progress=lambda f: None):
        self.check(r)
        m = self.model()
        shots = [s.strip() for s in r.prompt.split("|") if s.strip()][:2]
        unknown = m.unknown_words(shots)
        known = sum(len(m.net.tok.words(s)) for s in shots) - len(unknown)
        if known < 3:
            raise EngineError("Kinema nano only knows its 44-word world. Try: a large red ball bounces in the night, static camera, silence")
        img = lambda p: load_image(p, (m.size, m.size)) if p else None
        v, a = m.generate([shots], seeds=[r.seed], first=img(r.first_frame), last=img(r.last_frame),
                          reference=img(r.references[0]) if r.references else None, fast=m.net_fast is not None,
                          callback=lambda i, n: progress(i / n))
        write_video(out, v[0], m.fps, a[0] if r.audio else None, scale=8)
        return dict(engine=self.caps.label, ignored_words=unknown)
