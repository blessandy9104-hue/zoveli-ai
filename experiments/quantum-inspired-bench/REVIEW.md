# Quantum and Quantum-Adjacent Methods for Zoveli

Review and recommendation, 2026-12-05.

Scope: what quantum research actually establishes, which quantum-adjacent
ideas are testable today, and what survived a reproducible retrieval benchmark.
No product code was changed. No dependencies were added. Nothing was committed
or pushed.

---

## Part 1. What was found on quantum

### A. Established science (textbook, reproducible)

1. **Quantum mechanics is the correct description of matter at small scales.**
   Superposition, entanglement, interference, and measurement are experimentally
   confirmed, not speculative. The 2022 Nobel Prize in Physics (Aspect, Clauser,
   Zeilinger) recognized experiments that closed loopholes in Bell tests.

2. **Quantum computers exist and are improving, but are still noisy and small.**
   Current devices are in the NISQ era: tens to low hundreds of physical qubits,
   gate errors around 1e-3 to 1e-2, coherence times far shorter than useful
   workloads. Fault-tolerant operation needs many physical qubits per logical
   qubit (surface-code estimates commonly range from hundreds to thousands,
   depending on target error rate). Error correction has been demonstrated at
   small scale, but practical, large-scale fault tolerance is not here.

3. **Proven speedups are narrow and conditional.**
   - Shor's algorithm: exponential speedup for integer factoring, assuming a
     large fault-tolerant machine.
   - Grover's algorithm: quadratic speedup for unstructured search.
   - Hamiltonian simulation: exponential speedup for certain quantum systems.
   - HHL and related quantum linear-algebra algorithms: exponential speedup in
     the condition number and precision, but only with efficient state
     preparation, QRAM-like data access, and efficient readout. Those
     assumptions usually fail for real datasets.
   - Amplitude amplification, quantum walks, and quantum phase estimation are
     real primitives with proven speedups for specific problems.

4. **Quantum biology has real evidence, but it is not machine intelligence.**
   - Coherent energy transfer in photosynthetic light-harvesting complexes has
     been observed with 2D electronic spectroscopy, although the functional
     importance and duration of coherence remain debated.
   - The radical-pair mechanism for magnetoreception in birds has experimental
     support, but the full navigation story is unresolved.
   - Tunneling in olfaction is contested.
   None of this implies quantum computation in the brain, and none of it
   provides a mechanism for learning or intelligence.

5. **Classical algorithms already cover most of the linear algebra that
   quantum ML promises.** PCA/SVD, random projection, sketching, and sampling
   are classical, mature, and fast. Quantum linear algebra is not a drop-in
   replacement; its advantages appear only under data-access assumptions that
   are impractical at Zoveli's scale.

### B. Hypotheses and active research (plausible, not settled)

1. **Quantum machine learning (QML).** Variational quantum classifiers,
   quantum kernels, and QAOA are active research. On small, curated datasets
   they can match classical baselines. Claims of advantage usually shrink or
   disappear under fair classical baselines, noise, and data-loading costs.
   Barren plateaus, trainability, and measurement overhead are unresolved.

2. **Quantum-inspired classical algorithms.** This is the productive part for
   us. Sampling-based low-rank approximation (FKV), leverage-score sampling,
   and randomized sketching were motivated by quantum linear algebra but are
   fully classical. They can be tested now, on real data, with no quantum
   hardware. Our benchmark is exactly this test.

3. **Quantum annealing for optimization.** D-Wave and similar devices solve
   some small optimization problems, but no convincing, general, practical
   speedup over classical solvers has been established. Embedding overhead and
   connectivity limits are significant.

4. **Tensor networks.** Classical numerical methods originally developed for
   quantum many-body physics. They are useful for compression and simulation,
   but they are not quantum computing and do not require quantum hardware.

5. **Quantum sensors and communication.** Real and advancing (clocks,
   magnetometers, interferometers, QKD testbeds). Irrelevant to a local-first
   assistant runtime.

### C. Speculation or unsupported claims (do not build on these)

1. **Orch-OR (Penrose-Hameroff).** The claim that consciousness arises from
   quantum computations in microtubules has no reproducible experimental
   support. Decoherence in warm, wet neural tissue is expected to be extremely
   fast relative to the claimed timescales. It is not accepted neuroscience,
   and it is not a basis for AI.

2. **"Quantum AGI" and "quantum consciousness."** No mechanism, no evidence,
   no benchmark. These are narrative claims, not engineering plans.

3. **Quantum advantage for LLMs or general machine intelligence.** Proposals
   exist for quantum attention or quantum training, but they assume
   fault-tolerant hardware and efficient data loading. Memory bandwidth, not
   arithmetic, dominates classical training and inference. No end-to-end
   practical advantage has been demonstrated.

4. **"Quantum supremacy" as a general claim.** Demonstrations solve narrow,
   synthetic sampling problems. They do not transfer to business workloads,
   retrieval, or reasoning.

### D. Bottom line for Zoveli

Intelligence in Zoveli comes from trained classical models plus orchestration,
memory, tools, and verification. Quantum hardware is a watch item, not a
runtime dependency. The only quantum-adjacent ideas worth testing today are
classical algorithms inspired by quantum linear algebra. We tested the main
ones.

---

## Part 2. Benchmark: quantum-inspired compression

### Why these candidates

Quantum linear algebra motivates low-rank approximation, sampling, and
sketching. The benchmark compares those ideas against strong classical
baselines, because a quantum-inspired method only matters if it beats cheap
classical compression.

Candidates:

| Method | Idea | Quantum connection |
|---|---|---|
| exact | full float32 cosine | baseline |
| svd@k | PCA / truncated SVD projection | low-rank linear algebra |
| rp@k | Gaussian random projection | Johnson-Lindenstrauss sketching |
| int8 | global int8 scalar quantization | classical strong baseline |
| pq@MxK | product quantization | classical strong baseline |
| fkv@c | sampling-based low-rank approximation | FKV, the classic "quantum-inspired" recommender algorithm |
| svd@k+int8 | low-rank projection then int8 | combined |
| weight-SVD | low-rank MLP weights | classical compression check |

### Data regimes

Ten retrieval regimes, fixed seeds, no cherry-picking:

- 3 synthetic planted low-rank sets: n=1400, d=384, latent rank 40,
  70 clusters, noise 0.55, 150 queries.
- 2 synthetic power-law sets: full rank, singular values decaying as
  i^-0.9, noise 0.35.
- 2 synthetic isotropic controls: full-rank Gaussian, no low-rank structure.
- 3 text folds: 275 chunks from this repository's docs/ Markdown, TF-IDF with
  1689 vocabulary. Queries are the first 30 tokens of held-out chunks, with
  the source chunk excluded. This is a proxy for semantic embeddings, not a
  substitute; no local embedding model was available.

### Metrics and adoption rule

Metrics: recall@1/5/10, MRR@10 against exact cosine, query time per query,
index build time, bytes per vector, compression ratio, FKV reconstruction
error.

The adoption rule was fixed before inspecting results:

> A method is a universal default only if, across all ten regimes, worst-case
> recall@1 loss is at most 2 points, worst-case MRR@10 loss is at most 0.02,
> and storage is reduced by at least 2x.

### Aggregate results

Losses are relative to exact cosine on the same regime. Positive is worse.

| Method | Mean R@1 loss | Worst R@1 loss | Mean MRR loss | Worst MRR loss | Compression | Verdict |
|---|---:|---:|---:|---:|---:|---|
| int8 | 0.000 | 0.000 | 0.000 | 0.000 | 3.9-4.0x | ADOPT |
| svd@128 | 0.199 | 0.567 | 0.129 | 0.380 | 6.1x | reject as universal |
| rp@256 | 0.284 | 0.683 | 0.207 | 0.505 | 3.0x | reject |
| svd@64 | 0.301 | 0.800 | 0.239 | 0.657 | 12.1x | conditional |
| pq@16x256 | 0.302 | 0.517 | 0.198 | 0.358 | 4.8x | reject |
| svd@64+int8 | 0.303 | 0.808 | 0.240 | 0.660 | 43.1x | conditional |
| pq@16x64 | 0.345 | 0.750 | 0.257 | 0.589 | 12.9x | reject |
| svd@32 | 0.370 | 0.892 | 0.318 | 0.792 | 24.2x | reject |
| svd@32+int8 | 0.371 | 0.892 | 0.319 | 0.792 | 77.5x | reject |
| rp@128 | 0.399 | 0.825 | 0.318 | 0.688 | 6.1x | reject |
| fkv@64 | 0.472 | 0.883 | 0.373 | 0.758 | 4.3x | reject |
| fkv@32 | 0.575 | 0.967 | 0.478 | 0.870 | 8.7x | reject |
| fkv@16 | 0.714 | 0.975 | 0.612 | 0.924 | 17.4x | reject |

### Where the failures come from

- **int8 is perfect on all ten regimes.** Bounded quantization error does not
  change cosine ranking at these scales. 3.9x on 384-d synthetic data, 4.0x on
  the 1689-d TF-IDF text data.
- **SVD is excellent exactly where the data is low-rank, and collapses where
  it is not.** On planted low-rank sets, svd@64+int8 keeps recall 1.000 at
  21.3x. On power-law and isotropic controls, recall@1 falls to 0.19-0.30 at
  the same rank. On text it is perfect at 93.8x, but that is a property of this
  corpus, not a guarantee.
- **Explained variance cannot gate SVD.** Top-64 EVR is about 0.90 for planted
  low-rank, 0.325 for power-law and isotropic, and 0.523 for text. Text
  succeeds at low EVR because TF-IDF chunks have many near-duplicate and
  strongly related neighbors. The only safe gate is held-out recall.
- **FKV is dominated by exact SVD.** Five draws, uniform and norm-weighted
  sampling, at matched rank:

  | Regime | Exact SVD@64 R@1 | FKV uniform@64 | FKV norm@64 |
  |---|---:|---:|---:|
  | synthetic low-rank | 1.000 | 0.988 | 0.991 |
  | power-law | 0.267 | 0.137 | 0.160 |
  | isotropic | 0.200 | 0.153 | 0.157 |
  | text TF-IDF | 1.000 | 0.580 | 0.655 |

  Norm weighting helps, but FKV never closes the gap. At c=32 it is worse
  still. Reconstruction error is 0.46 on planted data, 0.89 on power-law and
  isotropic, and 0.79-0.82 on text.
- **Product quantization is a bad trade at this scale.** 4.5-5.2x storage,
  but recall@1 around 0.48-0.53 on power-law and isotropic, and query time is
  5-15x slower than exact because of lookup tables.
- **Random projection preserves distances but not ranks.** At 256 dimensions
  it is only 1.5x compression; at 64 it loses 0.52 recall@1 on average.
- **MLP weight compression works in the secondary check.** A small synthetic
  4-class MLP (20 inputs, 64 hidden, 1536 weight parameters) keeps 96.25%
  accuracy at rank 8, using 876 parameters (43% fewer). Rank 16 is lossless
  but larger than the original. This is a toy check, not evidence for
  production model compression.

### Secondary spectrum check

Top-k explained variance of the centered data:

| Regime | k=16 | k=32 | k=64 | k=128 |
|---|---:|---:|---:|---:|
| synthetic low-rank | 0.548 | 0.810 | 0.898 | 0.933 |
| power-law | 0.093 | 0.177 | 0.325 | 0.560 |
| isotropic | 0.093 | 0.177 | 0.325 | 0.560 |
| text TF-IDF | 0.219 | 0.344 | 0.523 | 0.760 |

The power-law and isotropic spectra are nearly identical at these ranks, which
is why a spectral test alone cannot distinguish "compressible" from
"incompressible" at low rank.

---

## Part 3. Recommendation

1. **Adopt int8 scalar quantization as the default for a future local
   embedding index.** It is the only method with zero measured recall and MRR
   loss across every regime, at 3.9-4.0x storage reduction, and it is simple
   and reversible. Keep float32 vectors for final reranking of the top-k if
   desired; the benchmark shows reranking is not needed at this scale, but it
   is cheap insurance.

2. **Make SVD@64+int8 conditional, never automatic.** Enable it only when a
   held-out validation set shows recall@10 at least 98% of exact on that
   corpus. Do not gate on explained variance. With that gate, it is a strong
   option for low-rank or text-like data (21-94x compression in our tests);
   without it, it is unsafe on realistic full-rank embeddings.

3. **Reject FKV, product quantization, and random projection as defaults at
   Zoveli's scale.** They lose too much recall on at least one realistic
   regime, and FKV is strictly dominated by exact SVD. Revisit product
   quantization only if the index grows well beyond 100k vectors and memory is
   the binding constraint, and then only with reranking.

4. **Keep the MLP weight-compression result as a lead, not a feature.** Rank-8
   SVD of small classifier weights retained 96.25% accuracy on a synthetic
   task. If Zoveli ever ships tiny local classifiers, evaluate per task with an
   accuracy gate. Do not generalize this to large models.

5. **Do not add a quantum dependency.** There is no runtime case today. Watch
   three things: fault-tolerant hardware milestones, QML results that survive
   fair classical baselines and data-loading costs, and new quantum-inspired
   classical algorithms that can be tested on our data. Re-evaluate annually.

6. **Next steps before any product change:**
   - Rerun the benchmark with a real local embedding model when one is
     available (for example, a small sentence-embedding model served locally),
     so the text regime is semantic rather than TF-IDF.
   - Build the held-out recall gate as a small evaluation script.
   - Implement int8 behind a versioned index format and a feature flag, with
     migration and rollback.
   - Keep exact float32 search as the fallback until the gate passes.

---

## Part 4. Caveats and honesty

- The text regime is TF-IDF over this repository's docs, not dense semantic
  embeddings. Results on real embedding vectors may differ, especially for
  SVD and PQ. No embedding model was available locally; Ollama was running but
  had no embedding model installed, and no downloads were allowed.
- Synthetic regimes are controlled and small (about 1,200-1,400 vectors).
  They are designed to expose failure modes, not to estimate production
  recall.
- Query timings are single-machine Python/NumPy measurements with batch
  normalization. They are indicative, not a serving benchmark. There is no ANN
  index, GPU, or concurrency in this experiment.
- The benchmark measures retrieval ranking, not end-to-end answer quality.
- No AGI, quantum-consciousness, or "clean VM" claims are made. Nothing was
  published. Nothing was committed or pushed.
- The local-brain commit b7a3110 remains local only.
- The untracked user notes knowledge-vault/math_12345-6789.md and
  knowledge-vault/math_2-2.md were preserved.

---

## Files

- `bench.py` - benchmark harness and data generation.
- `results.json` - full per-run metrics.
- `analyze.py` - aggregation and adoption-rule application.
- `spectrum.py`, `spectrum.json` - explained-variance analysis.
- `fkv_robust.py` - five-draw FKV fairness check.
- `REVIEW.md` - this document.

Run order:

```
python experiments/quantum-inspired-bench/bench.py
python experiments/quantum-inspired-bench/analyze.py
python experiments/quantum-inspired-bench/spectrum.py
python experiments/quantum-inspired-bench/fkv_robust.py
```
