"""Log-mel audio tokens and their inverse.

A token is 4 mel frames x 32 bins, i.e. 16 tokens per second at 8 kHz. The mel is inverted with
Griffin-Lim: adequate for effects and tones, not for speech. A production model needs a learned audio
VAE plus a neural vocoder (LTX-2 uses HiFi-GAN); `encode`/`decode` is the seam where one plugs in.
"""
import math

import torch

SR, HOP, N_FFT, BINS, GROUP = 8000, 125, 512, 32, 4
CHANNELS = BINS * GROUP
TOKENS_PER_SECOND = SR / HOP / GROUP


def _mel_bank():
    mel = lambda f: 2595 * math.log10(1 + f / 700)
    inv = lambda m: 700 * (10 ** (m / 2595) - 1)
    pts = [inv(mel(40) + (mel(SR / 2) - mel(40)) * i / (BINS + 1)) for i in range(BINS + 2)]
    f = torch.linspace(0, SR / 2, N_FFT // 2 + 1)
    return torch.stack([torch.clamp(torch.minimum((f - a) / (b - a), (c - f) / (c - b)), min=0)
                        for a, b, c in zip(pts, pts[1:], pts[2:])])


BANK = _mel_bank()
BANK_INV = torch.linalg.pinv(BANK)
WIN = torch.hann_window(N_FFT)
LO, HI = -9.0, 5.0      # log-mel range mapped to [-1, 1]


def encode(wav):
    """(B, samples) -> (B, N, CHANNELS)."""
    n = wav.shape[-1] // (HOP * GROUP)
    s = torch.stft(wav, N_FFT, HOP, window=WIN, center=True, return_complex=True).abs()[..., : n * GROUP]
    m = torch.log(torch.einsum("mf,bft->bmt", BANK, s) + math.exp(LO)).clamp(LO, HI)
    m = (m - LO) / (HI - LO) * 2 - 1
    return m.transpose(1, 2).reshape(wav.shape[0], n, CHANNELS)


def decode(tok, iters=48):
    """(B, N, CHANNELS) -> (B, N * GROUP * HOP) waveform."""
    b, n, _ = tok.shape
    m = tok.float().clamp(-1, 1).reshape(b, n * GROUP, BINS).transpose(1, 2)
    m = torch.exp((m + 1) / 2 * (HI - LO) + LO) - math.exp(LO)
    mag = torch.einsum("fm,bmt->bft", BANK_INV, m).clamp(min=0)
    mag = torch.cat([mag, mag[..., -1:]], -1)
    length = n * GROUP * HOP
    g = torch.Generator().manual_seed(0)
    ph = torch.exp(2j * math.pi * torch.rand(mag.shape, generator=g))
    prev = torch.zeros_like(ph)
    for _ in range(iters):      # fast Griffin-Lim
        w = torch.istft(mag * ph, N_FFT, HOP, window=WIN, length=length)
        s = torch.stft(w, N_FFT, HOP, window=WIN, return_complex=True)
        ph = s - 0.99 / 1.99 * prev
        ph, prev = ph / ph.abs().clamp(min=1e-8), s
    w = torch.istft(mag * ph, N_FFT, HOP, window=WIN, length=length)
    return w / w.abs().amax(-1, keepdim=True).clamp(min=1.0)
