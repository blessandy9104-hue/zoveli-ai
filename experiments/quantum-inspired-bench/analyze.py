#!/usr/bin/env python3
"""Aggregate the benchmark and apply the pre-registered adoption rule."""

from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path

OUT = Path(__file__).resolve().parent
rows = json.loads((OUT / "results.json").read_text(encoding="utf-8"))
rows = [r for r in rows if "recall@1" in r]

exact = {}
for r in rows:
    if r["method"] == "exact":
        exact[r["regime"]] = r

groups: dict[str, list[dict]] = defaultdict(list)
for r in rows:
    if r["method"] == "exact":
        continue
    groups[r["method"]].append(r)

summary = []
for method, rs in groups.items():
    r1_losses = []
    mrr_losses = []
    for r in rs:
        e = exact[r["regime"]]
        r1_losses.append(e["recall@1"] - r["recall@1"])
        mrr_losses.append(e["mrr@10"] - r["mrr@10"])
    summary.append({
        "method": method,
        "family": rs[0]["family"],
        "regimes": len(rs),
        "mean_r1_loss": sum(r1_losses) / len(r1_losses),
        "worst_r1_loss": max(r1_losses),
        "mean_mrr_loss": sum(mrr_losses) / len(mrr_losses),
        "worst_mrr_loss": max(mrr_losses),
        "compression": sum(r["compression"] for r in rs) / len(rs),
        "mean_query_ms": sum(r["query_ms"] for r in rs) / len(rs),
    })

summary.sort(key=lambda s: (s["mean_r1_loss"], s["mean_mrr_loss"]))

print(f"{'method':16s} {'family':18s} {'R@1 loss':>9s} {'worst':>7s} "
      f"{'MRR loss':>9s} {'worst':>7s} {'comp':>6s} {'ms':>7s}  verdict")
for s in summary:
    universal = (
        s["worst_r1_loss"] <= 0.02
        and s["worst_mrr_loss"] <= 0.02
        and s["compression"] >= 2.0
    )
    verdict = "ADOPT" if universal else "conditional/reject"
    print(
        f"{s['method']:16s} {s['family']:18s} "
        f"{s['mean_r1_loss']:9.3f} {s['worst_r1_loss']:7.3f} "
        f"{s['mean_mrr_loss']:9.3f} {s['worst_mrr_loss']:7.3f} "
        f"{s['compression']:6.1f}x {s['mean_query_ms']:7.3f}  {verdict}"
    )

# Per-regime detail for the finalists.
finalists = {"int8", "svd@64+int8", "svd@32+int8", "svd@64", "svd@128",
             "pq@16x256", "fkv@64"}
print("\nper-regime R@1 / MRR / compression")
for method in sorted(finalists):
    if method not in groups:
        continue
    print(f"\n{method}")
    for r in groups[method]:
        print(
            f"  {r['regime']:16s} R@1={r['recall@1']:.3f} "
            f"MRR={r['mrr@10']:.3f} {r['compression']:.1f}x"
        )
