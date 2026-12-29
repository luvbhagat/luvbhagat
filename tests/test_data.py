import json
import shutil

import numpy as np

from conftest import make_clip
from kinema.data.curate import curate, cuts
from kinema.data.source import FolderSource
from kinema.media import grab_frame, load_image, read_video, run, write_video


def test_curate_splits_filters_and_dedupes(tmp_path):
    raw = tmp_path / "raw"
    raw.mkdir()
    a, b = make_clip(tmp_path / "a.mp4", (190, 30, 30), 3, audio=True), make_clip(tmp_path / "b.mp4", (20, 60, 190), 3, audio=True, seed=1)
    (tmp_path / "l.txt").write_text(f"file '{a}'\nfile '{b}'\n")
    run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", 0, "-i", tmp_path / "l.txt", "-c", "copy", raw / "two shots.mp4"])
    shutil.copy(raw / "two shots.mp4", raw / "z copy.mp4")
    write_video(raw / "still.mp4", np.full((36, 64, 96, 3), 128, np.uint8), 12)
    (raw / "junk.mp4").write_bytes(b"not a video")
    (raw / "two shots.txt").write_text("a texture slides")
    c = cuts(raw / "two shots.mp4")
    assert len(c) == 1 and abs(c[0] - 3) < 0.2
    logs = []
    rows = curate(raw, tmp_path / "ds", log=logs.append)
    assert [r["source"] for r in rows] == ["two shots.mp4"] * 2
    assert "duplicate" in logs[-1] and "nearly blank" in logs[-1] and "unreadable" in logs[-1]
    assert [json.loads(l)["caption"] for l in open(tmp_path / "ds/clips.jsonl")] == ["a texture slides"] * 2
    s = FolderSource(tmp_path / "ds").batch(3)
    assert s["video"].shape == (3, 3, 17, 64, 64) and s["audio"].abs().max() > 0.1


def test_last_frame_is_the_last_frame(tmp_path):
    f = np.stack([np.full((32, 32, 3), 10 * i, np.uint8) for i in range(20)])
    write_video(tmp_path / "a.mp4", f, 10)
    assert len(read_video(tmp_path / "a.mp4")) == 20
    grab_frame(tmp_path / "a.mp4", tmp_path / "l.png", last=True)
    grab_frame(tmp_path / "a.mp4", tmp_path / "f.png")
    assert abs(load_image(tmp_path / "l.png").mean() - 190) < 4 and load_image(tmp_path / "f.png").mean() < 4
