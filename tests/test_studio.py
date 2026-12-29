import io
import threading
import time

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from conftest import make_clip
from kinema.backends.base import Caps, Engine
from kinema.media import load_image, probe
from kinema.studio import director
from kinema.studio.app import create_app


class Fake(Engine):
    def __init__(self, id, paid=False, **kw):
        self.id, self.seen, self.fail, self.gate = id, [], False, None
        self.caps = Caps(id, "hosted", (1, 10), ("480p", "720p"), ("16:9", "1:1"), audio=True, first_frame=True, last_frame=True,
                         references=2, paid=paid, **kw)

    def generate(self, r, out, progress=lambda f: None):
        self.check(r)
        self.seen.append(r)
        if self.gate:
            self.gate.wait(10)
        if self.fail:
            raise RuntimeError("GPU fell over")
        progress(0.5)
        make_clip(out, color=(30 * len(self.seen), 90, 140), seconds=r.seconds, audio=r.audio)
        return dict(engine=self.id)


@pytest.fixture
def st(tmp_path, monkeypatch):
    monkeypatch.setattr(director, "have_claude", lambda: False)
    es = {"free": Fake("free"), "paid": Fake("paid", paid=True)}
    c = TestClient(create_app(tmp_path / "data", es), raise_server_exceptions=False)
    c.engines, c.data = es, tmp_path / "data"
    return c


def wait(c, pid, what=lambda p: all(t["status"] in ("done", "failed") for s in p["shots"] for t in s["takes"])):
    for _ in range(300):
        p = c.get(f"/api/projects/{pid}").json()
        if what(p):
            return p
        time.sleep(0.05)
    raise AssertionError("timed out")


def png(color=(9, 200, 30)):
    b = io.BytesIO()
    Image.new("RGB", (40, 30), color).save(b, "PNG")
    return b.getvalue()


def test_brief_to_film(st):
    p = st.post("/api/projects", json={}).json()
    pid = p["id"]
    p = st.post(f"/api/projects/{pid}/plan", json=dict(brief="A fox wakes. It runs. It jumps.", seconds=6, shots=3)).json()
    assert [s["seconds"] for s in p["shots"]] == [2, 2, 2] and "rules" in p["planner"] and p["name"] == "A fox wakes"
    a, b, c = (s["id"] for s in p["shots"])

    st.patch(f"/api/shots/{b}", json=dict(link="continue"))
    r = st.post(f"/api/shots/{b}/generate", json={})
    assert r.status_code == 400 and "previous shot first" in r.json()["detail"]
    st.post(f"/api/shots/{a}/generate", json=dict(count=2, seed=5))
    p = wait(st, pid)
    ts = p["shots"][0]["takes"]
    assert [t["seed"] for t in ts] == [5, 6] and p["shots"][0]["take"] == ts[0]["id"] and ts[0]["quality"]["flags"] == []
    st.post(f"/api/shots/{b}/generate", json={})
    st.post(f"/api/shots/{c}/generate", json={})
    p = wait(st, pid)
    chained = next(r for r in st.engines["free"].seen if r.first_frame)
    assert load_image(chained.first_frame).shape == (64, 96, 3)                  # the previous shot's last frame
    assert "Style: " in chained.prompt and "Camera: " in chained.prompt

    music = make_clip(st.data / "m.mp4", audio=True)
    from kinema.media import run
    run(["ffmpeg", "-v", "error", "-i", music, "-vn", st.data / "m.wav"])
    m = st.post("/api/assets", files=dict(file=("m.wav", (st.data / "m.wav").read_bytes()))).json()
    st.patch(f"/api/projects/{pid}", json=dict(music=m["id"]))
    st.patch(f"/api/shots/{a}", json=dict(trim_start=0.5, trim_end=1.5))
    for fade, want in ((0, 5.0), (0.25, 4.5)):
        st.post(f"/api/projects/{pid}/export", json=dict(short_side=360, fade=fade))
        p = wait(st, pid, lambda p: p["exports"][0]["status"] != "running")
        x = p["exports"][0]
        assert x["status"] == "done", x["error"]
        i = probe(st.data / "exports" / f"{x['id']}.mp4")
        assert (i["width"], i["height"]) == (640, 360) and i["audio"] and abs(i["seconds"] - want) < 0.15
    assert st.get(f"/media/exports/{x['id']}.mp4", headers=dict(range="bytes=0-99")).status_code == 206

    p = st.put(f"/api/projects/{pid}/order", json=dict(ids=[c, a, b])).json()
    assert [s["id"] for s in p["shots"]] == [c, a, b]
    assert st.put(f"/api/projects/{pid}/order", json=dict(ids=[c, a])).status_code == 409
    st.delete(f"/api/projects/{pid}")
    assert st.get("/api/projects").json() == [] and not list((st.data / "takes").iterdir())


def test_paid_engine_needs_consent(st):
    p = st.post("/api/projects", json=dict(engine="paid")).json()
    s = p["shots"][0]["id"]
    st.patch(f"/api/shots/{s}", json=dict(prompt="a fox"))
    assert st.post(f"/api/shots/{s}/generate", json={}).status_code == 402 and not st.engines["paid"].seen
    assert st.post(f"/api/shots/{s}/generate", json=dict(confirm_paid=True)).status_code == 200
    wait(st, p["id"])
    assert len(st.engines["paid"].seen) == 1


def test_failures_and_replanning(st):
    p = st.post("/api/projects", json={}).json()
    pid, s = p["id"], p["shots"][0]["id"]
    assert "no prompt" in st.post(f"/api/shots/{s}/generate", json={}).json()["detail"]
    st.patch(f"/api/shots/{s}", json=dict(prompt="a fox"))
    e = st.engines["free"]
    e.fail = True
    st.post(f"/api/shots/{s}/generate", json={})
    p = wait(st, pid)
    assert p["shots"][0]["takes"][0]["error"] == "GPU fell over" and p["shots"][0]["take"] is None
    assert st.post(f"/api/projects/{pid}/export", json={}).status_code == 400
    p = st.post(f"/api/projects/{pid}/plan", json=dict(brief="A new idea", shots=2)).json()
    assert len(p["shots"]) == 3 and p["shots"][0]["id"] == s                     # work already done is kept
    e.fail, e.gate = False, threading.Event()
    st.post(f"/api/shots/{s}/generate", json={})
    p = wait(st, pid, lambda p: p["shots"][0]["takes"][-1]["status"] == "running")
    t = p["shots"][0]["takes"][-1]["id"]
    assert st.delete(f"/api/takes/{t}").status_code == 409
    e.gate.set()
    wait(st, pid)
    assert st.delete(f"/api/takes/{t}").json()["shots"][0]["take"] is None


def test_deleting_a_shot_while_it_renders_leaves_no_files(st):
    p = st.post("/api/projects", json={}).json()
    s, e = p["shots"][0]["id"], st.engines["free"]
    st.patch(f"/api/shots/{s}", json=dict(prompt="a fox"))
    e.gate = threading.Event()
    st.post(f"/api/shots/{s}/generate", json={})
    wait(st, p["id"], lambda p: p["shots"][0]["takes"][0]["status"] == "running")
    st.delete(f"/api/shots/{s}")
    e.gate.set()
    time.sleep(1.5)
    assert not list((st.data / "takes").iterdir())


def test_inputs_are_checked(st):
    p = st.post("/api/projects", json={}).json()
    s = p["shots"][0]["id"]
    img = st.post("/api/assets", files=dict(file=("x.png", png()))).json()["id"]
    assert st.patch(f"/api/shots/{s}", json=dict(first_frame=img)).json()["shots"][0]["first_frame"] == img
    for bad in ("../studio.db", "/etc/passwd", "0" * 12 + ".png"):
        assert st.patch(f"/api/shots/{s}", json=dict(first_frame=bad)).status_code == 400
        assert st.patch(f"/api/projects/{p['id']}", json=dict(music=bad)).status_code == 400
    for url in ("/media/assets/..%2Fstudio.db", "/media/takes/studio.db", "/media/x/y", "/..%2f..%2fapp.py", "/studio.db"):
        assert st.get(url).status_code == 404, url
    assert st.post("/api/assets", files=dict(file=("x.png", b"<script>"))).status_code == 400
    assert st.patch(f"/api/shots/{s}", json=dict(engine="nope")).status_code == 400
    assert st.patch(f"/api/shots/{s}", json=dict(link="nope")).status_code == 400
    assert st.patch(f"/api/projects/{p['id']}", json=dict(aspect="21:9")).status_code == 400
    assert st.get("/api/projects/xyz").status_code == 404
    r = st.post("/api/projects", json={}, headers=dict(origin="https://evil.example"))
    assert r.status_code == 403
    assert st.post("/api/projects", json={}, headers=dict(origin="http://testserver")).status_code == 200


def test_restart_marks_lost_work(tmp_path):
    e = {"free": Fake("free")}
    c = TestClient(create_app(tmp_path, e))
    p = c.post("/api/projects", json={}).json()
    c.app.state.db.insert("takes", shot=p["shots"][0]["id"], status="running", engine="free", seed=1)
    p = TestClient(create_app(tmp_path, e)).get(f"/api/projects/{p['id']}").json()
    assert p["shots"][0]["takes"][0]["status"] == "failed" and "restarted" in p["shots"][0]["takes"][0]["error"]


def test_nano_planner_stays_in_vocabulary():
    from kinema.data import world as W
    from kinema.model.text import WordTokenizer
    p = director.plan_for_nano("A blue triangle circles, then a green ball bounces in the desert", 2)
    assert "blue triangle" in p.shots[0].prompt and "green ball" in p.shots[1].prompt
    assert "circles" in p.shots[0].prompt and all("desert" in s.prompt for s in p.shots)
    q = director.plan_for_nano("At night a red ball bounces. A ring circles while a siren plays. A square moves up, camera pans left", 3).shots
    assert [s.prompt.split(", ", 1)[1] for s in q] == ["static camera, silence", "static camera, a siren plays", "camera pans left, silence"]
    assert all("night" in s.prompt for s in q)
    assert not any(WordTokenizer(W.VOCAB, 32).unknown(s.prompt) for s in p.shots)


def test_claude_planner(monkeypatch):
    import anthropic
    from types import SimpleNamespace as NS
    want = director.Plan(title="T", style="s", characters=[], shots=[
        director.PlannedShot(title="a", prompt="p", camera="c", sound="s", seconds=99, link="continue")])
    seen = {}

    class Client:
        def __init__(self):
            self.beta = NS(messages=NS(parse=self.parse))

        def parse(self, **kw):
            seen.update(kw)
            return NS(stop_reason=Client.stop, parsed_output=want)
    Client.stop = "end_turn"
    monkeypatch.setattr(anthropic, "Anthropic", Client)
    monkeypatch.setattr(director, "have_claude", lambda: True)
    p, who = director.make_plan("a fox", 10, 1, Fake("x"))
    assert who == "Claude" and p.shots[0].seconds == 10 and p.shots[0].link == "cut" and seen["output_format"] is director.Plan
    Client.stop = "refusal"
    with pytest.raises(RuntimeError, match="declined"):
        director.make_plan("a fox", 10, 1, Fake("x"))


def test_quality_flags(tmp_path):
    from kinema.media import write_video
    from kinema.studio.quality import assess
    write_video(tmp_path / "b.mp4", np.zeros((20, 64, 64, 3), np.uint8), 10)
    assert "nearly blank" in assess(tmp_path / "b.mp4")["flags"]
    f = np.random.default_rng(0).integers(60, 120, (1, 64, 64, 3)).repeat(20, 0)
    f[::2] += 60
    write_video(tmp_path / "f.mp4", f.astype(np.uint8), 10)
    assert "flicker" in assess(tmp_path / "f.mp4")["flags"]
