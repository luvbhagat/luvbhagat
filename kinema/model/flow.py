"""Rectified flow: x_s = (1 - s) x0 + s eps, network predicts v = eps - x0."""
import math

import torch


def shift_sigma(s, shift):
    return shift * s / (1 + (shift - 1) * s)


def resolution_shift(tokens, base_tokens=320, base_shift=3.0):
    """More video tokens carry more redundancy and need more noise to destroy (Seedance 1.0 sec 4.1, SD3)."""
    return base_shift * math.sqrt(max(tokens / base_tokens, 1.0))


def sample_sigma(n, shift, device=None):
    return shift_sigma(torch.sigmoid(torch.randn(n, device=device)), shift)


def add_noise(x0, eps, s):
    s = s.view(-1, *[1] * (x0.dim() - 1))
    return (1 - s) * x0 + s * eps


def schedule(steps, shift, device=None):
    return shift_sigma(torch.linspace(1, 0, steps + 1, device=device), shift)


@torch.no_grad()
def guided_velocity(model, z, a, s, cond, uncond, g_text=4.0, g_av=0.0, g_text_audio=None):
    """Text guidance plus optional cross-modal guidance (LTX-2 sec 4.1).

    cond / uncond: keyword arguments for the model with and without the prompt.
    """
    t = s.expand(z.shape[0])
    v, u = model(z, a, t, t, **cond)
    if g_text == 1.0 and not g_av:
        return v, u
    gv, ga = g_text - 1, (g_text if g_text_audio is None else g_text_audio) - 1
    v0, u0 = model(z, a, t, t, **uncond)
    out_v, out_a = v + gv * (v - v0), u + ga * (u - u0)
    if g_av:
        v1, u1 = model(z, a, t, t, **cond, av=False)
        out_v, out_a = out_v + g_av * (v - v1), out_a + g_av * (u - u1)
    return out_v, out_a


@torch.no_grad()
def sample(velocity, z, a, sigmas, solver="heun", callback=None):
    """Integrate from noise (sigma=1) to data (sigma=0). velocity(z, a, sigma) -> (dz, da)."""
    n = len(sigmas) - 1
    for i in range(n):
        s, e = sigmas[i], sigmas[i + 1]
        v, u = velocity(z, a, s)
        if solver == "heun" and i < n - 1:
            v2, u2 = velocity(z + (e - s) * v, a + (e - s) * u, e)
            v, u = (v + v2) / 2, (u + u2) / 2
        z, a = z + (e - s) * v, a + (e - s) * u
        if callback:
            callback(i + 1, n)
    return z, a
