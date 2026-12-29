import json
import math
import os
import time

import torch
import torch.distributed as dist


def setup():
    """Single process by default; `torchrun --nproc_per_node=N` turns on DDP."""
    world = int(os.environ.get("WORLD_SIZE", 1))
    cuda = torch.cuda.is_available()
    if world > 1:
        dist.init_process_group("nccl" if cuda else "gloo")
    rank = int(os.environ.get("RANK", 0))
    dev = torch.device(f"cuda:{os.environ.get('LOCAL_RANK', 0)}" if cuda else "cpu")
    return rank, world, dev


def wrap(module, world, dev):
    if world == 1:
        return module
    ids = [dev.index] if dev.type == "cuda" else None
    return torch.nn.parallel.DistributedDataParallel(module, device_ids=ids, find_unused_parameters=True)


def fraction_done(step, steps, t0, minutes, world, dev):
    """Progress by steps or by the clock. Rank 0's clock decides, so every process stops on the same step."""
    f = max(step / steps, (time.time() - t0) / 60 / minutes if minutes else 0)
    if world > 1:
        t = torch.tensor(f, dtype=torch.float64, device=dev)
        dist.broadcast(t, 0)
        f = float(t)
    return f


def cosine_lr(step, total, peak, warmup=200, floor=0.05):
    if step < warmup:
        return peak * (step + 1) / warmup
    p = (step - warmup) / max(1, total - warmup)
    return peak * (floor + (1 - floor) * 0.5 * (1 + math.cos(math.pi * p)))


class EMA:
    def __init__(self, module, decay=0.999):
        self.decay = decay
        self.shadow = {k: v.detach().clone() for k, v in module.state_dict().items()}

    @torch.no_grad()
    def update(self, module, step):
        d = min(self.decay, (1 + step) / (10 + step))
        for k, v in module.state_dict().items():
            if v.dtype.is_floating_point:
                self.shadow[k].lerp_(v, 1 - d)
            else:
                self.shadow[k].copy_(v)


class Log:
    def __init__(self, path, every=50):
        self.f, self.every, self.t, self.acc, self.n = open(path, "a"), every, time.time(), {}, 0

    def __call__(self, step, **kv):
        for k, v in kv.items():
            self.acc[k] = self.acc.get(k, 0.0) + float(v.detach() if hasattr(v, "detach") else v)
        self.n += 1
        if step % self.every == 0:
            row = {"step": step, "sec": round(time.time() - self.t, 1), **{k: round(v / self.n, 5) for k, v in self.acc.items()}}
            print(json.dumps(row), flush=True)
            self.f.write(json.dumps(row) + "\n")
            self.f.flush()
            self.acc, self.n = {}, 0
