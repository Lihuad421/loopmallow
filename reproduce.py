"""Evaluate the shipped signed-int8 checkpoint on regenerated test phrases.

Use python -B reproduce.py in this directory. This never trains or downloads.
"""
import base64
import json
from pathlib import Path

from train import SEED, np, init, make_bank, features, corrupt, model, metrics, baseline

HERE = Path(__file__).resolve().parent


def read_weights():
    text = (HERE / "weights.js").read_text(encoding="utf-8")
    encoded = json.loads(text.split("export const weights=")[1].strip().rstrip(";"))
    expected = init(SEED)
    if set(encoded) != set(expected):
        raise ValueError("Unexpected parameter keys")
    result = {}
    for key, (shape, scale, data) in encoded.items():
        if tuple(shape) != expected[key].shape or not 0 < scale < 100:
            raise ValueError("Invalid tensor " + key)
        values = np.frombuffer(base64.b64decode(data, validate=True), dtype=np.int8)
        result[key] = values.astype("float32").reshape(shape) * np.float32(scale)
    return result


def recompute():
    training = json.loads((HERE / "training.json").read_text(encoding="utf-8"))
    weights = read_weights()
    y, style, energy, roots = make_bank(training["testPhrases"], SEED + 3)
    observed, mask = corrupt(y, np.random.default_rng(SEED + 4))
    x = features(observed, style, energy, roots)
    pred = np.concatenate(
        [
            model(weights, x[i : i + 32], y[i : i + 32], mask[i : i + 32], False)[1]
            for i in range(0, len(y), 32)
        ]
    )
    bank = make_bank(training["trainingPhrases"], SEED + 2)
    output = {"frequency": metrics(baseline(bank, style), y, mask), "int8": metrics(pred, y, mask)}
    print(json.dumps(output, indent=2))
    for method, result in output.items():
        for key, value in result.items():
            if abs(value - training[method][key]) > 0.00005:
                raise ValueError(f"{method}.{key} differs from training.json")


if __name__ == "__main__":
    recompute()
