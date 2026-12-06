import { describe, expect, it } from 'vitest';
import {
  INT8_OVERHEAD_BYTES,
  INT8_VECTOR_VERSION,
  contentHash,
  cosineInt8,
  dequantizeInt8,
  float32VectorBytes,
  int8VectorBytes,
  quantizeInt8,
} from '../../packages/memory-store/src/vector';

function floatCosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

describe('int8 vector codec', () => {
  it('round-trips every value within half a quantization step', () => {
    const vector = [0.25, -1.5, 3, 0, 10.75, -7.25, 2.125];
    const encoded = quantizeInt8(vector);

    expect(encoded.version).toBe(INT8_VECTOR_VERSION);
    expect(encoded.dim).toBe(vector.length);
    expect(encoded.codes).toBeInstanceOf(Uint8Array);
    expect(encoded.codes).toHaveLength(vector.length);
    expect(encoded.offset).toBe(Math.min(...vector));

    const step = (Math.max(...vector) - Math.min(...vector)) / 255;
    const decoded = dequantizeInt8(encoded);
    expect(decoded).toHaveLength(vector.length);
    for (let i = 0; i < vector.length; i += 1) {
      expect(Math.abs(decoded[i] - vector[i])).toBeLessThanOrEqual(step / 2 + 1e-9);
    }
  });

  it('encodes a constant vector without dividing by zero', () => {
    const encoded = quantizeInt8([4.5, 4.5, 4.5]);

    expect(encoded.scale).toBe(0);
    expect(Array.from(encoded.codes)).toEqual([0, 0, 0]);
    expect(Array.from(dequantizeInt8(encoded))).toEqual([4.5, 4.5, 4.5]);
  });

  it('returns cosine 0 for a zero vector', () => {
    const zero = quantizeInt8([0, 0, 0]);
    const real = quantizeInt8([1, 2, 3]);

    expect(cosineInt8(zero, real)).toBe(0);
    expect(cosineInt8(zero, zero)).toBe(0);
  });

  it('preserves cosine ranking closely enough for retrieval', () => {
    const query = [1, 0.5, -0.25, 0.75, 0, -1, 0.125, 2];
    const docs = [
      [1, 0.45, -0.2, 0.7, 0.05, -0.9, 0.1, 1.9],
      [0.2, -1, 0.5, 0.1, 0.9, 0.3, -0.7, 0.4],
      [-0.8, 0.25, 1, -0.6, 0.1, 0.5, 0.9, -0.2],
      [0, 0, 0, 0, 0, 0, 0, 0],
    ];
    const encodedQuery = quantizeInt8(query);

    for (const doc of docs) {
      const exact = floatCosine(query, doc);
      const quantized = cosineInt8(encodedQuery, quantizeInt8(doc));
      expect(quantized).toBeCloseTo(exact, 2);
      expect(quantized).toBeGreaterThanOrEqual(-1);
      expect(quantized).toBeLessThanOrEqual(1);
    }
  });

  it('is deterministic for identical vectors', () => {
    const a = quantizeInt8([0.1, 0.2, 0.3, 0.4]);
    const b = quantizeInt8([0.1, 0.2, 0.3, 0.4]);

    expect(a.scale).toBe(b.scale);
    expect(a.offset).toBe(b.offset);
    expect(Array.from(a.codes)).toEqual(Array.from(b.codes));
    expect(cosineInt8(a, b)).toBeCloseTo(1);
  });

  it('rejects malformed input vectors', () => {
    expect(() => quantizeInt8([])).toThrow(/at least one value/);
    expect(() => quantizeInt8(null as unknown as number[])).toThrow(/array-like/);
    expect(() => quantizeInt8([1, Number.NaN])).toThrow(/vector\[1\]/);
    expect(() => quantizeInt8([1, Number.POSITIVE_INFINITY])).toThrow(/finite/);
    expect(() => quantizeInt8(new Float64Array(0))).toThrow(/at least one value/);
  });

  it('rejects malformed encoded vectors', () => {
    const good = quantizeInt8([1, 2, 3]);

    expect(() => cosineInt8(good, quantizeInt8([1, 2]))).toThrow(/dimensions differ/);
    expect(() =>
      cosineInt8({ ...good, version: 99 }, good)
    ).toThrow(/unsupported int8 vector version/);
    expect(() =>
      cosineInt8({ ...good, codes: new Uint8Array(2) }, good)
    ).toThrow(/codes do not match/);
    expect(() => cosineInt8({ ...good, scale: -1 }, good)).toThrow(/scale/);
    expect(() => cosineInt8({ ...good, offset: Number.NaN }, good)).toThrow(/offset/);
    expect(() => dequantizeInt8({ ...good, dim: 0 })).toThrow(/dimension/);
  });

  it('hashes content deterministically for cache invalidation', () => {
    const first = contentHash('quadratic roots');
    const same = contentHash('quadratic roots');
    const changed = contentHash('quadratic roots!');

    expect(first).toBe(same);
    expect(first).not.toBe(changed);
    expect(first).toMatch(/^[0-9a-f]{16}$/);
    expect(contentHash('')).toMatch(/^[0-9a-f]{16}$/);
  });

  it('documents the storage win against float32', () => {
    expect(INT8_OVERHEAD_BYTES).toBe(24);
    expect(int8VectorBytes(384)).toBe(408);
    expect(float32VectorBytes(384)).toBe(1536);
    expect(float32VectorBytes(384) / int8VectorBytes(384)).toBeGreaterThan(3.7);
    expect(int8VectorBytes(768)).toBe(792);
    expect(float32VectorBytes(768)).toBe(3072);
  });
});
