import os

from .hosted import Kling, Seedance
from .native import Native
from .wan import from_env as wan_from_env


def engines(ckpt=None):
    es = [Seedance(), Kling(), wan_from_env(), Native(ckpt or os.environ.get("KINEMA_CKPT", "runs/nano"))]
    return {e.id: e for e in es}
