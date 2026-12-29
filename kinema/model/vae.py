"""Temporally causal 3D convolutional VAE.

Every temporal operation only looks backwards, so frame 0 encodes to the same latent whether it is
a still image or the start of a clip. That is what lets one model do text-to-video, image-to-video
and video extension. Normalisation is per-position RMSNorm (as in Wan-VAE): GroupNorm would pool
statistics over future frames and break causality.
"""
import torch
import torch.nn as nn
import torch.nn.functional as F

from .config import VAEConfig


class RMSNorm(nn.Module):
    def __init__(self, dim):
        super().__init__()
        self.g = nn.Parameter(torch.ones(dim, 1, 1, 1))

    def forward(self, x):
        return x * self.g * x.pow(2).mean(1, keepdim=True).add(1e-6).rsqrt()


class CausalConv3d(nn.Module):
    def __init__(self, i, o, k=3, stride=(1, 1, 1)):
        super().__init__()
        self.k = k
        p = k // 2
        self.conv = nn.Conv3d(i, o, k, stride=stride, padding=(0, p, p))

    def forward(self, x):
        if self.k > 1:  # repeat the first frame backwards in time; never touch the future
            x = torch.cat([x[:, :, :1].expand(-1, -1, self.k - 1, -1, -1), x], 2)
        return self.conv(x)


class Res(nn.Module):
    def __init__(self, c):
        super().__init__()
        self.net = nn.Sequential(RMSNorm(c), nn.SiLU(), CausalConv3d(c, c), RMSNorm(c), nn.SiLU(), CausalConv3d(c, c))
        nn.init.zeros_(self.net[-1].conv.weight)
        nn.init.zeros_(self.net[-1].conv.bias)

    def forward(self, x):
        return x + self.net(x)


class Down(nn.Module):
    """Half the resolution in t, h, w. The shortcut folds each 2x2x2 cell into channels, so detail can reach
    the latent without the convolutions having to discover how to carry it (residual autoencoding, as in Wan 2.2)."""

    def __init__(self, i, o):
        super().__init__()
        self.o, self.conv = o, CausalConv3d(i, o, stride=(2, 2, 2))

    def forward(self, x):
        y = self.conv(x)
        x = torch.cat([x[:, :, :1], x], 2)                      # frame 0 pairs with itself
        b, c, t, h, w = x.shape
        x = x.view(b, c, t // 2, 2, h // 2, 2, w // 2, 2).permute(0, 1, 3, 5, 7, 2, 4, 6).flatten(1, 4)
        return y + x.unflatten(1, (self.o, -1)).mean(2)


class Up(nn.Module):
    """2x space; 1 + k frames -> 1 + 2k frames (the first frame stays a single frame)."""

    def __init__(self, i, o):
        super().__init__()
        self.o, self.conv = o, CausalConv3d(i, o)

    def forward(self, x):
        b, c, t, h, w = x.shape
        s = x.repeat_interleave(self.o * 8 // c, 1).view(b, self.o, 2, 2, 2, t, h, w)
        s = s.permute(0, 1, 5, 2, 6, 3, 7, 4).reshape(b, self.o, 2 * t, 2 * h, 2 * w)[:, :, 1:]
        x = x.repeat_interleave(2, 2)[:, :, 1:]
        x = x.repeat_interleave(2, 3).repeat_interleave(2, 4)
        return self.conv(x) + s


class VideoVAE(nn.Module):
    def __init__(self, cfg: VAEConfig):
        super().__init__()
        self.cfg = cfg
        c1, c2, c3 = cfg.base, cfg.base * 2, cfg.base * 4
        p = cfg.patch
        blocks = lambda c: [Res(c) for _ in range(cfg.res_blocks)]
        self.enc = nn.Sequential(
            CausalConv3d(3 * p * p, c1), *blocks(c1),
            Down(c1, c2), *blocks(c2),
            Down(c2, c3), *blocks(c3), Res(c3),
            RMSNorm(c3), nn.SiLU(), CausalConv3d(c3, 2 * cfg.z_dim))
        self.dec = nn.Sequential(
            CausalConv3d(cfg.z_dim, c3), Res(c3), *blocks(c3),
            Up(c3, c2), *blocks(c2), Res(c2),
            Up(c2, c1), *blocks(c1), Res(c1),
            RMSNorm(c1), nn.SiLU(), CausalConv3d(c1, 3 * p * p))
        with torch.no_grad():
            self.enc[-1].conv.bias[cfg.z_dim:] = -6             # start nearly noise-free, or early signal drowns
        self.register_buffer("mean", torch.zeros(1, cfg.z_dim, 1, 1, 1))
        self.register_buffer("std", torch.ones(1, cfg.z_dim, 1, 1, 1))

    def moments(self, x):
        """x: (B, 3, 1 + 4k, H, W) in [-1, 1]."""
        if (x.shape[2] - 1) % 4 or x.shape[3] % self.cfg.spatial or x.shape[4] % self.cfg.spatial:
            raise ValueError(f"need 1+4k frames and H, W divisible by {self.cfg.spatial}, got {tuple(x.shape)}")
        p = self.cfg.patch
        b, c, t, h, w = x.shape
        x = x.view(b, c, t, h // p, p, w // p, p).permute(0, 1, 4, 6, 2, 3, 5).flatten(1, 3)
        mu, logvar = self.enc(x).chunk(2, 1)
        return mu, logvar.clamp(-20, 10)

    def _decode(self, z):
        p = self.cfg.patch
        x = self.dec(z)
        b, _, t, h, w = x.shape
        return x.view(b, 3, p, p, t, h, w).permute(0, 1, 4, 5, 2, 6, 3).reshape(b, 3, t, h * p, w * p)

    def forward(self, x):
        mu, logvar = self.moments(x)
        z = mu + torch.randn_like(mu) * (0.5 * logvar).exp()
        return self._decode(z), mu, logvar

    def encode(self, x):
        """Normalised latents, the space the diffusion model lives in."""
        return (self.moments(x)[0] - self.mean) / self.std

    def decode(self, z):
        return self._decode(z * self.std + self.mean).clamp(-1, 1)
