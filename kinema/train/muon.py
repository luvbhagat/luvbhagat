"""Muon for weight matrices and convolution kernels, AdamW for everything else.

Muon replaces each matrix update by its nearest orthogonal matrix, so small singular directions learn as fast as
large ones. On the networks here it reaches a given loss in far fewer steps than AdamW (numbers in docs/RESEARCH.md).
"""
import torch


@torch.no_grad()
def orthogonalise(g, steps=5):
    """Newton-Schulz iteration towards U V^T of g's SVD."""
    x = g.flatten(1)
    tall = x.shape[0] > x.shape[1]
    x = (x.T if tall else x)
    x = x / x.norm().clamp(min=1e-8)
    for _ in range(steps):
        y = x @ x.T
        x = 3.4445 * x + (-4.7750 * y + 2.0315 * y @ y) @ x
    return (x.T if tall else x).reshape(g.shape)


class Muon(torch.optim.Optimizer):
    """`skip`: parameters that must stay with AdamW (embeddings, output layers, modulation)."""

    def __init__(self, params, lr=2e-2, adam_lr=1e-3, momentum=0.95, betas=(0.9, 0.99), weight_decay=0.01, skip=()):
        skip = {id(p) for p in skip}
        params = [p for p in params if p.requires_grad]
        matrix = lambda p: p.dim() >= 2 and min(p.shape[0], p[0].numel()) >= 8 and id(p) not in skip
        groups = [dict(params=[p for p in params if matrix(p)], muon=True, lr=lr),
                  dict(params=[p for p in params if not matrix(p)], muon=False, lr=adam_lr)]
        super().__init__([g for g in groups if g["params"]], dict(momentum=momentum, betas=betas, weight_decay=weight_decay))
        for g in self.param_groups:
            g["peak"] = g["lr"]

    def scale_lr(self, k):
        for g in self.param_groups:
            g["lr"] = g["peak"] * k

    @torch.no_grad()
    def step(self):
        for g in self.param_groups:
            lr, (b1, b2) = g["lr"], g["betas"]
            for p in g["params"]:
                if p.grad is None:
                    continue
                s = self.state[p]
                if g["muon"]:
                    m = s.setdefault("m", torch.zeros_like(p))
                    m.mul_(g["momentum"]).add_(p.grad)
                    u = orthogonalise(p.grad + g["momentum"] * m)
                    p.mul_(1 - lr * g["weight_decay"])
                    p.add_(u, alpha=-lr * max(1.0, p.shape[0] / p[0].numel()) ** 0.5)
                else:
                    if not s:
                        s.update(m=torch.zeros_like(p), v=torch.zeros_like(p), t=0)
                    s["t"] += 1
                    s["m"].lerp_(p.grad, 1 - b1)
                    s["v"].mul_(b2).addcmul_(p.grad, p.grad, value=1 - b2)
                    d = (s["v"] / (1 - b2 ** s["t"])).sqrt_().add_(1e-8)
                    if p.dim() > 1:
                        p.mul_(1 - lr * g["weight_decay"])
                    p.addcdiv_(s["m"], d, value=-lr / (1 - b1 ** s["t"]))
