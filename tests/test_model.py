import numpy as np
import pytest
import torch

from kinema.data import world as W
from kinema.model import audio as A
from kinema.model.config import PRESETS
from kinema.model.flow import add_noise, sample, schedule, shift_sigma
from kinema.model.pipeline import Kinema, frame_shots
from kinema.model.vae import VideoVAE


@pytest.fixture(scope="module")
def k(ckpt):
    return Kinema(ckpt)


def test_vae_is_causal():
    vae = VideoVAE(PRESETS["nano"]["vae"]).eval()
    x = torch.rand(1, 3, 17, 64, 64) * 2 - 1
    y = x.clone()
    y[:, :, 9:] = 0
    with torch.no_grad():
        a, b = vae.encode(x), vae.encode(y)
        assert a.shape == (1, vae.cfg.z_dim, 5, 8, 8)
        assert torch.allclose(a[:, :, :3], b[:, :, :3], atol=1e-5)          # latents 0-2 cover frames 0-8
        assert not torch.allclose(a[:, :, 3:], b[:, :, 3:], atol=1e-3)
        assert torch.allclose(vae.encode(x[:, :, :1]), a[:, :, :1], atol=1e-5)   # a still equals a clip's first frame
        d, e = vae.decode(a), vae.decode(torch.cat([a[:, :, :3], a[:, :, 3:] * 0], 2))
        assert d.shape == x.shape and torch.allclose(d[:, :, :9], e[:, :, :9], atol=1e-5)
    with pytest.raises(ValueError):
        vae.encode(x[:, :, :16])


def test_flow_solvers_recover_a_known_target():
    x0, eps = torch.randn(2, 3, 5), torch.randn(2, 3, 5)
    sig = schedule(8, 3.0)
    assert sig[0] == 1 and sig[-1] == 0 and (sig.diff() < 0).all()
    v = lambda z, a, s: (eps - x0, eps - x0)
    for solver in ("euler", "heun"):
        z, _ = sample(v, eps, eps, sig, solver)
        assert torch.allclose(z, x0, atol=1e-5)
    assert torch.equal(add_noise(x0, eps, torch.zeros(2)), x0)
    assert shift_sigma(torch.tensor(0.5), 3.0) == pytest.approx(0.75)


def test_frame_shots_matches_cut():
    # latents cover pixel frames 0 | 1-4 | 5-8 | 9-12 | 13-16
    assert frame_shots(torch.tensor([9, 17]), 17).tolist() == [[0, 0, 0, 1, 1], [0, 0, 0, 0, 0]]


def test_shot_two_text_cannot_reach_shot_one_in_the_spatial_layer(k):
    dit = k.net.dit
    B, T, L = 1, 5, 6
    ctx = dit._context(B, T, 8, 8, 34, L, torch.ones(B, L, dtype=torch.bool), torch.tensor([[-1, -1, 0, 0, 1, 1]]),
                       torch.tensor([[0, 0, 0, 1, 1]]), 0, True, 0.5, "cpu")
    see = ctx["frame_text"][0].tolist()
    assert see[0] == [True, True, True, True, False, False]
    assert see[4] == [True, True, False, False, True, True]


def test_audio_round_trip_keeps_pitch():
    t = torch.arange(W.SAMPLES) / W.SR
    w = 0.5 * torch.sin(2 * np.pi * 440 * t)[None]
    y = A.decode(A.encode(w))[0]
    f = torch.fft.rfft(y).abs().argmax().item() * W.SR / len(y)
    assert abs(f - 440) < 30


def test_generate_modes(k):
    p = [[W.random_shot(np.random.default_rng(0)).caption()]]
    img = np.full((64, 64, 3), 90, np.uint8)
    v, a = k.generate(p, seeds=[1], steps=2)
    assert v.shape == (1, 17, 64, 64, 3) and v.dtype == np.uint8 and a.shape[0] == 1 and np.isfinite(a).all()
    assert np.array_equal(v, k.generate(p, seeds=[1], steps=2)[0])          # seeded
    assert not np.array_equal(v, k.generate(p, seeds=[2], steps=2)[0])
    for kw in (dict(first=img), dict(first=img, last=img), dict(reference=img), dict(extend=np.repeat(img[None], 9, 0)),
               dict(av_guidance=1.0), dict(solver="heun")):
        assert not np.array_equal(v, k.generate(p, seeds=[1], steps=2, **kw)[0]), kw
    assert k.generate([p[0] * 2], seeds=[1], steps=2)[0].shape == v.shape
    with pytest.raises(ValueError):
        k.generate(p, fast=True)


def test_batching_does_not_change_a_sample(k):
    r = np.random.default_rng(3)
    ps = [[W.random_shot(r).caption()] for _ in range(2)]
    both = k.generate(ps, seeds=[5, 6], steps=2)[0].astype(int)
    one = k.generate(ps[1:], seeds=[6], steps=2)[0].astype(int)
    assert np.abs(both[1] - one[0]).mean() < 1.0


@pytest.mark.parametrize("name", ["small", "large"])
def test_large_presets_build(name):
    p = PRESETS[name]
    with torch.device("meta"):
        from kinema.model.dit import KinemaDiT
        n = sum(q.numel() for q in KinemaDiT(p["dit"]).parameters())
        z = VideoVAE(p["vae"]).encode(torch.zeros(1, 3, 5, 256, 256))
    assert z.shape == (1, 48, 2, 8, 8)[:3] + tuple(256 // p["vae"].spatial for _ in range(2))
    assert n > 1e9
