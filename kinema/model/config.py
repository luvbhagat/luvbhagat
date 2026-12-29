from dataclasses import asdict, dataclass, fields


@dataclass
class VAEConfig:
    """Causal video autoencoder. (1 + 4k, H, W) pixels -> (1 + k, H/s, W/s) latents, s = patch * 4."""
    base: int = 32
    z_dim: int = 16
    patch: int = 2          # pixel-unshuffle factor; 2 -> 4x8x8 compression, 4 -> 4x16x16 (Seedance 1.0 / Wan 2.2)
    res_blocks: int = 1

    @property
    def spatial(self) -> int:
        return self.patch * 4


@dataclass
class DiTConfig:
    z_dim: int = 16
    dim: int = 256
    depth: int = 6          # number of (spatial MMDiT + temporal window) pairs
    heads: int = 4
    window: int = 4         # temporal layers attend over all frames inside window x window latent patches
    audio_dim: int = 128
    audio_heads: int = 4
    audio_channels: int = 128   # 4 log-mel frames x 32 bins per token
    text_dim: int = 128     # width of the incoming text features (4096 for umT5-xxl)
    mlp_ratio: float = 4.0

    def to_dict(self):
        return asdict(self)


@dataclass
class TextConfig:
    dim: int = 128
    depth: int = 2
    heads: int = 4
    max_len: int = 32       # per shot


# `nano` is the one trained in this repository. The others are the same code at sizes that need a GPU cluster.
PRESETS = {
    "nano": dict(vae=VAEConfig(), dit=DiTConfig(dim=192, depth=5, heads=4, audio_dim=96, audio_heads=4), text=TextConfig(max_len=18)),
    "small": dict(vae=VAEConfig(base=96, z_dim=48, patch=4, res_blocks=2),
                  dit=DiTConfig(z_dim=48, dim=1536, depth=15, heads=12, window=8, audio_dim=768,
                                audio_heads=12, text_dim=4096),
                  text=None),
    "large": dict(vae=VAEConfig(base=160, z_dim=48, patch=4, res_blocks=2),
                  dit=DiTConfig(z_dim=48, dim=4096, depth=20, heads=32, window=8, audio_dim=2048,
                                audio_heads=32, text_dim=4096),
                  text=None),
}


def from_dict(cls, d):
    names = {f.name for f in fields(cls)}
    return cls(**{k: v for k, v in d.items() if k in names})
