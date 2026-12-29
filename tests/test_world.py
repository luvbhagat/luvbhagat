import numpy as np

from kinema.data import world as W
from kinema.train.evaluate import score, summarise


def test_oracle_reads_ground_truth():
    """The evaluation is only worth quoting if it scores real renders near 100%."""
    r = np.random.default_rng(1)
    rows = []
    for _ in range(80):
        s = W.random_shot(r)
        c = W.render([s], r)
        rows.append(score(s, c.video, c.audio))
    assert min(summarise(rows).values()) > 0.97


def test_oracle_rejects_the_wrong_clip():
    r = np.random.default_rng(2)
    shots = [W.random_shot(r) for _ in range(60)]
    clips = [W.render([s], r) for s in shots]
    m = summarise([score(s, c.video, c.audio) for s, c in zip(shots, clips[1:] + clips[:1])])
    assert m["color"] < 0.35 and m["motion"] < 0.45 and m["shape"] < 0.6


def test_every_caption_word_is_in_the_vocabulary():
    r = np.random.default_rng(3)
    from kinema.model.text import WordTokenizer
    t = WordTokenizer(W.VOCAB, 32)
    for _ in range(200):
        s = W.random_shot(r)
        assert not t.unknown(s.caption()) and not t.unknown(s.caption(by_reference=True))
