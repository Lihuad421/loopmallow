"""Original synthetic score grammar for Loopmallow. No song, audio or MIDI input.

Tokens 0 = rest. Lanes 0..2 use three strengths. Melodic lanes store
one-based scale degrees. The two bars share a rhythmic motif, but each can
have a different harmonic root. A mask has token 12 in every lane.
"""
from dataclasses import dataclass
import numpy as np

LENGTH = 32
LIMITS = (4, 4, 4, 9, 8, 12)
WIDTH = 108
MASK = 12
STYLES = ("soda", "garage", "velvet", "prism")


@dataclass(frozen=True)
class Groove:
    kicks: tuple
    claps: tuple
    hats: tuple
    bass: tuple
    keys: tuple
    lead: tuple


PARTS = (
    Groove(
        ((0, 4, 8, 12), (0, 4, 8, 11, 12), (0, 4, 7, 8, 12, 14)),
        (4, 12),
        ((2, 6, 10, 14), (0, 2, 6, 8, 10, 14)),
        ((0, 3, 6, 10, 12), (0, 2, 6, 8, 10, 14)),
        ((0, 6, 10), (2, 6, 10, 14), (0, 3, 8, 11)),
        ((0, 3, 6, 9, 12), (2, 4, 7, 9, 14), (1, 3, 6, 10, 11, 14)),
    ),
    Groove(
        ((0, 7, 10), (0, 6, 10, 15), (0, 3, 8, 10)),
        (4, 12),
        ((0, 2, 6, 7, 8, 10, 14, 15), (2, 5, 6, 9, 10, 14)),
        ((0, 3, 7, 10), (0, 6, 7, 10, 13), (0, 5, 8, 10)),
        ((2, 7, 10), (2, 6, 11, 14), (0, 6, 10, 13)),
        ((2, 3, 6, 10, 15), (0, 5, 7, 10, 11), (1, 2, 6, 10, 13, 15)),
    ),
    Groove(
        ((0, 10), (0, 6, 9), (0, 7, 10, 13)),
        (4, 12),
        ((0, 2, 4, 6, 8, 10, 12, 14), (0, 3, 6, 8, 11, 14)),
        ((0, 7, 10), (0, 6, 9, 14), (0, 3, 10)),
        ((0, 10), (0, 7), (0, 6, 10)),
        ((1, 4, 7, 10), (0, 2, 5, 11, 14), (0, 5, 6, 10, 13)),
    ),
    Groove(
        ((0, 8, 10), (0, 3, 6, 8, 14), (0, 6, 8, 11)),
        (8,),
        ((0, 2, 4, 6, 8, 10, 12, 14), (0, 2, 4, 5, 6, 8, 10, 12, 13, 14)),
        ((0, 6, 10, 14), (0, 3, 8, 12)),
        ((0, 6, 12), (0, 8), (0, 3, 10)),
        ((0, 2, 4, 6, 10, 12, 14), (0, 3, 4, 7, 9, 12), (0, 2, 5, 6, 8, 11, 14)),
    ),
)
# Progressions are a compact source of scale-degree transitions.
PROGRESSIONS = (
    (0, 4, 5, 3),
    (5, 3, 0, 4),
    (0, 2, 3, 4),
    (3, 4, 2, 5),
    (0, 5, 1, 4),
    (5, 2, 1, 3),
    (0, 0, 3, 4),
    (3, 4, 5, 5),
    (0, 6, 5, 3),
)


def make_bank(n, seed):
    rng = np.random.default_rng(seed)
    styles = rng.integers(4, size=n)
    energy = rng.random(n, dtype=np.float32)
    progressions = np.asarray(PROGRESSIONS, dtype=np.int64)
    chord_index = rng.integers(0, len(progressions), n)
    starts = rng.integers(0, 4, n)
    roots = progressions[chord_index[:, None], (starts[:, None] + [0, 1]) % 4]
    s = np.zeros((n, 2, 16, 6), dtype=np.int64)
    # Sample paired grooves, then vary ornaments, velocity and melodic contour.
    rnd = rng.random((n, 2, 16, 12), dtype=np.float32)
    for i, style in enumerate(styles):
        g = PARTS[style]
        choices = [g.kicks, (g.claps,), g.hats, g.bass, g.keys, g.lead]
        for lane, menu in enumerate(choices):
            pattern = menu[rng.integers(len(menu))]
            s[i, :, pattern, lane] = 1
    x = s.reshape(n, 32, 6)
    u = rnd.reshape(n, 32, 12)
    j = np.arange(32)[None, :] % 16
    e = energy[:, None]
    root = np.repeat(roots, 16, axis=1)
    x[:, :, 0] = np.where(
        x[:, :, 0],
        np.where((j % 8 == 0) | (u[:, :, 0] < 0.46 + e * 0.4), 3, 2),
        np.where((j % 4 != 0) & (u[:, :, 0] < 0.008 + e**2 * 0.121), 1 + (j % 2 == 0) * 1, 0),
    )
    x[:, :, 1] = np.where(
        x[:, :, 1],
        2 + (u[:, :, 1] < 0.74),
        np.where(((j == 3) | (j == 11) | (j == 15) | (j == 6)) & (u[:, :, 1] < e * 0.34), 1, 0),
    )
    for k in [2, 3, 4, 5]:
        omit = (0.036 + 0.24 * (1 - e)) if k != 4 else (0.018 + 0.034 * (1 - e))
        x[:, :, k] *= u[:, :, k] > omit
        extra = [0, 0, 0.32, 0.09, 0.025, 0.19][k]
        x[:, :, k] |= u[:, :, k] < extra * e**1.8
    x[:, 0, 0] = 3
    x[:, 0, 3] = 1
    # Hats accent the offbeat and answer the snare.
    x[:, :, 2] *= (
        1
        + ((j % 4 == 2) | (u[:, :, 6] < 0.14 + e * 0.3)).astype(int)
        + ((j % 4 == 2) & (u[:, :, 6] < e * 0.48))
    )
    # Bass agrees with the local tonic, with occasional fifths and octaves.
    off = np.where((j == 0) | (u[:, :, 7] < 0.61), 0, np.where(u[:, :, 7] < 0.83, 4, 2))
    x[:, :, 3] *= (
        (root + off) % 7 + 1 + ((root == 0) & (j > 0) & (off == 0) & (u[:, :, 8] < 0.29)) * 7
    )
    x[:, :, 4] *= root + 1
    # Correlated contour within the pair. Keep most strong beats on chord tones.
    pattern = rng.integers(3, size=(n, 1))
    line = (
        np.where(pattern == 0, (j // 2), np.where(pattern == 1, 7 - j // 2, np.abs(4 - j // 2)))
        + rng.integers(3, size=(n, 1))
    ) % 4
    line = np.where(u[:, :, 10] < 0.14, 0, line)
    interval = np.take(np.array([0, 2, 4, 7]), line)
    interval += (u[:, :, 9] < 0.24) & (j % 4 != 0)
    pitch = root + interval
    pitch = np.where(pitch > 10, pitch - 7, pitch)
    x[:, :, 5] *= pitch + 1
    # Resolve an empty phrase without relying on any external sample.
    missing = np.flatnonzero(~x[:, :, 5].any(axis=1))
    x[missing, 0, 5] = roots[missing, 0] + 1
    assert np.all((x >= 0) & (x < np.array(LIMITS)))
    return x, styles, energy, roots


def corrupt(x, rng):
    n = len(x)
    q = rng.random((n, 1, 1))
    noise = rng.random(x.shape)
    modes = rng.integers(5, size=(n, 1, 1))
    span = rng.integers(1, 6, size=(n, 1, 1)) * 4
    start = rng.integers(0, 8, size=(n, 1, 1)) * 4
    clip = (np.arange(32)[None, :, None] - start) % 32 < span
    lanes = rng.random((n, 1, 6)) < 0.49
    lanes[np.arange(n), 0, rng.integers(0, 6, n)] = True
    chosen = np.where(
        modes == 0,
        lanes,
        np.where(modes == 1, lanes & clip, np.where(modes == 2, clip, noise < 0.09 + 0.9 * q)),
    )
    chosen[:, 0, 0] |= ~chosen.any(axis=(1, 2))
    return np.where(chosen, MASK, x), chosen


def features(obs, styles, energy, roots):
    n = len(obs)
    X = np.zeros((n, LENGTH, WIDTH), np.float32)
    I = np.arange(n)[:, None]
    J = np.arange(LENGTH)[None, :]
    for lane in range(6):
        X[I, J, lane * 13 + obs[:, :, lane]] = 1
    X[I, J, 78 + J % 16] = 1
    X[I, J, 94 + styles[:, None]] = 1
    X[I, J, 98 + roots[:, np.arange(32) // 16]] = 1
    X[I, J, 105 + J // 16] = 1
    X[:, :, 107] = energy[:, None] * 2 - 1
    return X
