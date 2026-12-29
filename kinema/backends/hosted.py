"""Seedance 2.5 and Kling 4.5 through fal.ai. Every call spends money on the owner of FAL_KEY."""
import os
import shutil
import urllib.request

from ..media import probe, run
from .base import Caps, Engine, EngineError

ASPECTS = ("16:9", "9:16", "1:1", "4:3", "3:4", "21:9")


class Fal(Engine):
    routes: dict

    def ready(self):
        try:
            import fal_client  # noqa: F401
        except ImportError:
            return 'Install the hosted extra: pip install -e ".[hosted]"'
        return "" if os.environ.get("FAL_KEY") else "Set FAL_KEY (from the fal.ai dashboard) before starting the studio."

    def payload(self, r, upload):
        """-> (endpoint id, arguments). `upload` turns a local file into a URL."""
        raise NotImplementedError

    def generate(self, r, out, progress=lambda f: None):
        self.check(r)
        if self.ready():
            raise EngineError(self.ready())
        import fal_client
        route, args = self.payload(r, lambda p: fal_client.upload_file(p))
        progress(0.05)
        try:
            res = fal_client.subscribe(route, args, on_enqueue=lambda _id: progress(0.1))
        except fal_client.FalClientError as e:
            raise EngineError(f"{self.caps.label} rejected the request: {e}") from e
        with urllib.request.urlopen(res["video"]["url"], timeout=300) as src, open(out, "wb") as f:
            shutil.copyfileobj(src, f)
        if not r.audio and probe(out)["audio"]:        # not every endpoint has a sound switch
            silent = out.with_suffix(".silent.mp4")
            run(["ffmpeg", "-y", "-v", "error", "-i", out, "-an", "-c", "copy", silent])
            silent.replace(out)
        return dict(engine=self.caps.label, endpoint=route, seed=res.get("seed"))


class Seedance(Fal):
    id = "seedance-2.5"
    base = "bytedance/seedance-2.5/us"
    caps = Caps("Seedance 2.5", "hosted", (4, 30), ("480p", "720p", "1080p"), ASPECTS, audio=True, first_frame=True,
                last_frame=True, references=30, seed=False, paid=True, max_parallel=4,
                note="ByteDance's model through fal.ai. Best for reference images and native sound.")

    def payload(self, r, upload):
        a = dict(prompt=r.prompt, resolution=r.resolution, duration=str(round(r.seconds)), generate_audio=r.audio)
        if r.first_frame:            # the clip keeps the image's own aspect ratio
            a["image_url"] = upload(r.first_frame)
            if r.last_frame:
                a["end_image_url"] = upload(r.last_frame)
            return f"{self.base}/image-to-video", a
        a["aspect_ratio"] = r.aspect
        if r.references:
            a["image_urls"] = [upload(p) for p in r.references]
            if "@Image" not in r.prompt:
                a["prompt"] = " ".join(f"@Image{i + 1}" for i in range(len(r.references))) + " " + r.prompt
            return f"{self.base}/reference-to-video", a
        return f"{self.base}/text-to-video", a


class Kling(Fal):
    id = "kling-4.5"
    base = "kling/v4.5-preview"
    caps = Caps("Kling 4.5 Preview", "hosted", (3, 45), ("480p", "1080p"), ASPECTS, audio=True, first_frame=True,
                last_frame=True, seed=False, paid=True, max_parallel=4,
                note="Kuaishou's model through fal.ai. Best for long single takes and complex motion. 480p is a cheaper draft.")

    def payload(self, r, upload):
        a = dict(prompt=r.prompt, resolution=r.resolution, duration=round(r.seconds))
        if r.first_frame:
            a["start_image_url"] = upload(r.first_frame)
            if r.last_frame:
                a["end_image_url"] = upload(r.last_frame)
            return f"{self.base}/image-to-video", a
        return f"{self.base}/text-to-video", dict(a, aspect_ratio=r.aspect)
