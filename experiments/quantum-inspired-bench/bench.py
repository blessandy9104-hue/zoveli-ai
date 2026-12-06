#!/usr/bin/env python3
"""Quantum-inspired compression benchmark for Zoveli.

This is an offline experiment. It does not import product code, add runtime
dependencies, or write outside this directory. It compares:

  exact        full float32 cosine search (baseline)
  svd@k        PCA / truncated SVD projection (quantum-inspired linear algebra)
  rp@k         Gaussian random projection (Johnson-Lindenstrauss sketching)
  int8         global int8 scalar quantization
  pq@M/K       product quantization (classical strong baseline)
  fkv@c        sampling-based low-rank approximation (FKV-style)
  svd+k/int8   combined low-rank projection plus scalar quantization

Two data regimes:
  1. synthetic embeddings with controlled latent rank and clusters
  2. TF-IDF vectors from this repository's docs/ Markdown

Metrics: recall@1/5/10, MRR@10, batch-normalized query time, index build
time, approximate storage bytes per vector, and FKV reconstruction error.

The adoption rule is fixed before looking at results: a candidate must keep
recall@10 within 2 percentage points of exact on BOTH regimes and either cut
latency by >=20% or storage by >=2x.

Run: python experiments/quantum-inspired-bench/bench.py
"""

from __future__ import annotations

import json
import math
import re
import time
from dataclasses import dataclass, asdict
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parent
RNG_SEED = 20261205


# ---------------------------------------------------------------------------
# Data
# ---------------------------------------------------------------------------


def normalize_rows(x: np.ndarray) -> np.ndarray:
    norms = np.linalg.norm(x, axis=1, keepdims=True)
    norms[norms == 0] = 1.0
    return x / norms


def synthetic_embeddings(seed: int, n: int = 1400, d: int = 384,
                         latent: int = 40, clusters: int = 70,
                         noise: float = 0.55, n_queries: int = 150):
    rng = np.random.default_rng(seed)
    centers = rng.normal(size=(clusters, latent))
    labels = rng.integers(0, clusters, size=n)
    z = rng.normal(size=(n, latent)) * 0.9 + centers[labels] * 1.1
    w = rng.normal(size=(latent, d)) / math.sqrt(latent)
    x = z @ w
    x += rng.normal(scale=noise, size=x.shape)
    x = normalize_rows(x)

    qlabels = rng.integers(0, clusters, size=n_queries)
    zq = rng.normal(size=(n_queries, latent)) * 0.9 + centers[qlabels] * 1.1
    q = zq @ w
    q += rng.normal(scale=noise * 1.5, size=q.shape)
    q = normalize_rows(q)
    return x.astype(np.float32), q.astype(np.float32)


def synthetic_powerlaw(seed: int, n: int = 1200, d: int = 384,
                       alpha: float = 0.9, noise: float = 0.35,
                       n_queries: int = 120):
    """Full-rank data with a realistic decaying spectrum, not a planted rank."""
    rng = np.random.default_rng(seed)
    r = min(n, d)
    u, _ = np.linalg.qr(rng.normal(size=(n, r)))
    v, _ = np.linalg.qr(rng.normal(size=(d, r)))
    s = (np.arange(1, r + 1, dtype=np.float64) ** -alpha)
    s /= s[0]
    x = (u * s) @ v.T
    x += rng.normal(scale=noise, size=x.shape)
    x = normalize_rows(x)

    rq = min(n_queries, r)
    uq, _ = np.linalg.qr(rng.normal(size=(n_queries, rq)))
    q = (uq * s[:rq]) @ v[:, :rq].T
    q += rng.normal(scale=noise * 1.2, size=q.shape)
    q = normalize_rows(q)
    return x.astype(np.float32), q.astype(np.float32)


def synthetic_isotropic(seed: int, n: int = 1200, d: int = 384,
                        n_queries: int = 120):
    """Full-rank isotropic control: no low-rank structure to exploit."""
    rng = np.random.default_rng(seed)
    x = normalize_rows(rng.normal(size=(n, d)))
    q = normalize_rows(rng.normal(size=(n_queries, d)))
    return x.astype(np.float32), q.astype(np.float32)


STOPWORDS = set("""
a an and are as at be by for from has have if in into is it its of on or that
the their them then there these they this to was were will with you your we our
can not no but so than too very just also may might must should could would
""".split())

TOKEN_RE = re.compile(r"[a-z0-9]+")


def tokenize(text: str) -> list[str]:
    return [t for t in TOKEN_RE.findall(text.lower()) if t not in STOPWORDS and len(t) > 1]


def load_text_corpus(max_chunks: int = 500):
    paths = sorted((ROOT / "docs").rglob("*.md"))
    paths += [ROOT / "README.md"]
    chunks: list[tuple[str, str]] = []
    for path in paths:
        try:
            text = path.read_text(encoding="utf-8")
        except OSError:
            continue
        for para in re.split(r"\n\s*\n", text):
            words = tokenize(para)
            if 35 <= len(words) <= 220:
                chunks.append((str(path.relative_to(ROOT)), " ".join(words)))
            if len(chunks) >= max_chunks:
                break
        if len(chunks) >= max_chunks:
            break
    return chunks


def build_tfidf(texts: list[str], max_features: int = 4000, min_df: int = 2):
    tokenized = [tokenize(t) for t in texts]
    df: dict[str, int] = {}
    for toks in tokenized:
        for tok in set(toks):
            df[tok] = df.get(tok, 0) + 1
    vocab = sorted(
        (tok for tok, count in df.items() if count >= min_df),
        key=lambda tok: (-df[tok], tok),
    )[:max_features]
    index = {tok: i for i, tok in enumerate(vocab)}
    n = len(tokenized)
    idf = np.array([math.log((1 + n) / (1 + df[tok])) + 1.0 for tok in vocab], dtype=np.float32)

    matrix = np.zeros((n, len(vocab)), dtype=np.float32)
    for row, toks in enumerate(tokenized):
        counts: dict[int, int] = {}
        for tok in toks:
            j = index.get(tok)
            if j is not None:
                counts[j] = counts.get(j, 0) + 1
        for j, count in counts.items():
            matrix[row, j] = (1.0 + math.log(count)) * idf[j]
    return normalize_rows(matrix), vocab, index, idf


def vectorize_tokens(tokens: list[str], index: dict[str, int], idf: np.ndarray) -> np.ndarray:
    counts: dict[int, int] = {}
    for tok in tokens:
        j = index.get(tok)
        if j is not None:
            counts[j] = counts.get(j, 0) + 1
    vec = np.zeros(len(index), dtype=np.float32)
    for j, count in counts.items():
        vec[j] = (1.0 + math.log(count)) * idf[j]
    norm = float(np.linalg.norm(vec))
    return vec / norm if norm else vec


def text_queries(texts: list[str], index: dict[str, int], idf: np.ndarray,
                 stride: int = 7, max_queries: int = 40, offset: int = 0):
    """Leave-one-out partial-chunk queries.

    Each query is the first 30 tokens of a held-out chunk. The source chunk is
    excluded from scoring, so retrieval must find a related chunk rather than
    the exact source.
    """
    q_rows, q_tokens, source = [], [], []
    for i in range(offset, len(texts), stride):
        toks = tokenize(texts[i])[:30]
        if len(toks) < 8:
            continue
        vec = vectorize_tokens(toks, index, idf)
        if not np.any(vec):
            continue
        q_tokens.append(toks)
        q_rows.append(vec)
        source.append(i)
        if len(q_rows) >= max_queries:
            break
    return np.vstack(q_rows).astype(np.float32), q_tokens, np.array(source)


# ---------------------------------------------------------------------------
# Retrieval metrics
# ---------------------------------------------------------------------------


def topk(scores: np.ndarray, k: int, exclude: np.ndarray | None = None) -> np.ndarray:
    if exclude is not None:
        scores = scores.copy()
        scores[np.arange(scores.shape[0]), exclude] = -np.inf
    idx = np.argpartition(-scores, kth=min(k, scores.shape[1] - 1), axis=1)[:, :k]
    order = np.take_along_axis(scores, idx, axis=1)
    return np.take_along_axis(idx, np.argsort(-order, axis=1), axis=1)


def evaluate_scores(scores: np.ndarray, truth: np.ndarray, exclude: np.ndarray | None = None):
    ranked = topk(scores, 10, exclude)
    truth_sets = [set(row) for row in truth]
    out = {}
    for k in (1, 5, 10):
        hits = 0
        for i, row in enumerate(ranked[:, :k]):
            if any(int(j) in truth_sets[i] for j in row):
                hits += 1
        out[f"recall@{k}"] = hits / len(ranked)
    rr = []
    for i, row in enumerate(ranked):
        rank = next((pos + 1 for pos, j in enumerate(row) if int(j) in truth_sets[i]), None)
        rr.append(1.0 / rank if rank else 0.0)
    out["mrr@10"] = float(np.mean(rr))
    return out


def cosine_scores(q: np.ndarray, x: np.ndarray) -> np.ndarray:
    return q @ x.T


def time_batches(fn, repeats: int = 3) -> float:
    """Median batch time in ms (normalized outside by query count)."""
    times = []
    for _ in range(repeats):
        start = time.perf_counter()
        fn()
        times.append((time.perf_counter() - start) * 1000.0)
    return float(np.median(times))


# ---------------------------------------------------------------------------
# Methods
# ---------------------------------------------------------------------------


def fit_svd(x: np.ndarray, k: int):
    k = max(1, min(k, min(x.shape) - 1))
    mean = x.mean(axis=0)
    u, s, vt = np.linalg.svd(x - mean, full_matrices=False)
    v = vt[:k].T
    z = (x - mean) @ v
    return {"mean": mean, "v": v, "k": k, "z": normalize_rows(z)}


def apply_svd(q: np.ndarray, model) -> np.ndarray:
    return normalize_rows((q - model["mean"]) @ model["v"])


def fit_rp(d: int, k: int, rng: np.random.Generator):
    r = rng.normal(size=(d, k)) / math.sqrt(k)
    return {"r": r.astype(np.float32), "k": k}


def fit_int8(x: np.ndarray):
    lo = float(x.min())
    hi = float(x.max())
    scale = (hi - lo) / 255.0 or 1.0
    codes = np.clip(np.round((x - lo) / scale), 0, 255).astype(np.uint8)
    return {"lo": lo, "scale": scale, "codes": codes}


def decode_int8(model) -> np.ndarray:
    return model["codes"].astype(np.float32) * model["scale"] + model["lo"]


def fit_pq(x: np.ndarray, m: int, k: int, rng: np.random.Generator, iters: int = 12):
    n, d = x.shape
    m = max(1, min(m, d))
    if d % m != 0:
        # Trim the tail so every subspace has the same width.
        d = (d // m) * m
        x = x[:, :d]
    sub = d // m
    codebooks = []
    for part in range(m):
        xs = x[:, part * sub:(part + 1) * sub]
        kk = min(k, n)
        centers = xs[rng.choice(n, size=kk, replace=False)].copy()
        for _ in range(iters):
            dist = ((xs[:, None, :] - centers[None, :, :]) ** 2).sum(axis=2)
            assign = dist.argmin(axis=1)
            for j in range(kk):
                members = assign == j
                if members.any():
                    centers[j] = xs[members].mean(axis=0)
        codebooks.append(centers.astype(np.float32))
    codes = np.empty((n, m), dtype=np.uint8)
    for part, centers in enumerate(codebooks):
        xs = x[:, part * sub:(part + 1) * sub]
        dist = ((xs[:, None, :] - centers[None, :, :]) ** 2).sum(axis=2)
        codes[:, part] = dist.argmin(axis=1).astype(np.uint8)
    return {"m": m, "sub": sub, "codebooks": codebooks, "codes": codes, "d": d}


def pq_scores(q: np.ndarray, model) -> np.ndarray:
    m, sub, codebooks, codes, d = (
        model["m"], model["sub"], model["codebooks"], model["codes"], model["d"]
    )
    scores = np.zeros((q.shape[0], codes.shape[0]), dtype=np.float32)
    for part, centers in enumerate(codebooks):
        qs = q[:, part * sub:(part + 1) * sub]
        scores += qs @ centers[codes[:, part]].T
    return scores


def fkv_approx(x: np.ndarray, c: int, rng: np.random.Generator):
    n, d = x.shape
    c = max(1, min(c, d))
    cols = rng.choice(d, size=c, replace=False)
    cap = x[:, cols]
    u, s, vt = np.linalg.svd(cap, full_matrices=False)
    tol = max(cap.shape) * np.finfo(np.float32).eps * (s[0] if len(s) else 1.0)
    sinv = np.where(s > tol, 1.0 / s, 0.0).astype(np.float32)
    coeff = (vt.T * sinv) @ (u.T @ x)
    approx = cap @ coeff
    err = np.linalg.norm(x - approx) / np.linalg.norm(x)
    storage = (n * c + c * d) * 4
    return normalize_rows(approx), err, storage


# ---------------------------------------------------------------------------
# Small MLP compression (classical low-rank, secondary check)
# ---------------------------------------------------------------------------


def train_mlp(seed: int):
    rng = np.random.default_rng(seed)
    n, d, classes, hidden = 1800, 20, 4, 64
    centers = rng.normal(size=(classes, d)) * 1.5
    y = rng.integers(0, classes, size=n)
    x = centers[y] + rng.normal(scale=0.7, size=(n, d))
    split = 1400
    xt, yt = x[:split], y[:split]
    xv, yv = x[split:], y[split:]

    w1 = rng.normal(0, math.sqrt(2 / d), size=(hidden, d)).astype(np.float64)
    b1 = np.zeros(hidden)
    w2 = rng.normal(0, math.sqrt(2 / hidden), size=(classes, hidden)).astype(np.float64)
    b2 = np.zeros(classes)
    onehot = np.eye(classes)[yt]

    lr = 0.15
    for _ in range(400):
        h = np.maximum(0, xt @ w1.T + b1)
        logits = h @ w2.T + b2
        logits -= logits.max(axis=1, keepdims=True)
        probs = np.exp(logits)
        probs /= probs.sum(axis=1, keepdims=True)
        dlog = (probs - onehot) / len(xt)
        dw2 = dlog.T @ h
        db2 = dlog.sum(axis=0)
        dh = dlog @ w2
        dh[h <= 0] = 0
        dw1 = dh.T @ xt
        db1 = dh.sum(axis=0)
        w1 -= lr * dw1
        b1 -= lr * db1
        w2 -= lr * dw2
        b2 -= lr * db2

    def accuracy(a, b, c, dd):
        h = np.maximum(0, a @ b.T + c)
        return float(((h @ dd.T).argmax(axis=1) == yv).mean())

    base = accuracy(xv, w1, b1, w2)
    rows = []
    for k in (2, 4, 8, 16, 32):
        w1c = svd_compress(w1, k)
        w2c = svd_compress(w2, min(k, 3))
        acc = accuracy(xv, w1c, b1, w2c)
        rows.append({"rank": k, "accuracy": acc})
    return {"baseline_accuracy": base, "compressed": rows,
            "params_full": int(w1.size + w2.size),
            "params_rank_k": {str(r["rank"]): int(r["rank"] * (d + hidden) + min(r["rank"], 3) * (hidden + classes)) for r in rows}}


def svd_compress(w: np.ndarray, k: int) -> np.ndarray:
    u, s, vt = np.linalg.svd(w, full_matrices=False)
    k = max(1, min(k, len(s)))
    return (u[:, :k] * s[:k]) @ vt[:k]


# ---------------------------------------------------------------------------
# Experiment driver
# ---------------------------------------------------------------------------


def run_regime(name: str, x: np.ndarray, q: np.ndarray, truth: np.ndarray,
               exclude: np.ndarray | None, out: list[dict]):
    n, d = x.shape
    nq = q.shape[0]
    rng = np.random.default_rng(RNG_SEED + (1 if name == "text" else 0))
    exact_bytes = 4 * d

    def add(method, family, params, score_fn, build_s, bytes_per_vec, extra=None):
        stats = evaluate_scores(score_fn(), truth, exclude)
        query_ms = time_batches(score_fn) / nq
        row = {
            "regime": name,
            "n": n,
            "d": d,
            "queries": nq,
            "method": method,
            "family": family,
            "params": params,
            **stats,
            "query_ms": query_ms,
            "build_s": build_s,
            "bytes_per_vec": bytes_per_vec,
            "compression": exact_bytes / bytes_per_vec if bytes_per_vec else 0.0,
            **(extra or {}),
        }
        out.append(row)
        print(
            f"{name:8s} {method:16s} R@10={row['recall@10']:.3f} "
            f"MRR={row['mrr@10']:.3f} {row['query_ms']:.3f}ms "
            f"{row['compression']:.1f}x"
        )

    # Baseline
    build = 0.0
    add("exact", "baseline", "-", lambda: cosine_scores(q, x), build, exact_bytes)

    # SVD / PCA
    for k in (8, 16, 32, 64, 128):
        if k >= min(n, d):
            continue
        t0 = time.perf_counter()
        model = fit_svd(x, k)
        build = time.perf_counter() - t0
        scores_fn = lambda model=model: apply_svd(q, model) @ model["z"].T
        add(f"svd@{model['k']}", "low-rank", f"k={model['k']}", scores_fn,
            build, 4 * model["k"])

    # Random projection
    for k in (32, 64, 128, 256):
        if k >= d:
            continue
        t0 = time.perf_counter()
        model = fit_rp(d, k, rng)
        z = normalize_rows(x @ model["r"])
        build = time.perf_counter() - t0
        scores_fn = lambda model=model, z=z: normalize_rows(q @ model["r"]) @ z.T
        add(f"rp@{k}", "sketch", f"k={k}", scores_fn, build, 4 * k)

    # int8
    t0 = time.perf_counter()
    model = fit_int8(x)
    xq = decode_int8(model)
    build = time.perf_counter() - t0
    add("int8", "quantization", "global",
        lambda xq=xq: cosine_scores(q, xq), build, d + 8)

    # SVD + int8 combined
    for k in (32, 64):
        if k >= min(n, d):
            continue
        t0 = time.perf_counter()
        model = fit_svd(x, k)
        z = model["z"]
        quant = fit_int8(z)
        zq = decode_int8(quant)
        build = time.perf_counter() - t0
        scores_fn = lambda model=model, zq=zq: apply_svd(q, model) @ zq.T
        add(f"svd@{k}+int8", "low-rank+quant", f"k={k}", scores_fn,
            build, k + 8)

    # Product quantization
    pq_configs = ((8, 64), (16, 64), (16, 256)) if n >= 800 else ((8, 64), (16, 64))
    for m, k in pq_configs:
        if k >= n:
            continue
        t0 = time.perf_counter()
        model = fit_pq(x, m, k, rng)
        build = time.perf_counter() - t0
        codebook_bytes = sum(c.size for c in model["codebooks"]) * 4
        bytes_per_vec = model["m"] + codebook_bytes / n
        add(f"pq@{m}x{k}", "quantization", f"M={m},K={k}",
            lambda model=model: pq_scores(q, model), build, bytes_per_vec)

    # FKV / sampling-based low-rank
    for c in (16, 32, 64):
        if c >= d:
            continue
        t0 = time.perf_counter()
        approx, err, storage = fkv_approx(x, c, rng)
        build = time.perf_counter() - t0
        add(
            f"fkv@{c}", "sampling-low-rank", f"c={c}",
            lambda approx=approx: cosine_scores(q, approx),
            build, storage / n, {"frobenius_error": float(err)},
        )


def main():
    out: list[dict] = []

    for seed in (11, 12, 13):
        print(f"\n== synthetic low-rank seed {seed} ==")
        xs, qs = synthetic_embeddings(seed)
        truth_s = topk(cosine_scores(qs, xs), 10)
        run_regime(f"synthetic-{seed}", xs, qs, truth_s, None, out)

    for seed in (21, 22):
        print(f"\n== synthetic power-law seed {seed} ==")
        xs, qs = synthetic_powerlaw(seed)
        truth_s = topk(cosine_scores(qs, xs), 10)
        run_regime(f"powerlaw-{seed}", xs, qs, truth_s, None, out)

    for seed in (31, 32):
        print(f"\n== synthetic isotropic seed {seed} ==")
        xs, qs = synthetic_isotropic(seed)
        truth_s = topk(cosine_scores(qs, xs), 10)
        run_regime(f"isotropic-{seed}", xs, qs, truth_s, None, out)

    print("\n== text (docs TF-IDF, leave-one-out folds) ==")
    chunks = load_text_corpus()
    texts = [text for _, text in chunks]
    matrix, vocab, index, idf = build_tfidf(texts)
    for offset in (0, 2, 4):
        qt, _, source = text_queries(texts, index, idf, offset=offset)
        truth_t = topk(cosine_scores(qt, matrix), 10, source)
        run_regime(f"text-{offset}", matrix, qt, truth_t, source, out)

    print("\n== secondary: low-rank MLP weight compression ==")
    mlp = train_mlp(7)
    print(json.dumps(mlp, indent=2))
    out.append({"regime": "mlp", "method": "weight-svd", **mlp})

    (OUT / "results.json").write_text(json.dumps(out, indent=2), encoding="utf-8")
    print(f"\nwrote {OUT / 'results.json'}")
    print(f"text chunks: {len(texts)}, vocab: {len(vocab)}")


if __name__ == "__main__":
    main()
