"""Cut chosen takes into one film."""
import tempfile
from pathlib import Path

from ..media import probe, run

SIZES = {"16:9": (16, 9), "9:16": (9, 16), "1:1": (1, 1), "4:3": (4, 3), "3:4": (3, 4), "21:9": (21, 9)}


def frame_size(aspect, short):
    a, b = SIZES[aspect]
    k = short / min(a, b)
    return round(a * k / 2) * 2, round(b * k / 2) * 2


def export(clips, out, aspect="16:9", short=1080, fps=24, fade=0.0, music=None, music_gain=0.35, pixel_art=False):
    """clips: [{path, start, end}]; start / end trim in seconds (end 0 = to the end).

    Resizing is ordinary Lanczos resampling; it does not invent detail.
    """
    if not clips:
        raise ValueError("Nothing to export: pick a take for at least one shot.")
    w, h = frame_size(aspect, short)
    with tempfile.TemporaryDirectory() as d:
        parts, lens = [], []
        for i, c in enumerate(clips):
            info = probe(c["path"])
            s = max(0.0, float(c.get("start") or 0))
            e = min(info["seconds"], float(c.get("end") or 0) or info["seconds"])
            if e - s < 0.2:
                raise ValueError(f"Shot {i + 1} is trimmed to less than 0.2 seconds.")
            n = e - s
            p = Path(d) / f"{i}.mkv"
            vf = (f"trim={s}:{e},setpts=PTS-STARTPTS,fps={fps},scale={w}:{h}:force_original_aspect_ratio=decrease:"
                  f"flags={'neighbor' if pixel_art else 'lanczos'},pad={w}:{h}:-1:-1,setsar=1,format=yuv420p")
            af = f"atrim={s}:{e},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,apad" if info["audio"] else None
            cmd = ["ffmpeg", "-y", "-v", "error", "-i", c["path"]]
            if not af:
                cmd += ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"]
            cmd += ["-filter_complex", f"[0:v]{vf}[v]" + (f";[0:a]{af}[a]" if af else ""), "-map", "[v]", "-map", "[a]" if af else "1:a",
                    "-t", f"{n:.4f}", "-c:v", "libx264", "-crf", 12, "-preset", "fast", "-c:a", "pcm_s16le", p]
            run(cmd)
            parts.append(p)
            lens.append(probe(p)["seconds"])
        fade = min([fade] + [n / 2.5 for n in lens]) if len(parts) > 1 else 0
        cmd, g = ["ffmpeg", "-y", "-v", "error"], []
        for p in parts:
            cmd += ["-i", p]
        if fade > 0.04:
            v, a, t = "0:v", "0:a", lens[0]
            for i in range(1, len(parts)):
                g.append(f"[{v}][{i}:v]xfade=transition=fade:duration={fade:.3f}:offset={t - fade:.3f}[v{i}]")
                g.append(f"[{a}][{i}:a]acrossfade=d={fade:.3f}[a{i}]")
                v, a, t = f"v{i}", f"a{i}", t + lens[i] - fade
        else:
            t = sum(lens)
            g.append("".join(f"[{i}:v][{i}:a]" for i in range(len(parts))) + f"concat=n={len(parts)}:v=1:a=1[vc][ac]")
            v, a = "vc", "ac"
        if music:                       # bed ducks under dialogue and effects
            cmd += ["-stream_loop", -1, "-i", music]
            g.append(f"[{len(parts)}:a]aresample=48000,aformat=channel_layouts=stereo,volume={music_gain},atrim=0:{t:.3f},"
                     f"afade=t=out:st={max(0, t - 1.5):.3f}:d=1.5[m]")
            g.append(f"[{a}]asplit[dry][key]")
            g.append("[m][key]sidechaincompress=threshold=0.05:ratio=6:attack=20:release=400[duck]")
            g.append("[dry][duck]amix=inputs=2:duration=first:normalize=0[mix]")
            a = "mix"
        g.append(f"[{a}]alimiter=limit=0.95[out]")
        cmd += ["-filter_complex", ";".join(g), "-map", f"[{v}]" if v != "0:v" else "0:v", "-map", "[out]", "-c:v", "libx264", "-crf", 16,
                "-preset", "medium", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", out]
        run(cmd)
    return dict(seconds=round(probe(out)["seconds"], 2), width=w, height=h)
