"""Dual-stream audio-video diffusion transformer.

Where each idea comes from (see docs/RESEARCH.md):
  * spatial layers = MMDiT over one frame plus text; temporal layers = video-only attention over all
    frames inside a spatial window                                               Seedance 1.0, sec 2.2
  * first/last frame, extension: clean latents and a binary mask concatenated on channels   Seedance 1.0
  * per-shot captions, each frame only sees the global caption and its own shot's caption   Seedance 1.0
  * narrower audio stream joined by bidirectional cross-attention with time-only RoPE        LTX-2
  * one shared AdaLN MLP plus a learned per-block offset                          Wan 2.1 / PixArt-alpha
  * references enter as extra clean "frames" at their own negative time positions
"""
import math

import torch
import torch.nn as nn
import torch.nn.functional as F
from torch.utils.checkpoint import checkpoint

from .config import DiTConfig

FRAMES_PER_LATENT = 4


def rope(pos, dim, axes):
    """pos: (..., n_axes) -> (cos, sin) of shape (..., dim/2). `axes` splits dim/2 between position axes."""
    out = []
    for i, d in enumerate(axes):
        if d:
            f = 100.0 ** (-torch.arange(d, device=pos.device, dtype=torch.float32) / d)
            out.append(pos[..., i:i + 1].float() * f)
    a = torch.cat(out, -1)
    return a.cos(), a.sin()


def rotate(x, cs):
    c, s = (r.unsqueeze(-3).to(x.dtype) for r in cs)  # broadcast over heads
    a, b = x[..., 0::2], x[..., 1::2]
    return torch.stack([a * c - b * s, a * s + b * c], -1).flatten(-2)


def timestep_embedding(t, dim=256):
    f = torch.exp(-math.log(10000) * torch.arange(dim // 2, device=t.device, dtype=torch.float32) / (dim // 2))
    a = t.float()[:, None] * 1000 * f
    return torch.cat([a.cos(), a.sin()], -1)


class QKV(nn.Module):
    """Projections with RMS-normalised q and k, which keeps attention logits bounded during training."""

    def __init__(self, dim, heads, inner=None):
        super().__init__()
        inner = inner or dim
        self.h = heads
        self.q, self.kv = nn.Linear(dim, inner), nn.Linear(dim, inner * 2)
        self.nq, self.nk = nn.RMSNorm(inner // heads, eps=1e-6), nn.RMSNorm(inner // heads, eps=1e-6)

    def split(self, x):
        return x.unflatten(-1, (self.h, -1)).transpose(-2, -3)

    def query(self, x):
        return self.nq(self.split(self.q(x)))

    def keyval(self, x):
        k, v = self.kv(x).chunk(2, -1)
        return self.nk(self.split(k)), self.split(v)


def merge(x):
    return x.transpose(-2, -3).flatten(-2)


def mlp(d, r):
    return nn.Sequential(nn.Linear(d, int(d * r)), nn.GELU("tanh"), nn.Linear(int(d * r), d))


def mod(x, shift, scale):
    return x * (1 + scale) + shift


class Block(nn.Module):
    """One spatial MMDiT layer, one temporal window layer, one audio layer, one audio<->video exchange."""

    def __init__(self, c: DiTConfig):
        super().__init__()
        d, a, self.window = c.dim, c.audio_dim, c.window
        ln = lambda n: nn.LayerNorm(n, elementwise_affine=False, eps=1e-6)
        # spatial: separate weights for video and text, joint attention
        self.v_n1, self.v_attn, self.v_out = ln(d), QKV(d, c.heads), nn.Linear(d, d)
        self.v_n2, self.v_mlp = ln(d), mlp(d, c.mlp_ratio)
        self.x_n1, self.x_attn, self.x_out = ln(d), QKV(d, c.heads), nn.Linear(d, d)
        self.x_n2, self.x_mlp = ln(d), mlp(d, c.mlp_ratio)
        # temporal
        self.t_n1, self.t_attn, self.t_out = ln(d), QKV(d, c.heads), nn.Linear(d, d)
        self.t_n2, self.t_mlp = ln(d), mlp(d, c.mlp_ratio)
        # audio: self-attention over audio with text keys appended
        self.a_n1, self.a_attn, self.a_out = ln(a), QKV(a, c.audio_heads), nn.Linear(a, a)
        self.a_text = nn.Linear(d, a)
        self.a_n2, self.a_mlp = ln(a), mlp(a, c.mlp_ratio)
        # audio <-> video cross-attention in the audio width
        self.av_nv, self.av_na = ln(d), ln(a)
        self.v_from_a_q, self.v_from_a_kv = QKV(d, c.audio_heads, a), QKV(a, c.audio_heads)
        self.a_from_v_q, self.a_from_v_kv = QKV(a, c.audio_heads), QKV(d, c.audio_heads, a)
        self.v_from_a_out, self.a_from_v_out = nn.Linear(a, d), nn.Linear(a, a)
        # AdaLN offsets: video 13 = spatial(6) + temporal(6) + cross gate, text 6, audio 7 = self(6) + cross gate
        self.v_ada = nn.Parameter(torch.randn(1, 13, d) / d ** 0.5)
        self.x_ada = nn.Parameter(torch.randn(1, 6, d) / d ** 0.5)
        self.a_ada = nn.Parameter(torch.randn(1, 7, a) / a ** 0.5)

    def forward(self, v, x, a, tv, tx, ta, ctx):
        """v (B,T,H,W,D) video, x (B,L,D) text, a (B,N,A) audio."""
        B, T, H, W, D = v.shape
        S = H * W
        vm = (self.v_ada + tv).unbind(1)
        xm = (self.x_ada + tx).unbind(1)
        am = (self.a_ada + ta).unbind(1)
        e = lambda m: m[:, None]              # (B,1,D), for flat token sequences
        f = lambda m: m[:, None, None]        # (B,1,1,D), for (B,T,S,D)

        # --- spatial: each frame attends to itself and to the text it is allowed to see
        h = v.flatten(2, 3)
        n = mod(self.v_n1(h), f(vm[0]), f(vm[1]))
        nx = mod(self.x_n1(x), e(xm[0]), e(xm[1]))
        qv, (kv, vv) = rotate(self.v_attn.query(n), ctx["rs"]), self.v_attn.keyval(n)
        qx, (kx, vx) = rotate(self.x_attn.query(nx), ctx["rx"]), self.x_attn.keyval(nx)
        kv, kx = rotate(kv, ctx["rs"]), rotate(kx, ctx["rx"])
        rep = lambda z: z[:, None].expand(-1, T, -1, -1, -1)
        q = torch.cat([qv, rep(qx)], -2)
        k = torch.cat([kv, rep(kx)], -2)
        val = torch.cat([vv, rep(vx)], -2)
        o = merge(F.scaled_dot_product_attention(q, k, val, attn_mask=ctx["ms"]))
        h = h + f(vm[2]) * self.v_out(o[:, :, :S])
        h = h + f(vm[5]) * self.v_mlp(mod(self.v_n2(h), f(vm[3]), f(vm[4])))
        # the text update is averaged over the frames that can see each token
        w = ctx["frame_text"].to(o.dtype)
        ox = (o[:, :, S:] * w[..., None]).sum(1) / w.sum(1).clamp(min=1)[..., None]
        x = x + e(xm[2]) * self.x_out(ox)
        x = x + e(xm[5]) * self.x_mlp(mod(self.x_n2(x), e(xm[3]), e(xm[4])))

        # --- temporal: all frames, inside a spatial window
        P = self.window
        wh, ww = min(P, H), min(P, W)
        g = h.view(B, T, H // wh, wh, W // ww, ww, D).permute(0, 2, 4, 1, 3, 5, 6).reshape(B, -1, T * wh * ww, D)
        n = mod(self.t_n1(g), f(vm[6]), f(vm[7]))
        k, val = self.t_attn.keyval(n)
        o = F.scaled_dot_product_attention(rotate(self.t_attn.query(n), ctx["rt"]), rotate(k, ctx["rt"]), val)
        g = g + f(vm[8]) * self.t_out(merge(o))
        g = g + f(vm[11]) * self.t_mlp(mod(self.t_n2(g), f(vm[9]), f(vm[10])))
        v = g.view(B, H // wh, W // ww, T, wh, ww, D).permute(0, 3, 1, 4, 2, 5, 6).reshape(B, T, H, W, D)

        # --- audio self-attention, text as extra keys
        n = mod(self.a_n1(a), e(am[0]), e(am[1]))
        k, val = self.a_attn.keyval(n)
        kt, vt = self.a_attn.keyval(self.a_text(x))
        o = F.scaled_dot_product_attention(rotate(self.a_attn.query(n), ctx["ra"]),
                                           torch.cat([rotate(k, ctx["ra"]), kt], -2), torch.cat([val, vt], -2),
                                           attn_mask=ctx["ma"])
        a = a + e(am[2]) * self.a_out(merge(o))

        # --- audio <-> video, aligned in time only
        if ctx["av"]:
            fv, fa = self.av_nv(v.flatten(1, 3)), self.av_na(a)
            k, val = self.v_from_a_kv.keyval(fa)
            ov = F.scaled_dot_product_attention(rotate(self.v_from_a_q.query(fv), ctx["rvt"]), rotate(k, ctx["rat"]), val)
            k, val = self.a_from_v_kv.keyval(fv)
            oa = F.scaled_dot_product_attention(rotate(self.a_from_v_q.query(fa), ctx["rat"]), rotate(k, ctx["rvt"]), val)
            v = v + (e(vm[12]) * self.v_from_a_out(merge(ov))).view_as(v)
            a = a + e(am[6]) * self.a_from_v_out(merge(oa))
        a = a + e(am[5]) * self.a_mlp(mod(self.a_n2(a), e(am[3]), e(am[4])))
        return v, x, a


class KinemaDiT(nn.Module):
    def __init__(self, cfg: DiTConfig):
        super().__init__()
        self.cfg = c = cfg
        self.grad_checkpoint = False
        self.v_in = nn.Linear(2 * c.z_dim + 1, c.dim)       # noisy latent | clean conditioning latent | mask
        self.a_in = nn.Linear(c.audio_channels, c.audio_dim)
        self.x_in = nn.Sequential(nn.LayerNorm(c.text_dim), nn.Linear(c.text_dim, c.dim), nn.GELU("tanh"), nn.Linear(c.dim, c.dim))
        emb = lambda o: nn.Sequential(nn.Linear(256, o), nn.SiLU(), nn.Linear(o, o))
        self.t_v, self.t_a = emb(c.dim), emb(c.audio_dim)
        self.ada_v = nn.Sequential(nn.SiLU(), nn.Linear(c.dim, 13 * c.dim))
        self.ada_x = nn.Sequential(nn.SiLU(), nn.Linear(c.dim, 6 * c.dim))
        self.ada_a = nn.Sequential(nn.SiLU(), nn.Linear(c.audio_dim, 7 * c.audio_dim))
        self.blocks = nn.ModuleList(Block(c) for _ in range(c.depth))
        self.v_norm = nn.LayerNorm(c.dim, elementwise_affine=False, eps=1e-6)
        self.a_norm = nn.LayerNorm(c.audio_dim, elementwise_affine=False, eps=1e-6)
        self.v_final, self.a_final = nn.Linear(c.dim, 2 * c.dim), nn.Linear(c.audio_dim, 2 * c.audio_dim)
        self.v_out, self.a_out = nn.Linear(c.dim, c.z_dim), nn.Linear(c.audio_dim, c.audio_channels)
        for m in (self.ada_v[1], self.ada_x[1], self.ada_a[1], self.v_final, self.a_final, self.v_out, self.a_out):
            nn.init.zeros_(m.weight)
            nn.init.zeros_(m.bias)

    def _context(self, B, T, H, W, N, L, text_mask, text_shot, frame_shot, n_ref, av, audio_rate, dev):
        c = self.cfg
        hd, ad = c.dim // c.heads // 2, c.audio_dim // c.audio_heads // 2
        sp = hd * 3 // 8
        axes = (hd - 2 * sp, sp, sp)
        k = torch.arange(T - n_ref, device=dev, dtype=torch.float32)
        time = (k * FRAMES_PER_LATENT - 1.5).clamp(min=0)            # centre of each latent, in video frames
        ref = -20.0 * torch.arange(1, n_ref + 1, device=dev, dtype=torch.float32)
        time = torch.cat([time, ref])
        gy, gx = torch.meshgrid(torch.arange(H, device=dev), torch.arange(W, device=dev), indexing="ij")
        pos = torch.stack([time[:, None, None].expand(T, H, W), gy.expand(T, H, W).float(), gx.expand(T, H, W).float()], -1)
        tp = (max(H, W) + torch.arange(L, device=dev, dtype=torch.float32))[:, None].expand(L, 3)   # MM-RoPE text axis
        P = c.window
        wh, ww = min(P, H), min(P, W)
        if H % wh or W % ww:
            raise ValueError(f"latent size {H}x{W} must be divisible by the temporal window {P}")
        pt = pos.view(T, H // wh, wh, W // ww, ww, 3).permute(1, 3, 0, 2, 4, 5).reshape(-1, T * wh * ww, 3)

        # which text tokens each frame may see: shot -1 = global caption, references see everything
        see = (text_shot[:, None] < 0) | (text_shot[:, None] == frame_shot[:, :, None]) | (frame_shot[:, :, None] < 0)
        see = see & text_mask[:, None]                                # (B, T, L)
        S = H * W
        ms = torch.zeros(B, T, 1, S + L, S + L, dtype=torch.bool, device=dev)
        ms[..., :S] = True
        ms[:, :, 0, :S, S:] = see[:, :, None]
        ms[:, :, 0, S:, S:] = see[:, :, None]
        aud_t = (torch.arange(N, device=dev, dtype=torch.float32) + 0.5) * audio_rate
        ma = torch.cat([torch.ones(B, N, dtype=torch.bool, device=dev), text_mask], 1)[:, None, None]
        return dict(
            rs=rope(pos.flatten(1, 2)[None], c.dim, axes), rx=rope(tp[None], c.dim, axes), rt=rope(pt[None], c.dim, axes),
            ra=rope(aud_t[None, :, None], c.audio_dim, (ad,)), rat=rope(aud_t[None, :, None], c.audio_dim, (ad,)),
            rvt=rope(pos[..., :1].flatten(0, 2)[None], c.audio_dim, (ad,)),
            ms=ms, ma=ma, frame_text=see, av=av)

    def forward(self, z, a, t_v, t_a, text, text_mask, cond=None, cond_mask=None, refs=None,
                text_shot=None, frame_shot=None, av=True, audio_rate=0.5):
        """Predict flow velocity for video latents z (B,C,T,H,W) and audio tokens a (B,N,A).

        cond / cond_mask (B,C,T,H,W) / (B,T): known clean latents, e.g. a first frame, last frame or clip to extend.
        refs (B,C,R,H,W): identity references. text_shot (B,L), frame_shot (B,T): shot index, -1 = global.
        audio_rate: video frames per audio token.
        """
        B, C, T, H, W = z.shape
        L, dev = text.shape[1], z.device
        if cond is None:
            cond, cond_mask = torch.zeros_like(z), torch.zeros(B, T, device=dev)
        if text_shot is None:
            text_shot = torch.full((B, L), -1, device=dev)
        if frame_shot is None:
            frame_shot = torch.zeros(B, T, dtype=torch.long, device=dev)
        m = cond_mask[:, None, :, None, None].to(z.dtype).expand(-1, 1, -1, H, W)
        h = torch.cat([z, cond * m, m], 1)
        R = 0
        if refs is not None:
            R = refs.shape[2]
            h = torch.cat([h, torch.cat([torch.zeros_like(refs), refs, torch.ones_like(refs[:, :1])], 1)], 2)
            frame_shot = torch.cat([frame_shot, torch.full((B, R), -1, device=dev)], 1)
        ctx = self._context(B, T + R, H, W, a.shape[1], L, text_mask, text_shot, frame_shot, R, av, audio_rate, dev)

        v, a, x = self.v_in(h.permute(0, 2, 3, 4, 1)), self.a_in(a), self.x_in(text)
        ev, ea = self.t_v(timestep_embedding(t_v)), self.t_a(timestep_embedding(t_a))
        tv, tx, ta = (f(e).unflatten(-1, (n, -1)) for f, e, n in
                      ((self.ada_v, ev, 13), (self.ada_x, ev, 6), (self.ada_a, ea, 7)))
        for b in self.blocks:
            if self.grad_checkpoint and self.training:
                v, x, a = checkpoint(b, v, x, a, tv, tx, ta, ctx, use_reentrant=False)
            else:
                v, x, a = b(v, x, a, tv, tx, ta, ctx)
        s, g = self.v_final(ev)[:, None, None, None].chunk(2, -1)
        v = self.v_out(mod(self.v_norm(v[:, :T]), s, g)).permute(0, 4, 1, 2, 3)
        s, g = self.a_final(ea)[:, None].chunk(2, -1)
        return v, self.a_out(mod(self.a_norm(a), s, g))
