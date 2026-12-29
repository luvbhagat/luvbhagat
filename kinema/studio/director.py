"""Turn a brief into a shot list.

Seedance, Wan and Kling are all trained on dense captions, so a one-line idea has to be expanded into that style
before it reaches the model; Seedance 1.0 (sec 2.4) fine-tunes a 14B LLM for exactly this step. Claude does it
here when credentials exist, and a small rule-based planner keeps the studio usable without any.
"""
import re
from typing import Literal

from pydantic import BaseModel

from ..data import world as W

MODEL = "claude-opus-5-6"


class Character(BaseModel):
    name: str
    look: str


class PlannedShot(BaseModel):
    title: str
    prompt: str
    camera: str
    sound: str
    seconds: int
    link: Literal["cut", "continue"]


class Plan(BaseModel):
    title: str
    style: str
    characters: list[Character]
    shots: list[PlannedShot]


SYSTEM = """You are the director and prompt writer of a video studio. Turn the brief into a shot list that a video diffusion model can execute.

Each shot is generated on its own by a model that cannot see the other shots or this conversation. So:
- `prompt` is a dense visual caption of 60 to 120 words in plain present-tense prose. Order it as subject and appearance, action from start to finish, setting, light, then lens and mood. Describe only what is visible. One clear action per shot; the action has to fit in the shot's length.
- When a character appears, repeat the full wording of their `look` inside the prompt. Names mean nothing to the model.
- Put the overall look (medium, palette, grain, era) in `style`. It is appended to every prompt, so do not repeat it.
- `camera` is one move: for example "slow push-in", "handheld follow from behind", "static wide". 
- `sound` lists what is heard: ambience, effects tied to visible events, and any spoken line in quotation marks with who says it and how.
- `link` is "continue" only when the shot should start on the exact last frame of the previous one (same place, unbroken action). Otherwise "cut". The first shot is "cut".
- No on-screen text unless the brief asks for it."""


def have_claude():
    try:
        import anthropic
        c = anthropic.Anthropic()
        return bool(c.api_key or c.auth_token or getattr(c, "credentials", None))
    except Exception:       # package missing, or no credentials to resolve
        return False


def plan_with_claude(brief, seconds, shots, lo, hi):
    import anthropic
    ask = (f"Brief:\n{brief}\n\nTotal length: about {seconds} seconds in {shots} shots. "
           f"Each shot must last between {lo:g} and {hi:g} whole seconds.")
    try:
        r = anthropic.Anthropic().beta.messages.parse(
            model=MODEL, max_tokens=16000, system=SYSTEM, messages=[{"role": "user", "content": ask}],
            thinking={"type": "adaptive"}, output_config={"effort": "medium"},
            betas=["server-side-fallback-2026-07-01"], fallbacks="default", output_format=Plan)
    except anthropic.AuthenticationError as e:
        raise RuntimeError("Claude rejected the credentials. Check ANTHROPIC_API_KEY.") from e
    except anthropic.RateLimitError as e:
        raise RuntimeError("Claude is rate limiting this key. Try again shortly.") from e
    except anthropic.APIStatusError as e:
        raise RuntimeError(f"Claude returned an error ({e.status_code}): {e.message}") from e
    except anthropic.APIConnectionError as e:
        raise RuntimeError("Could not reach the Claude API.") from e
    except ValueError as e:                      # includes pydantic.ValidationError on cut-off JSON
        raise RuntimeError("Claude's shot list was not valid. Plan again.") from e
    if r.stop_reason != "end_turn" or r.parsed_output is None:
        raise RuntimeError("Claude declined to plan this brief." if r.stop_reason == "refusal" else f"No usable plan ({r.stop_reason}).")
    return r.parsed_output


FRAMINGS = [("Establishing", "slow push-in, wide shot", "The whole setting is visible and the subject is small in frame."),
            ("Subject", "eye-level tracking shot, medium", "The subject fills the middle of the frame and the action begins."),
            ("Detail", "macro close-up, shallow depth of field", "Close on the most telling detail of the subject."),
            ("Turn", "low-angle orbit", "The action reaches its peak."),
            ("Resolve", "slow pull-back", "The action settles and the setting opens up again.")]


def short_title(brief):
    return " ".join(re.split(r"[.!?\n]", brief.strip())[0].split()[:8]).strip(" ,;:") or "Untitled"


def plan_with_rules(brief, seconds, shots, lo, hi):
    """Splits an explicit script (one line or sentence per shot), otherwise covers one idea from several framings."""
    parts = [p.strip(" -*\t") for p in re.split(r"\n+|(?<=[.!?])\s+", brief.strip()) if p.strip(" -*\t")]
    each = int(min(max(round(seconds / shots), lo), hi))
    out = []
    for i in range(shots):
        name, cam, beat = FRAMINGS[i % len(FRAMINGS)]
        if len(parts) >= shots:
            text = parts[i] if i < shots - 1 else " ".join(parts[i:])
        else:
            text = f"{' '.join(parts)} {beat}"
        out.append(PlannedShot(title=name, prompt=text, camera=cam, sound="natural ambience that fits the scene", seconds=each, link="cut"))
    return Plan(title=short_title(brief), characters=[], shots=out,
                style="photorealistic, natural light, cinematic colour, fine film grain")


def plan_for_nano(brief, shots):
    """Map a brief onto the closed vocabulary of the native model."""
    verbs = {"bounc": "bounces", "circl": "circles", "orbit": "circles", "left": "moves left", "right": "moves right",
             "up": "moves up", "ris": "moves up", "down": "moves down", "fall": "moves down", "still": "stays still"}
    whole = brief.lower()
    # one clause per subject: "a blue ring circles, then a green ball bounces" is two. Fragments without a subject
    # ("camera pans left") belong to the subject before them.
    subject = re.compile(rf"\b({'|'.join([*W.COLORS, *W.SHAPES])})")
    clauses = []
    for part in re.split(r"[.,;\n]|\bthen\b|\band\b", whole):
        if subject.search(part) or not clauses:
            clauses.append(part)
        else:
            clauses[-1] += " " + part
    if len(clauses) > 1 and not subject.search(clauses[0]):
        clauses[1] = clauses.pop(0) + " " + clauses[0]

    def find(options, clause, default, share=True):
        for text in (clause, whole) if share else (clause,):     # a place or size named once applies to every shot
            hits = sorted((text.find(k), v) for k, v in options.items() if re.search(rf"\b{re.escape(k)}", text))
            if hits:
                return hits[0][1]
        return default

    same = lambda xs: {x: x for x in xs}
    sounds = {"siren": "a siren plays", "hum": "a low hum plays"}
    out = []
    for i in range(shots):
        c = clauses[i % len(clauses)]
        s = W.Shot(find(same(W.COLORS), c, "red"), find(same(W.SHAPES), c, "ball"),
                   find(verbs, c, ("bounces", "circles", "moves right")[i % 3]), find(same(W.SIZES), c, "large"),
                   find(same(W.BACKDROPS), c, "night"), find(same(W.CAMERAS), c, "static camera", share=False), find(sounds, c, "silence", share=False))
        out.append(PlannedShot(title=f"{s.color} {s.shape}", prompt=s.caption(), camera="", sound="", seconds=2, link="cut"))
    return Plan(title=short_title(brief), style="", characters=[], shots=out)


def make_plan(brief, seconds, shots, engine):
    """-> (Plan, which planner wrote it)."""
    if engine.caps.kind == "native":
        return plan_for_nano(brief, shots), "nano vocabulary"
    lo, hi = max(1, int(engine.caps.durations[0] + 0.99)), int(engine.caps.durations[1])
    if have_claude():
        p, who = plan_with_claude(brief, seconds, shots, lo, hi), "Claude"
    else:
        p, who = plan_with_rules(brief, seconds, shots, lo, hi), "built-in rules (no Claude credentials found)"
    for s in p.shots:
        s.seconds = min(max(s.seconds, lo), hi)
    if p.shots:
        p.shots[0].link = "cut"
    return p, who


def compose(shot, style, audio):
    """The final text sent to an engine."""
    if not (shot["camera"] or shot["sound"] or style):
        return shot["prompt"].strip()
    parts = [shot["prompt"], f"Camera: {shot['camera']}" if shot["camera"] else "", f"Style: {style}" if style else "",
             f"Sound: {shot['sound']}" if audio and shot["sound"] else ""]
    return " ".join(p.strip().rstrip(".") + "." for p in parts if p.strip())
