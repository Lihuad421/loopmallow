"""Rebuild the local masked score Transformer with NumPy, no ML framework.

Run python train.py --output new-weights.js --metrics run.json.
Output paths must not already exist. Use --check for a finite difference check.
"""
import os

for key in ("OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "OMP_NUM_THREADS"):
    os.environ[key] = "1"
import argparse
import json
import time
import math
import base64
from pathlib import Path

import numpy as np
from composer import make_bank, features, corrupt, LIMITS, WIDTH

D, H, F, T = 48, 4, 96, 32
DEPTH, SEED = 2, 13277
OUT = 6 * 12


def init(seed):
    rng = np.random.default_rng(seed)
    p = {}

    def mat(key, fan, out):
        p[key] = rng.standard_normal((fan, out), dtype=np.float32) * np.float32(1 / math.sqrt(fan))

    mat("lift", WIDTH, D)
    p["lift"] *= 1.8
    for i in range(DEPTH):
        mat("qkv" + str(i), D, 3 * D)
        mat("mix" + str(i), D, D)
        mat("up" + str(i), D, F)
        mat("down" + str(i), F, D)
        p["rel" + str(i)] = np.zeros((H, T, T), np.float32)
        dist = np.abs(np.arange(T)[:, None] - np.arange(T)[None, :])
        for h, offset in enumerate([16, 1, 2, 4]):
            p["rel" + str(i)][h] += np.where(dist == offset, 1.6, 0)
    mat("read", D, OUT)
    p["prior"] = np.zeros((6, 12), np.float32)
    return p


def linear(x, w):
    return (x.reshape(-1, x.shape[-1]) @ w).reshape(*x.shape[:-1], -1)


def norm(x):
    k = 1 / np.sqrt((x * x).mean(axis=-1, keepdims=True) + 1e-5)
    return x * k, k


def normgrad(grad, out, k):
    return k * (grad - out * (grad * out).mean(axis=-1, keepdims=True))


def softmax(x):
    a = np.exp(x - x.max(axis=-1, keepdims=True))
    return a / a.sum(axis=-1, keepdims=True)


def model(p, x, y, mask, back=True):
    n = len(x)
    t = linear(x, p["lift"])
    saved = []

    def split(z):
        return z.reshape(n, T, H, D // H).transpose(0, 2, 1, 3)

    def merge(z):
        return z.transpose(0, 2, 1, 3).reshape(n, T, D)

    def tr(z):
        return z.swapaxes(-1, -2)

    scale = (D // H) ** -0.5
    for i in range(DEPTH):
        a = str(i)
        normed, k = norm(t)
        q, k0, v = map(split, np.split(linear(normed, p["qkv" + a]), 3, axis=2))
        att = softmax((q @ tr(k0)) * scale + p["rel" + a])
        joined = merge(att @ v)
        u = t + linear(joined, p["mix" + a])
        v2, sk = norm(u)
        hidden = np.maximum(linear(v2, p["up" + a]), 0)
        t = u + linear(hidden, p["down" + a])
        saved.append((normed, k, q, k0, v, att, joined, v2, sk, hidden))
    z, zk = norm(t)
    logits = linear(z, p["read"]).reshape(n, T, 6, 12) + p["prior"]
    logits[:, :, np.arange(12) >= np.array(LIMITS)[:, None]] = -1e5
    prob = softmax(logits)
    picked = np.take_along_axis(prob, y[..., None], axis=-1)[..., 0]
    loss = -np.log(np.maximum(picked[mask], 1e-20)).mean()
    if not back:
        return float(loss), prob
    g = {}

    def bw(key, ins, d):
        g[key] = ins.reshape(-1, ins.shape[-1]).T @ d.reshape(-1, d.shape[-1])
        return linear(d, p[key].T)

    flat = prob.reshape(-1, 12)
    flat[np.arange(len(flat)), y.ravel()] -= 1
    prob *= mask[..., None] / float(mask.sum())
    g["prior"] = prob.sum(axis=(0, 1))
    dt = normgrad(bw("read", z, prob.reshape(n, T, OUT)), z, zk)
    for i in reversed(range(DEPTH)):
        a = str(i)
        normed, k, q, k0, v, att, joined, v2, sk, hidden = saved[i]
        dh = bw("down" + a, hidden, dt) * (hidden > 0)
        du = dt + normgrad(bw("up" + a, v2, dh), v2, sk)
        d = split(bw("mix" + a, joined, du))
        dv = tr(att) @ d
        da = d @ tr(v)
        ds = att * (da - (da * att).sum(axis=-1, keepdims=True))
        g["rel" + a] = ds.sum(axis=0)
        dq = (ds @ k0) * scale
        dk = (tr(ds) @ q) * scale
        dqkv = np.concatenate([merge(b) for b in (dq, dk, dv)], axis=-1)
        dt = du + normgrad(bw("qkv" + a, normed, dqkv), normed, k)
    g["lift"] = x.reshape(-1, WIDTH).T @ dt.reshape(-1, D)
    return float(loss), g


def gradient_check():
    p = {k: v.astype("float64") for k, v in init(SEED).items()}
    y, st, e, rt = make_bank(2, 8101)
    obs, mask = corrupt(y, np.random.default_rng(61))
    x = features(obs, st, e, rt).astype("float64")
    _, g = model(p, x, y, mask)
    for key, v in p.items():
        coord = np.unravel_index(np.abs(g[key]).argmax(), v.shape)
        a = v[coord]
        v[coord] = a + 1e-5
        up, _ = model(p, x, y, mask, False)
        v[coord] = a - 1e-5
        dn, _ = model(p, x, y, mask, False)
        v[coord] = a
        err = abs((up - dn) / 2e-5 - g[key][coord])
        assert err < 2e-5, (key, coord, err)
    print("Finite differences passed for", len(g), "tensors")


def quantize(p):
    weights = {}
    sim = {}
    for name, v in p.items():
        step = float(np.max(np.abs(v)) / 127) or 1
        code = np.clip(np.rint(v / step), -127, 127).astype(np.int8)
        weights[name] = [list(v.shape), step, base64.b64encode(code.tobytes()).decode("ascii")]
        sim[name] = code.astype("float32") * np.float32(step)
    return weights, sim


def metrics(prob, y, mask):
    top = prob.argmax(-1)
    cross = -np.log(
        np.take_along_axis(prob, y[..., None], axis=-1)[..., 0][mask].clip(1e-20)
    ).mean()
    selected = mask & (y > 0)
    return {
        "masked": int(mask.sum()),
        "nll": round(float(cross), 5),
        "allAccuracy": round(float((top[mask] == y[mask]).mean()), 5),
        "activeAccuracy": round(float((top[selected] == y[selected]).mean()), 5),
        "brierOnset": round(float((((1 - prob[:, :, :, 0]) - (y > 0)) ** 2)[mask].mean()), 5),
    }


def baseline(bank, styles):
    """Style + position + lane unigram, estimated only on the training bank."""
    y, st, _, _ = bank
    out = []
    for k in range(4):
        group = y[st == k].reshape(-1, 16, 6)
        counts = np.stack([(group == i).sum(axis=0) for i in range(12)], axis=-1) + 0.1
        out.append(counts / counts.sum(-1, keepdims=True))
    return np.tile(np.asarray(out)[styles], (1, 2, 1, 1))


def train(args):
    begin = time.time()
    rng = np.random.default_rng(SEED + 1)
    p = init(SEED)
    m = {k: np.zeros_like(v) for k, v in p.items()}
    v = {k: np.zeros_like(a) for k, a in p.items()}
    bank = make_bank(args.phrases, SEED + 2)
    Y, S, E, R = make_bank(384, SEED + 3)
    X, M = corrupt(Y, np.random.default_rng(SEED + 4))
    test = features(X, S, E, R)
    avg = []
    for step in range(1, args.steps + 1):
        ids = rng.integers(0, len(bank[0]), args.batch)
        y, st, e, root = [a[ids] for a in bank]
        obs, mask = corrupt(y, rng)
        loss, g = model(p, features(obs, st, e, root), y, mask)
        avg.append(loss)
        assert np.isfinite(loss)
        lr = (
            0.0021
            * min(1, step / 100)
            * (0.14 + 0.86 * (1 + math.cos(math.pi * step / args.steps)) / 2)
        )
        rate = lr * math.sqrt(1 - 0.993**step) / (1 - 0.9**step)
        for k, a in p.items():
            m[k] *= 0.9
            m[k] += 0.1 * g[k]
            v[k] *= 0.993
            v[k] += 0.007 * g[k] ** 2
            a -= rate * m[k] / (np.sqrt(v[k]) + 1e-8) + lr * 0.001 * a
        if step == 1 or step % 250 == 0:
            print(
                step,
                "loss %.5f" % np.mean(avg),
                "elapsed %.1fs" % (time.time() - begin),
                flush=True,
            )
            avg.clear()
    encoded, quant = quantize(p)

    def evaluate(weights):
        return np.concatenate(
            [
                model(weights, test[i : i + 32], Y[i : i + 32], M[i : i + 32], False)[1]
                for i in range(0, len(test), 32)
            ]
        )

    pred = evaluate(quant)
    report = {
        "architecture": "LM-32 / two pre-RMS transformer blocks / W48 H4 FF96",
        "parameters": sum(a.size for a in p.values()),
        "seed": SEED,
        "trainingPhrases": args.phrases,
        "testPhrases": len(test),
        "steps": args.steps,
        "batch": args.batch,
        "frequency": metrics(baseline(bank, S), Y, M),
        "float": metrics(evaluate(p), Y, M),
        "int8": metrics(pred, Y, M),
    }
    # Fixture for the browser implementation, not a score used for composition.
    report["parity"] = {
        "input": X[0].tolist(),
        "style": int(S[0]),
        "energy": float(E[0]),
        "roots": R[0].tolist(),
        "prob": [pred[0, i, j].tolist() for i, j in [(0, 0), (11, 3), (31, 5)]],
    }
    print(json.dumps({k: v for k, v in report.items() if k != "parity"}))
    args.output.write_text(
        "// Generated by train.py. Per-tensor signed int8 codes, C order.\nexport const weights="
        + json.dumps(encoded, separators=(",", ":"))
        + ";\n",
        encoding="utf8",
    )
    args.metrics.write_text(json.dumps(report, indent=2) + "\n", encoding="utf8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--output", type=Path, default=Path("new-weights.js"))
    parser.add_argument("--metrics", type=Path, default=Path("run.json"))
    parser.add_argument("--batch", type=int, default=32)
    parser.add_argument("--phrases", type=int, default=24576)
    parser.add_argument("--steps", type=int, default=4200)
    args = parser.parse_args()
    if args.check:
        gradient_check()
    else:
        if (
            args.output.exists()
            or args.metrics.exists()
            or args.output.resolve() == args.metrics.resolve()
        ):
            parser.error("use two new output paths")
        if (
            not 1 <= args.batch <= 256
            or not 1 <= args.steps <= 100000
            or not 128 <= args.phrases <= 200000
        ):
            parser.error("batch 1–256, steps 1–100000, phrases 128–200000")
        train(args)
