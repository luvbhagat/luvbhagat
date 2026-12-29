from dataclasses import dataclass, field
from pathlib import Path


@dataclass
class Caps:
    """What an engine can actually do. The studio only offers controls that are listed here."""
    label: str
    kind: str                              # "native" | "open" | "hosted"
    durations: tuple                       # (min, max) seconds
    resolutions: tuple
    aspects: tuple
    audio: bool = False
    first_frame: bool = False
    last_frame: bool = False
    references: int = 0
    seed: bool = True
    paid: bool = False
    max_parallel: int = 1
    note: str = ""


@dataclass
class Request:
    prompt: str
    seconds: float = 5
    resolution: str = "720p"
    aspect: str = "16:9"
    seed: int = 0
    audio: bool = True
    first_frame: Path | None = None
    last_frame: Path | None = None
    references: list = field(default_factory=list)


class EngineError(RuntimeError):
    """A failure with a message the person can act on."""


class Engine:
    id: str
    caps: Caps

    def ready(self) -> str:
        """Empty string if usable now, otherwise what is missing."""
        return ""

    def check(self, r: Request):
        c = self.caps
        if not r.prompt.strip():
            raise EngineError("The shot has no prompt.")
        if not c.durations[0] <= r.seconds <= c.durations[1]:
            raise EngineError(f"{c.label} makes {c.durations[0]:g} to {c.durations[1]:g} second clips, not {r.seconds:g}.")
        for name, value, allowed in (("resolution", r.resolution, c.resolutions), ("aspect ratio", r.aspect, c.aspects)):
            if value not in allowed:
                raise EngineError(f"{c.label} does not support {name} {value}. Options: {', '.join(allowed)}.")
        if r.first_frame and not c.first_frame:
            raise EngineError(f"{c.label} cannot start from an image.")
        if r.last_frame and not c.last_frame:
            raise EngineError(f"{c.label} cannot end on an image.")
        if r.last_frame and not r.first_frame:
            raise EngineError("An end frame also needs a start frame.")
        if len(r.references) > c.references:
            raise EngineError(f"{c.label} accepts {c.references} reference images, got {len(r.references)}." if c.references
                              else f"{c.label} does not accept reference images.")
        if r.references and r.first_frame:
            raise EngineError("Use either reference images or a start frame for one shot, not both.")

    def generate(self, r: Request, out: Path, progress=lambda f: None) -> dict:
        """Write an mp4 to `out`; return metadata to store with the take."""
        raise NotImplementedError
