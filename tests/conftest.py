import numpy as np
import pytest
import torch
from safetensors.torch import save_file

from kinema.data import world
from kinema.media import write_video
from kinema.model.config import PRESETS
from kinema.model.pipeline import Denoiser, write_config
from kinema.model.vae import VideoVAE

torch.set_num_threads(2)


@pytest.fixture(scope="session")
def ckpt(tmp_path_factory):
    """An untrained nano checkpoint: every code path runs, the pictures are noise."""
    d = tmp_path_factory.mktemp("ckpt")
    p = PRESETS["nano"]
    torch.manual_seed(0)
    save_file(VideoVAE(p["vae"]).state_dict(), d / "vae.safetensors")
    net = Denoiser(p["dit"], p["text"], world.VOCAB)
    torch.nn.init.normal_(net.dit.v_out.weight, std=0.02)
    torch.nn.init.normal_(net.dit.a_out.weight, std=0.02)
    for m in (net.dit.ada_v[1], net.dit.ada_a[1], net.dit.ada_x[1]):    # open the zero-initialised gates
        torch.nn.init.normal_(m.weight, std=0.02)
        torch.nn.init.normal_(m.bias, std=0.5)
    save_file(net.state_dict(), d / "dit.safetensors")
    write_config(d, "nano", world.VOCAB, 3.0)
    return d


def make_clip(path, color=(200, 40, 40), seconds=2.0, fps=12, size=(96, 64), audio=False, seed=0):
    w, h = size
    n = int(seconds * fps)
    tex = np.random.default_rng(seed).integers(0, 60, (h, w * 3, 1))
    f = np.stack([np.clip(tex[:, i * 2: i * 2 + w] + np.array(color), 0, 255) for i in range(n)]).astype(np.uint8)
    a = 0.3 * np.sin(np.arange(int(seconds * 8000)) * 0.3) if audio else None
    write_video(path, f, fps, a)
    return path
