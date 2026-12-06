import { createHash } from 'node:crypto';

/**
 * Int8 vector storage format.
 *
 * A vector is quantized per row: `codes[i] * scale + offset` reconstructs the
 * original value. Per-row scales keep the error bounded by `scale / 2` even
 * when different documents have different magnitudes. A 384-d float32 vector
 * costs 1536 bytes; the same vector costs 408 bytes here (384 codes + 24-byte
 * header), about 3.8x smaller.
 */
export const INT8_VECTOR_VERSION = 1;

/** Header bytes: version (4) + dim (4) + scale (8) + offset (8). */
export const INT8_OVERHEAD_BYTES = 24;

export interface Int8Vector {
  version: number;
  dim: number;
  scale: number;
  offset: number;
  codes: Uint8Array;
}

export type NumericVector = ArrayLike<number>;

function assertFiniteVector(vector: NumericVector): number {
  if (vector == null || typeof (vector as { length?: unknown }).length !== 'number') {
    throw new TypeError('vector must be an array-like of finite numbers');
  }
  const dim = vector.length;
  if (!Number.isInteger(dim) || dim <= 0) {
    throw new TypeError('vector must contain at least one value');
  }
  for (let i = 0; i < dim; i += 1) {
    const value = vector[i];
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new TypeError(`vector[${i}] must be a finite number`);
    }
  }
  return dim;
}

/** Quantize a numeric vector into per-row int8 codes plus scale/offset. */
export function quantizeInt8(vector: NumericVector): Int8Vector {
  const dim = assertFiniteVector(vector);
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < dim; i += 1) {
    const value = vector[i];
    if (value < min) min = value;
    if (value > max) max = value;
  }
  const span = max - min;
  const scale = span === 0 ? 0 : span / 255;
  const codes = new Uint8Array(dim);
  if (scale !== 0) {
    for (let i = 0; i < dim; i += 1) {
      const code = Math.round((vector[i] - min) / scale);
      codes[i] = code < 0 ? 0 : code > 255 ? 255 : code;
    }
  }
  return { version: INT8_VECTOR_VERSION, dim, scale, offset: min, codes };
}

function assertEncoded(vector: Int8Vector): void {
  if (!vector || vector.version !== INT8_VECTOR_VERSION) {
    throw new TypeError(`unsupported int8 vector version: ${String(vector?.version)}`);
  }
  if (!Number.isInteger(vector.dim) || vector.dim <= 0) {
    throw new TypeError('int8 vector dimension must be a positive integer');
  }
  if (!(vector.codes instanceof Uint8Array) || vector.codes.length !== vector.dim) {
    throw new TypeError('int8 vector codes do not match its dimension');
  }
  if (!Number.isFinite(vector.scale) || vector.scale < 0) {
    throw new TypeError('int8 vector scale must be a finite non-negative number');
  }
  if (!Number.isFinite(vector.offset)) {
    throw new TypeError('int8 vector offset must be finite');
  }
}

/** Reconstruct float32 values from int8 codes. */
export function dequantizeInt8(vector: Int8Vector): Float32Array {
  assertEncoded(vector);
  const out = new Float32Array(vector.dim);
  for (let i = 0; i < vector.dim; i += 1) {
    out[i] = vector.codes[i] * vector.scale + vector.offset;
  }
  return out;
}

/** Cosine similarity over two encoded vectors, without allocating copies. */
export function cosineInt8(a: Int8Vector, b: Int8Vector): number {
  assertEncoded(a);
  assertEncoded(b);
  if (a.dim !== b.dim) {
    throw new TypeError(`vector dimensions differ: ${a.dim} vs ${b.dim}`);
  }
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.dim; i += 1) {
    const av = a.codes[i] * a.scale + a.offset;
    const bv = b.codes[i] * b.scale + b.offset;
    dot += av * bv;
    na += av * av;
    nb += bv * bv;
  }
  if (na === 0 || nb === 0) return 0;
  const score = dot / (Math.sqrt(na) * Math.sqrt(nb));
  return score < -1 ? -1 : score > 1 ? 1 : score;
}

/** Stable short hash used to invalidate cached embeddings when text changes. */
export function contentHash(text: string): string {
  return createHash('sha256').update(String(text), 'utf8').digest('hex').slice(0, 16);
}

export function int8VectorBytes(dim: number): number {
  return Math.max(0, Math.trunc(dim)) + INT8_OVERHEAD_BYTES;
}

export function float32VectorBytes(dim: number): number {
  return Math.max(0, Math.trunc(dim)) * 4;
}
