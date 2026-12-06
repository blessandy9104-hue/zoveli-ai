#!/usr/bin/env python3
"""FKV-style sampling robustness check.

Compares uniform column sampling with norm-weighted (leverage-ish) sampling
across five draws, at matched rank. No product code, no commits.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np

import bench

OUT = Path(__file__).resolve().parent


def approx(x: np.ndarray, c: int, rng: np.random.Generator, weighted: bool):
    n, d = x.shape
    if weighted:
        norms = (x ** 2).sum(axis=0)
        p = norms / norms.sum()
        cols = rng.choice(d, size=c, replace=False, p=p)
    else:
        cols = rng.choice(d, size=c, replace=False)
    cap = x[:, cols]
    u, s, vt = np.linalg.svd(cap, full_matrices=False)
    tol = max(cap.shape) * np.finfo(np.float32).eps * (s[0] if len(s) else 1.0)
    sinv = np.where(s > tol, 1.0 / s, 0.0)
    coeff = (vt.T * sinv) @ (u.T @ x)
    hat = cap @ coeff
    err = float(np.linalg.norm(x - hat) / np.linalg.norm(x))
    return bench.normalize_rows(hat), err


def evaluate(name: str, x: np.ndarray, q: np.ndarray, truth: np.ndarray,
             exclude: np.ndarray | None = None):
    print(f"\n{name}: {x.shape[0]}x{x.shape[1]}")
    for c in (32, 64):
        u, s, vt = np.linalg.svd(x - x.mean(axis=0), full_matrices=False)
        v = vt[:c].T
        z = bench.normalize_rows((x - x.mean(axis=0)) @ v)
        qz = bench.normalize_rows((q - x.mean(axis=0)) @ v)
        stats = bench.evaluate_scores(qz @ z.T, truth, exclude)
        print(f"  exact-svd@{c:3d} R@1={stats['recall@1']:.3f} MRR={stats['mrr@10']:.3f}")

        for weighted in (False, True):
            r1, mrr, err = [], [], []
            for seed in range(5):
                hat, e = approx(x, c, np.random.default_rng(1000 + seed), weighted)
                st = bench.evaluate_scores(bench.cosine_scores(q, hat), truth, exclude)
                r1.append(st["recall@1"])
                mrr.append(st["mrr@10"])
                err.append(e)
            label = "norm" if weighted else "uniform"
            print(
                f"  fkv-{label:7s}@{c:3d} R@1={np.mean(r1):.3f}±{np.std(r1):.3f} "
                f"MRR={np.mean(mrr):.3f}±{np.std(mrr):.3f} "
                f"err={np.mean(err):.3f}±{np.std(err):.3f}"
            )


def main():
    x, q = bench.synthetic_embeddings(11)
    evaluate("synthetic-lowrank", x, q, bench.topk(bench.cosine_scores(q, x), 10))

    x, q = bench.synthetic_powerlaw(21)
    evaluate("powerlaw", x, q, bench.topk(bench.cosine_scores(q, x), 10))

    x, q = bench.synthetic_isotropic(31)
    evaluate("isotropic", x, q, bench.topk(bench.cosine_scores(q, x), 10))

    chunks = bench.load_text_corpus()
    texts = [text for _, text in chunks]
    matrix, _, index, idf = bench.build_tfidf(texts)
    qt, _, source = bench.text_queries(texts, index, idf, offset=0)
    truth = bench.topk(bench.cosine_scores(qt, matrix), 10, source)
    evaluate("text-tfidf", matrix, qt, truth, source)


if __name__ == "__main__":
    main()
