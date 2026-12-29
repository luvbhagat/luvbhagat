"""Text conditioning.

`nano` learns a small word-level encoder jointly with the diffusion model. Larger presets take
features from a frozen multilingual encoder (umT5-xxl, as in Wan) through `UMT5Features`.
"""
import re

import torch
import torch.nn as nn

from .config import TextConfig

PAD, UNK = 0, 1


class WordTokenizer:
    def __init__(self, vocab, max_len):
        self.vocab, self.max_len = list(vocab), max_len
        self.ids = {w: i + 2 for i, w in enumerate(self.vocab)}

    def __len__(self):
        return len(self.vocab) + 2

    @staticmethod
    def words(s):
        return re.findall(r"[a-z0-9]+", s.lower())

    def unknown(self, s):
        """Words this model has never seen; the studio warns about them instead of ignoring them silently."""
        return sorted({w for w in self.words(s) if w not in self.ids})

    def __call__(self, texts):
        out = torch.zeros(len(texts), self.max_len, dtype=torch.long)
        for i, t in enumerate(texts):
            ids = [self.ids.get(w, UNK) for w in self.words(t)][: self.max_len]
            out[i, : len(ids)] = torch.tensor(ids, dtype=torch.long)
        return out


class TextEncoder(nn.Module):
    def __init__(self, cfg: TextConfig, vocab_size: int):
        super().__init__()
        self.emb = nn.Embedding(vocab_size, cfg.dim)
        self.pos = nn.Parameter(torch.randn(1, cfg.max_len, cfg.dim) * 0.02)
        layer = nn.TransformerEncoderLayer(cfg.dim, cfg.heads, cfg.dim * 4, 0.0, "gelu", batch_first=True, norm_first=True)
        self.net = nn.TransformerEncoder(layer, cfg.depth, enable_nested_tensor=False)
        self.norm = nn.LayerNorm(cfg.dim)
        self.null = nn.Parameter(torch.randn(1, 1, cfg.dim) * 0.02)  # the "no prompt" token used by CFG

    def forward(self, ids):
        """Returns (features, valid-token mask). An empty prompt becomes the learned null token."""
        mask = ids != PAD
        empty = ~mask.any(1)
        mask = mask.clone()
        mask[empty, 0] = True
        x = self.emb(ids) + self.pos[:, : ids.shape[1]]
        x = torch.where(empty[:, None, None], self.null.expand_as(x), x)
        return self.norm(self.net(x, src_key_padding_mask=~mask)), mask


class UMT5Features:
    """Frozen umT5 features for the larger presets."""

    def __init__(self, path, device="cpu", dtype=torch.bfloat16, max_len=512):
        from transformers import AutoTokenizer, UMT5EncoderModel
        self.tok = AutoTokenizer.from_pretrained(path, subfolder="tokenizer")
        self.model = UMT5EncoderModel.from_pretrained(path, subfolder="text_encoder", dtype=dtype).to(device).eval()
        self.device, self.max_len = device, max_len

    @torch.no_grad()
    def __call__(self, texts):
        t = self.tok(texts, padding=True, truncation=True, max_length=self.max_len, return_tensors="pt").to(self.device)
        return self.model(**t).last_hidden_state, t.attention_mask.bool()
