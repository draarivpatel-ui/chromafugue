/**
 * ChromaFugue PRNG and Hash Utilities
 * Deterministic mulberry32 PRNG and FNV-1a fingerprint hash.
 * Zero unseeded randomness, zero external dependencies.
 */

/**
 * mulberry32 - fast seeded PRNG.
 * Returns a function that produces floats in [0, 1).
 * @param {number} seed - 32-bit integer seed
 * @returns {() => number}
 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Create a seeded random helper with convenience methods.
 * @param {number} seed
 */
export function createRng(seed) {
  const next = mulberry32(seed);
  return {
    next,
    /** Float in [min, max) */
    range(min, max) {
      return min + next() * (max - min);
    },
    /** Integer in [min, max] inclusive */
    int(min, max) {
      return Math.floor(min + next() * (max - min + 1));
    },
    /** Pick a random element from array */
    pick(arr) {
      return arr[Math.floor(next() * arr.length)];
    },
    /** True with probability p */
    chance(p) {
      return next() < p;
    },
  };
}

/**
 * FNV-1a 32-bit hash of a byte array or string.
 * @param {Uint8Array | Uint8ClampedArray | string} data
 * @returns {string} 8-character hex string
 */
export function fnv1a(data) {
  let bytes;
  if (typeof data === 'string') {
    bytes = new TextEncoder().encode(data);
  } else {
    bytes = data;
  }
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * FNV-1a 64-bit hash (returns 16-char hex).
 * @param {Uint8Array | Uint8ClampedArray | string} data
 * @returns {string}
 */
export function fnv1a64(data) {
  let bytes;
  if (typeof data === 'string') {
    bytes = new TextEncoder().encode(data);
  } else {
    bytes = data;
  }
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= BigInt(bytes[i]);
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, '0');
}

/**
 * Hash a JS object deterministically (sorted keys, stable stringify).
 * @param {any} obj
 * @returns {string} 8-char hex
 */
export function hashObject(obj) {
  return fnv1a(stableStringify(obj));
}

/**
 * Deterministic JSON stringify with sorted keys.
 * @param {any} obj
 * @returns {string}
 */
export function stableStringify(obj) {
  if (obj === null || typeof obj !== 'object') {
    return JSON.stringify(obj);
  }
  if (Array.isArray(obj)) {
    return '[' + obj.map(stableStringify).join(',') + ']';
  }
  const keys = Object.keys(obj).sort();
  const parts = keys.map((k) => JSON.stringify(k) + ':' + stableStringify(obj[k]));
  return '{' + parts.join(',') + '}';
}

/**
 * Clamp a value to [min, max].
 */
export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/**
 * Linear interpolation.
 */
export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Smoothstep interpolation.
 */
export function smoothstep(t) {
  t = clamp(t, 0, 1);
  return t * t * (3 - 2 * t);
}
