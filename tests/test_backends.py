import json

import numpy as np
import pytest
import torch
from PIL import Image

from conftest import make_clip
from kinema.backends.base import EngineError, Request
from kinema.backends.hosted import Kling, Seedance
from kinema.backends.native import Native
from kinema.backends.wan import Wan, dims
from kinema.media import probe, read_video

UP = lambda p: f"https://cdn/{p}"


def test_seedance_payloads():
    e = Seedance()
    route, a = e.payload(Request("a fox", seconds=8, resolution="1080p", aspect="9:16"), UP)
    assert route.endswith("/text-to-video")
    assert a == dict(prompt="a fox", resolution="1080p", duration="8", generate_audio=True, aspect_ratio="9:16")
    route, a = e.payload(Request("a fox", first_frame="a.png", last_frame="b.png"), UP)
    assert route.endswith("/image-to-video") and a["image_url"] == "https://cdn/a.png" and a["end_image_url"] == "https://cdn/b.png"
    assert "aspect_ratio" not in a
    route, a = e.payload(Request("a fox", references=["a.png", "b.png"]), UP)
    assert route.endswith("/reference-to-video") and a["prompt"] == "@Image1 @Image2 a fox" and len(a["image_urls"]) == 2


def test_kling_payloads():
    e = Kling()
    route, a = e.payload(Request("a fox", seconds=45, resolution="480p"), UP)
    assert route == "kling/v4.5-preview/text-to-video" and a["duration"] == 45
    route, a = e.payload(Request("a fox", first_frame="a.png"), UP)
    assert route.endswith("/image-to-video") and a["start_image_url"] == "https://cdn/a.png"


@pytest.mark.parametrize("engine,kw,msg", [
    (Kling(), dict(seconds=50), "second clips"), (Kling(), dict(resolution="720p"), "resolution"),
    (Kling(), dict(references=["x"], resolution="1080p"), "reference"), (Seedance(), dict(prompt=" "), "no prompt"),
    (Seedance(), dict(last_frame="x"), "start frame"), (Seedance(), dict(first_frame="x", references=["y"]), "not both")])
def test_requests_outside_an_engines_limits_are_refused(engine, kw, msg):
    with pytest.raises(EngineError, match=msg):
        engine.check(Request(**{"prompt": "a fox", **kw}))


def test_hosted_download(monkeypatch, tmp_path):
    import fal_client
    src, seen = make_clip(tmp_path / "remote.mp4", audio=True), {}

    def subscribe(route, args, **kw):
        seen.update(route=route, args=args)
        return {"video": {"url": src.as_uri()}, "seed": 7}
    monkeypatch.setenv("FAL_KEY", "x")
    monkeypatch.setattr(fal_client, "subscribe", subscribe)
    m = Kling().generate(Request("a fox", resolution="480p", audio=False), tmp_path / "o.mp4")
    assert m["seed"] == 7 and seen["args"]["resolution"] == "480p"
    assert not probe(tmp_path / "o.mp4")["audio"]                    # sound was switched off
    monkeypatch.setattr(fal_client, "subscribe", lambda *a, **k: (_ for _ in ()).throw(fal_client.FalClientError("bad prompt")))
    with pytest.raises(EngineError, match="bad prompt"):
        Seedance().generate(Request("a fox"), tmp_path / "p.mp4")


def test_not_ready_says_what_to_do(monkeypatch, tmp_path):
    monkeypatch.delenv("FAL_KEY", raising=False)
    assert "FAL_KEY" in Seedance().ready()
    assert "KINEMA_WAN" in Wan(None).ready()
    assert "checkpoint" in Native(tmp_path).ready()


def test_native_engine(ckpt, tmp_path):
    e = Native(ckpt)
    m = e.generate(Request("a large red ball bounces over glitter", seconds=2, resolution="64p", aspect="1:1"), tmp_path / "o.mp4")
    assert m["ignored_words"] and probe(tmp_path / "o.mp4")["audio"] and probe(tmp_path / "o.mp4")["width"] == 512
    with pytest.raises(EngineError, match="44-word"):
        e.generate(Request("two dragons fighting", seconds=2, resolution="64p", aspect="1:1"), tmp_path / "p.mp4")


# --- Wan with tiny random networks of the real classes -------------------------------------------------------------

@pytest.fixture(scope="session")
def tiny_wan(tmp_path_factory):
    from diffusers import AutoencoderKLWan, UniPCMultistepScheduler, WanTransformer3DModel
    d = tmp_path_factory.mktemp("wan")
    torch.manual_seed(0)
    WanTransformer3DModel(patch_size=(1, 2, 2), num_attention_heads=2, attention_head_dim=12, in_channels=48, out_channels=48, text_dim=16,
                          freq_dim=32, ffn_dim=32, num_layers=2, cross_attn_norm=True, rope_max_seq_len=64).save_pretrained(d / "transformer")
    AutoencoderKLWan(base_dim=8, decoder_base_dim=8, z_dim=48, dim_mult=[1, 1, 1, 1], num_res_blocks=1, temperal_downsample=[False, True, True],
                     latents_mean=[0.0] * 48, latents_std=[1.0] * 48, is_residual=True, in_channels=12, out_channels=12, patch_size=2,
                     scale_factor_spatial=16, scale_factor_temporal=4).save_pretrained(d / "vae")
    UniPCMultistepScheduler(prediction_type="flow_prediction", use_flow_sigmas=True, flow_shift=5.0).save_pretrained(d / "scheduler")
    (d / "model_index.json").write_text(json.dumps({"_class_name": "WanPipeline"}))
    return d


def fake_text(texts, dev):
    return [torch.full((1, 8, 16), len(t) / 100, dtype=torch.bfloat16) for t in texts]


def test_dims_follow_aspect():
    assert dims("720p", "16:9") == (1280, 704) and dims("480p", "9:16")[0] < dims("480p", "9:16")[1]
    assert all(x % 32 == 0 for a in ("1:1", "4:3") for x in dims("240p", a))


@pytest.mark.parametrize("cls", ["WanPipeline", "WanDMDPipeline"])
def test_wan_samplers_and_lora(tiny_wan, tmp_path, cls):
    from kinema.data.curate import curate
    from kinema.train.wan_lora import main as train
    (tiny_wan / "model_index.json").write_text(json.dumps({"_class_name": cls}))
    e = Wan(tiny_wan)
    e._encode = fake_text
    Image.fromarray(np.full((50, 90, 3), 120, np.uint8)).save(tmp_path / "f.png")
    base = Request("a fox", seconds=0.5, resolution="240p", seed=3)
    m = e.generate(base, tmp_path / "t.mp4", steps=3)
    assert (m["width"], m["height"], m["frames"]) == (416, 224, 13) and m["steps"] == 3
    a = read_video(tmp_path / "t.mp4")
    assert len(a) == 13
    e.generate(Request(**{**vars(base), "first_frame": tmp_path / "f.png"}), tmp_path / "i.mp4", steps=3)
    assert not np.array_equal(a, read_video(tmp_path / "i.mp4"))

    (tmp_path / "raw").mkdir()
    make_clip(tmp_path / "raw/a.mp4")
    (tmp_path / "raw/a.txt").write_text("a red texture slides")
    curate(tmp_path / "raw", tmp_path / "ds", log=lambda *_: None)
    train(["--wan", str(tiny_wan), "--data", str(tmp_path / "ds"), "--out", str(tmp_path / "lora"), "--resolution", "240p", "--seconds", "0.5",
           "--steps", "20", "--rank", "4", "--lr", "0.05", "--accumulate", "1"], encode_text=fake_text)
    e.lora = tmp_path / "lora"
    e.generate(base, tmp_path / "l.mp4", steps=3)
    assert not np.array_equal(a, read_video(tmp_path / "l.mp4"))       # the adapter really is applied
