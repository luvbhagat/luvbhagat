"""The studio server.   python -m kinema.studio.app   ->  http://127.0.0.1:8420"""
import argparse
import logging
import os
import random
import re
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import FastAPI, HTTPException, Request as HttpRequest, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image
from pydantic import BaseModel, Field

from ..backends import engines as default_engines
from ..backends.base import EngineError, Request
from ..media import grab_frame, probe
from . import director
from .db import DB, new_id
from .export import export
from .quality import assess

log = logging.getLogger("kinema")
HERE = Path(__file__).parent
ID = re.compile(r"^[0-9a-f]{12}$")
ASSET = re.compile(r"^[0-9a-f]{12}\.(png|mp3|wav|m4a|ogg)$")
MAX_UPLOAD = 60 * 1024 * 1024


class NewProject(BaseModel):
    name: str = Field("Untitled", max_length=200)
    engine: str | None = None
    aspect: str = "16:9"


class ProjectPatch(BaseModel):
    name: str | None = Field(None, max_length=200)
    style: str | None = Field(None, max_length=4000)
    aspect: str | None = None
    engine: str | None = None
    music: str | None = None


class PlanIn(BaseModel):
    brief: str = Field(min_length=3, max_length=20000)
    seconds: int = Field(20, ge=1, le=600)
    shots: int = Field(4, ge=1, le=24)


class ShotPatch(BaseModel):
    title: str | None = Field(None, max_length=200)
    prompt: str | None = Field(None, max_length=16000)
    camera: str | None = Field(None, max_length=500)
    sound: str | None = Field(None, max_length=2000)
    link: str | None = None
    engine: str | None = None
    seconds: float | None = Field(None, gt=0, le=60)
    resolution: str | None = None
    audio: bool | None = None
    first_frame: str | None = None
    last_frame: str | None = None
    refs: list[str] | None = Field(None, max_length=30)
    take: str | None = None
    trim_start: float | None = Field(None, ge=0)
    trim_end: float | None = Field(None, ge=0)


class GenIn(BaseModel):
    count: int = Field(1, ge=1, le=8)
    seed: int | None = Field(None, ge=0, lt=2 ** 31)
    confirm_paid: bool = False


class Order(BaseModel):
    ids: list[str]


class ExportIn(BaseModel):
    short_side: int = Field(1080, ge=240, le=2160)
    fade: float = Field(0, ge=0, le=2)
    music_gain: float = Field(0.35, ge=0, le=1)


def create_app(data="studio-data", engines=None):
    data = Path(data)
    for d in ("takes", "assets", "exports"):
        (data / d).mkdir(parents=True, exist_ok=True)
    db = DB(data / "studio.db")
    engines = engines or default_engines()
    pools = {k: ThreadPoolExecutor(e.caps.max_parallel, thread_name_prefix=k) for k, e in engines.items()}
    exporter = ThreadPoolExecutor(1)
    app = FastAPI(title="Kinema Studio", docs_url=None, redoc_url=None)
    app.state.db, app.state.engines = db, engines

    @app.middleware("http")
    async def same_origin(req: HttpRequest, call_next):
        """The server is local and unauthenticated, so refuse writes that another website asks the browser to make."""
        origin = req.headers.get("origin")
        if req.method not in ("GET", "HEAD") and origin and urlsplit(origin).netloc != req.headers.get("host"):
            return JSONResponse({"detail": "Cross-origin request refused."}, 403)
        return await call_next(req)

    @app.exception_handler(EngineError)
    async def engine_error(_, e):
        return JSONResponse({"detail": str(e)}, 400)

    def need(table, id):
        row = db.get(table, id) if ID.match(id) else None
        if not row:
            raise HTTPException(404, f"No such {table[:-1]}.")
        return row

    def asset(name):
        if not name:
            return None
        if not ASSET.match(name) or not (data / "assets" / name).exists():
            raise HTTPException(400, "Unknown asset.")
        return data / "assets" / name

    def engine(id):
        if id not in engines:
            raise HTTPException(400, "Unknown engine.")
        return engines[id]

    def first_ready():
        return next((k for k, e in engines.items() if not e.ready()), next(iter(engines)))

    def fit(e, row):
        """Bring a shot's settings inside what an engine supports."""
        c = e.caps
        lo, hi = c.durations
        out = dict(engine=e.id, seconds=min(max(row.get("seconds") or 5, lo), hi))
        if row.get("resolution") not in c.resolutions:
            out["resolution"] = "720p" if "720p" in c.resolutions else c.resolutions[-1]
        return out

    def view(p):
        shots = db.q("select * from shots where project=? order by idx", p["id"])
        for s in shots:
            s["takes"] = db.q("select id,status,progress,engine,seed,error,quality,meta,created,seconds from takes where shot=? order by created", s["id"])
        return dict(p, shots=shots, exports=db.q("select * from exports where project=? order by created desc limit 5", p["id"]))

    @app.get("/api/engines")
    def list_engines():
        return dict(planner="Claude" if director.have_claude() else "rules",
                    engines=[dict(vars(e.caps), id=k, missing=e.ready()) for k, e in engines.items()])

    @app.get("/api/projects")
    def projects():
        return db.q("select id,name,created from projects order by created desc")

    @app.post("/api/projects")
    def new_project(b: NewProject):
        e = engine(b.engine or first_ready())
        aspect = b.aspect if b.aspect in e.caps.aspects else e.caps.aspects[0]
        id = db.insert("projects", name=b.name, engine=e.id, aspect=aspect)
        db.insert("shots", project=id, idx=0, title="Shot 1", **fit(e, {}))
        return view(db.get("projects", id))

    @app.get("/api/projects/{id}")
    def project(id: str):
        return view(need("projects", id))

    @app.patch("/api/projects/{id}")
    def patch_project(id: str, b: ProjectPatch):
        p, kv = need("projects", id), b.model_dump(exclude_unset=True)
        if kv.get("music"):
            asset(kv["music"])
        e = engine(kv.get("engine") or p["engine"])
        if "engine" in kv:                      # the project engine applies to every shot
            for s in db.q("select * from shots where project=?", id):
                db.update("shots", s["id"], **fit(e, s))
        if kv.get("aspect", p["aspect"]) not in e.caps.aspects:
            if "aspect" in kv:
                raise HTTPException(400, f"{e.caps.label} does not support {kv['aspect']}.")
            kv["aspect"] = e.caps.aspects[0]
        db.update("projects", id, **kv)
        return project(id)

    @app.delete("/api/projects/{id}")
    def delete_project(id: str):
        need("projects", id)
        for t in db.q("select t.id from takes t join shots s on s.id=t.shot where s.project=?", id):
            _unlink(t["id"])
        db.delete("projects", id)
        return {"ok": True}

    def _unlink(take):
        for ext in ("mp4", "jpg"):
            (data / "takes" / f"{take}.{ext}").unlink(missing_ok=True)

    @app.post("/api/projects/{id}/plan")
    def plan(id: str, b: PlanIn):
        p = need("projects", id)
        e = engine(p["engine"])
        try:
            pl, who = director.make_plan(b.brief, b.seconds, b.shots, e)
        except RuntimeError as x:
            raise HTTPException(502, str(x)) from x
        # keep shots that already have takes; replace untouched ones
        for s in db.q("select id from shots where project=? and id not in (select shot from takes)", id):
            db.delete("shots", s["id"])
        n = len(db.q("select id from shots where project=?", id))
        for i, s in enumerate(pl.shots):
            db.insert("shots", project=id, idx=n + i, title=s.title, prompt=s.prompt, camera=s.camera, sound=s.sound, link=s.link,
                      **fit(e, dict(seconds=s.seconds)))
        db.update("projects", id, brief=b.brief, planner=who, style=pl.style, **({"name": pl.title} if p["name"] == "Untitled" else {}))
        return project(id)

    @app.post("/api/projects/{id}/shots")
    def add_shot(id: str):
        p = need("projects", id)
        n = len(db.q("select id from shots where project=?", id))
        db.insert("shots", project=id, idx=n, title=f"Shot {n + 1}", **fit(engine(p["engine"]), {}))
        return project(id)

    @app.put("/api/projects/{id}/order")
    def order(id: str, b: Order):
        need("projects", id)
        if sorted(b.ids) != sorted(s["id"] for s in db.q("select id from shots where project=?", id)):
            raise HTTPException(409, "The shot list changed. Reload and try again.")
        for i, s in enumerate(b.ids):
            db.update("shots", s, idx=i)
        return project(id)

    @app.patch("/api/shots/{id}")
    def patch_shot(id: str, b: ShotPatch):
        s, kv = need("shots", id), b.model_dump(exclude_unset=True)
        for k in ("first_frame", "last_frame"):
            if kv.get(k):
                asset(kv[k])
        for r in kv.get("refs") or []:
            asset(r)
        if kv.get("link") not in (None, "cut", "continue"):
            raise HTTPException(400, "link must be cut or continue.")
        if kv.get("take") and need("takes", kv["take"])["shot"] != id:
            raise HTTPException(400, "That take belongs to another shot.")
        if "engine" in kv:
            kv = {**kv, **fit(engine(kv["engine"]), {**s, **kv})}
        if "audio" in kv:
            kv["audio"] = int(bool(kv["audio"]))
        db.update("shots", id, **kv)
        return project(s["project"])

    @app.delete("/api/shots/{id}")
    def delete_shot(id: str):
        s = need("shots", id)
        for t in db.q("select id from takes where shot=?", id):
            _unlink(t["id"])
        db.delete("shots", id)
        for i, r in enumerate(db.q("select id from shots where project=? order by idx", s["project"])):
            db.update("shots", r["id"], idx=i)
        return project(s["project"])

    def build(s, p, seed):
        """Shot row -> engine request. A 'continue' shot starts on the last frame of the previous shot's chosen take."""
        first = asset(s["first_frame"])
        if s["link"] == "continue" and not first:
            prev = db.q("select * from shots where project=? and idx<? order by idx desc limit 1", p["id"], s["idx"])
            if not prev or not prev[0]["take"]:
                raise EngineError("This shot continues the previous one, so pick a take for the previous shot first.")
            first = data / "assets" / f"{new_id()}.png"
            grab_frame(data / "takes" / f"{prev[0]['take']}.mp4", first, last=True)
        r = Request(prompt=director.compose(s, p["style"], bool(s["audio"])), seconds=s["seconds"], resolution=s["resolution"],
                    aspect=p["aspect"], seed=seed, audio=bool(s["audio"]), first_frame=first, last_frame=asset(s["last_frame"]),
                    references=[asset(x) for x in s["refs"] or []])
        return r

    @app.post("/api/shots/{id}/generate")
    def generate(id: str, b: GenIn):
        s = need("shots", id)
        p, e = db.get("projects", s["project"]), engine(s["engine"])
        if e.ready():
            raise EngineError(e.ready())
        if e.caps.paid and not b.confirm_paid:
            raise HTTPException(402, f"{e.caps.label} charges your fal.ai account for every take. Confirm to continue.")
        seed = b.seed if b.seed is not None else random.randrange(2 ** 31 - 8)
        r = build(s, p, seed)
        e.check(r)
        for i in range(b.count):
            ri = Request(**{**vars(r), "seed": (seed + i) % 2 ** 31})
            info = dict(prompt=ri.prompt, seconds=ri.seconds, resolution=ri.resolution, aspect=ri.aspect,
                        first_frame=ri.first_frame and ri.first_frame.name, references=[x.name for x in ri.references])
            t = db.insert("takes", shot=id, status="queued", engine=e.id, seed=ri.seed, request=info)
            pools[e.id].submit(work, e, ri, t, id)
        return project(s["project"])

    def work(e, r, take, shot):
        if not db.get("takes", take):          # deleted while waiting
            return
        out, t0 = data / "takes" / f"{take}.mp4", time.time()
        db.update("takes", take, status="running")
        try:
            meta = e.generate(r, out, lambda f: db.update("takes", take, progress=round(min(f, 0.99), 3)))
            grab_frame(out, out.with_suffix(".jpg"))
            q = assess(out)
            db.update("takes", take, status="done", progress=1, meta={**meta, **probe(out)}, quality=q, seconds=time.time() - t0)
        except Exception as x:
            if not isinstance(x, EngineError):
                log.exception("take %s failed", take)
            out.unlink(missing_ok=True)
            db.update("takes", take, status="failed", error=str(x)[:600] or type(x).__name__, seconds=time.time() - t0)
            return
        if not db.get("takes", take):          # the shot or project was deleted while this rendered
            return _unlink(take)
        s = db.get("shots", shot)              # first good take is selected; a person's own choice is never replaced
        if s and not s["take"] and "nearly blank" not in q["flags"]:
            db.update("shots", shot, take=take)

    @app.delete("/api/takes/{id}")
    def delete_take(id: str):
        t = need("takes", id)
        if t["status"] == "running":
            raise HTTPException(409, "This take is still rendering.")
        s = db.get("shots", t["shot"])
        if s["take"] == id:
            db.update("shots", s["id"], take=None)
        _unlink(id)
        db.delete("takes", id)
        return project(s["project"])

    @app.post("/api/assets")
    async def upload(file: UploadFile):
        raw = await file.read(MAX_UPLOAD + 1)
        if len(raw) > MAX_UPLOAD:
            raise HTTPException(413, "Files can be up to 60 MB.")
        ext, id = Path(file.filename or "").suffix.lower().lstrip("."), new_id()
        if ext in ("mp3", "wav", "m4a", "ogg"):
            f = data / "assets" / f"{id}.{ext}"
            f.write_bytes(raw)
            return {"id": f.name, "kind": "audio"}
        tmp = data / "assets" / f"{id}.tmp"
        tmp.write_bytes(raw)
        try:                                   # re-encode: proves it is an image and strips metadata
            with Image.open(tmp) as im:
                if im.width * im.height > 60_000_000:
                    raise HTTPException(400, "That image is too large.")
                im.convert("RGB").save(data / "assets" / f"{id}.png")
        except (OSError, ValueError, Image.DecompressionBombError) as x:
            raise HTTPException(400, "Upload a PNG, JPEG or WebP image, or an MP3, WAV, M4A or OGG file.") from x
        finally:
            tmp.unlink(missing_ok=True)
        return {"id": f"{id}.png", "kind": "image"}

    @app.post("/api/projects/{id}/export")
    def start_export(id: str, b: ExportIn):
        p = need("projects", id)
        shots = [s for s in db.q("select * from shots where project=? order by idx", id) if s["take"]]
        if not shots:
            raise HTTPException(400, "Pick a take for at least one shot first.")
        clips = [dict(path=data / "takes" / f"{s['take']}.mp4", start=s["trim_start"], end=s["trim_end"]) for s in shots]
        music = asset(p["music"])
        pixel = all(s["engine"] == "kinema" for s in shots)
        x = db.insert("exports", project=id, status="running")

        def go():
            try:
                m = export(clips, data / "exports" / f"{x}.mp4", p["aspect"], b.short_side, fade=b.fade, music=music,
                           music_gain=b.music_gain, pixel_art=pixel)
                db.update("exports", x, status="done", meta=m)
            except Exception as err:
                log.exception("export failed")
                db.update("exports", x, status="failed", error=str(err)[:600])
        exporter.submit(go)
        return project(id)

    @app.get("/media/{kind}/{name}")
    def media(kind: str, name: str):
        ok = {"takes": r"^[0-9a-f]{12}\.(mp4|jpg)$", "exports": r"^[0-9a-f]{12}\.mp4$", "assets": ASSET.pattern}.get(kind)
        f = data / kind / name
        if not ok or not re.match(ok, name) or not f.exists():
            raise HTTPException(404)
        return FileResponse(f)

    app.mount("/", StaticFiles(directory=HERE / "static", html=True))
    return app


def main():
    import uvicorn
    p = argparse.ArgumentParser()
    p.add_argument("--host", default="127.0.0.1", help="the studio has no login; only expose it behind your own auth")
    p.add_argument("--port", type=int, default=8420)
    p.add_argument("--data", default=os.environ.get("KINEMA_DATA", "studio-data"))
    a = p.parse_args()
    logging.basicConfig(level=logging.INFO)
    uvicorn.run(create_app(a.data), host=a.host, port=a.port, log_level="warning")


if __name__ == "__main__":
    main()
