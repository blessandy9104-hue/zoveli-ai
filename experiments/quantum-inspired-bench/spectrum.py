#!/usr/bin/env python3
"""Report spectral decay for each benchmark regime."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np

import bench

OUT = Path(__file__).resolve().parent


def evr(x: np.ndarray):
    xc = x - x.mean(axis=0)
    s = np.linalg.svd(xc, compute_uv=False)
    power = s ** 2
    total = power.sum()
    return {str(k): float(power[:k].sum() / total) for k in (8, 16, 32, 64, 128)}


def main():
    out = {}
    for seed in (11, 12, 13):
        x, _ = bench.synthetic_embeddings(seed)
        out[f"synthetic-{seed}"] = evr(x)
    for seed in (21, 22):
        x, _ = bench.synthetic_powerlaw(seed)
        out[f"powerlaw-{seed}"] = evr(x)
    for seed in (31, 32):
        x, _ = bench.synthetic_isotropic(seed)
        out[f"isotropic-{seed}"] = evr(x)
    chunks = bench.load_text_corpus()
    texts = [text for _, text in chunks]
    matrix, _, _, _ = bench.build_tfidf(texts)
    out["text"] = evr(matrix)
    (OUT / "spectrum.json").write_text(json.dumps(out, indent=2), encoding="utf-8")
    for name, vals in out.items():
        print(name, " ".join(f"k{k}={v:.3f}" for k, v in vals.items()))


if __name__ == "__main__":
    main()
