/**
 * PRNG and hash utility tests.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mulberry32,
  createRng,
  fnv1a,
  fnv1a64,
  hashObject,
  stableStringify,
  clamp,
  lerp,
  smoothstep,
} from '../src/engine/prng.js';

// --- mulberry32 ---

test('mulberry32 returns function', () => {
  const rng = mulberry32(42);
  assert.equal(typeof rng, 'function');
});

test('mulberry32 is deterministic for same seed', () => {
  const a = mulberry32(123);
  const b = mulberry32(123);
  for (let i = 0; i < 100; i++) {
    assert.equal(a(), b());
  }
});

test('mulberry32 differs for different seeds', () => {
  const a = mulberry32(1);
  const b = mulberry32(2);
  const seqA = Array.from({ length: 10 }, () => a());
  const seqB = Array.from({ length: 10 }, () => b());
  assert.notDeepEqual(seqA, seqB);
});

test('mulberry32 output in [0, 1)', () => {
  const rng = mulberry32(999);
  for (let i = 0; i < 1000; i++) {
    const v = rng();
    assert.ok(v >= 0 && v < 1, `value ${v} out of range`);
  }
});

test('mulberry32 seed 0 works', () => {
  const rng = mulberry32(0);
  const v = rng();
  assert.ok(v >= 0 && v < 1);
});

test('mulberry32 large seed works', () => {
  const rng = mulberry32(4294967295);
  const v = rng();
  assert.ok(v >= 0 && v < 1);
});

test('mulberry32 distribution is roughly uniform', () => {
  const rng = mulberry32(42);
  const buckets = new Array(10).fill(0);
  for (let i = 0; i < 10000; i++) {
    const v = rng();
    buckets[Math.floor(v * 10)]++;
  }
  for (const count of buckets) {
    assert.ok(count > 800 && count < 1200, `bucket count ${count} outside expected range`);
  }
});

// --- createRng ---

test('createRng range within bounds', () => {
  const rng = createRng(7);
  for (let i = 0; i < 500; i++) {
    const v = rng.range(5, 15);
    assert.ok(v >= 5 && v < 15);
  }
});

test('createRng int within bounds inclusive', () => {
  const rng = createRng(7);
  const seen = new Set();
  for (let i = 0; i < 500; i++) {
    const v = rng.int(1, 6);
    assert.ok(Number.isInteger(v));
    assert.ok(v >= 1 && v <= 6);
    seen.add(v);
  }
  assert.ok(seen.size >= 4, 'should cover most of the range');
});

test('createRng pick returns array element', () => {
  const rng = createRng(7);
  const arr = ['a', 'b', 'c', 'd'];
  for (let i = 0; i < 100; i++) {
    assert.ok(arr.includes(rng.pick(arr)));
  }
});

test('createRng chance(0) always false', () => {
  const rng = createRng(7);
  for (let i = 0; i < 100; i++) {
    assert.equal(rng.chance(0), false);
  }
});

test('createRng chance(1) always true', () => {
  const rng = createRng(7);
  for (let i = 0; i < 100; i++) {
    assert.equal(rng.chance(1), true);
  }
});

test('createRng is deterministic', () => {
  const a = createRng(55);
  const b = createRng(55);
  for (let i = 0; i < 50; i++) {
    assert.equal(a.range(0, 100), b.range(0, 100));
  }
});

// --- fnv1a ---

test('fnv1a returns 8-char hex string', () => {
  const h = fnv1a('hello');
  assert.equal(h.length, 8);
  assert.match(h, /^[0-9a-f]{8}$/);
});

test('fnv1a is deterministic for strings', () => {
  assert.equal(fnv1a('test'), fnv1a('test'));
});

test('fnv1a differs for different strings', () => {
  assert.notEqual(fnv1a('hello'), fnv1a('world'));
});

test('fnv1a works on Uint8Array', () => {
  const arr = new Uint8Array([1, 2, 3, 4]);
  const h = fnv1a(arr);
  assert.equal(h.length, 8);
});

test('fnv1a works on Uint8ClampedArray', () => {
  const arr = new Uint8ClampedArray([255, 128, 0, 255]);
  const h = fnv1a(arr);
  assert.equal(h.length, 8);
});

test('fnv1a empty string', () => {
  const h = fnv1a('');
  assert.equal(h.length, 8);
});

test('fnv1a known value for empty input', () => {
  // FNV-1a 32-bit offset basis for empty input
  assert.equal(fnv1a(''), '811c9dc5');
});

// --- fnv1a64 ---

test('fnv1a64 returns 16-char hex string', () => {
  const h = fnv1a64('hello');
  assert.equal(h.length, 16);
  assert.match(h, /^[0-9a-f]{16}$/);
});

test('fnv1a64 is deterministic', () => {
  assert.equal(fnv1a64('test'), fnv1a64('test'));
});

// --- stableStringify ---

test('stableStringify sorts object keys', () => {
  const a = stableStringify({ b: 1, a: 2 });
  const b = stableStringify({ a: 2, b: 1 });
  assert.equal(a, b);
});

test('stableStringify handles nested objects', () => {
  const a = stableStringify({ z: { y: 1, x: 2 }, a: 3 });
  const b = stableStringify({ a: 3, z: { x: 2, y: 1 } });
  assert.equal(a, b);
});

test('stableStringify handles arrays', () => {
  const s = stableStringify([3, 1, 2]);
  assert.equal(s, '[3,1,2]');
});

test('stableStringify handles primitives', () => {
  assert.equal(stableStringify(42), '42');
  assert.equal(stableStringify('hi'), '"hi"');
  assert.equal(stableStringify(null), 'null');
  assert.equal(stableStringify(true), 'true');
});

// --- hashObject ---

test('hashObject is deterministic regardless of key order', () => {
  const h1 = hashObject({ a: 1, b: 2, c: 3 });
  const h2 = hashObject({ c: 3, b: 2, a: 1 });
  assert.equal(h1, h2);
});

test('hashObject returns 8-char hex', () => {
  const h = hashObject({ x: 1 });
  assert.match(h, /^[0-9a-f]{8}$/);
});

// --- clamp ---

test('clamp within range', () => {
  assert.equal(clamp(5, 0, 10), 5);
});

test('clamp below min', () => {
  assert.equal(clamp(-5, 0, 10), 0);
});

test('clamp above max', () => {
  assert.equal(clamp(15, 0, 10), 10);
});

test('clamp at boundaries', () => {
  assert.equal(clamp(0, 0, 10), 0);
  assert.equal(clamp(10, 0, 10), 10);
});

// --- lerp ---

test('lerp midpoint', () => {
  assert.equal(lerp(0, 10, 0.5), 5);
});

test('lerp at t=0', () => {
  assert.equal(lerp(0, 10, 0), 0);
});

test('lerp at t=1', () => {
  assert.equal(lerp(0, 10, 1), 10);
});

test('lerp with negative range', () => {
  assert.equal(lerp(10, 0, 0.5), 5);
});

// --- smoothstep ---

test('smoothstep at 0', () => {
  assert.equal(smoothstep(0), 0);
});

test('smoothstep at 1', () => {
  assert.equal(smoothstep(1), 1);
});

test('smoothstep at 0.5', () => {
  assert.equal(smoothstep(0.5), 0.5);
});

test('smoothstep clamps below 0', () => {
  assert.equal(smoothstep(-1), 0);
});

test('smoothstep clamps above 1', () => {
  assert.equal(smoothstep(2), 1);
});

test('smoothstep is monotonic', () => {
  let prev = -1;
  for (let t = 0; t <= 1; t += 0.05) {
    const v = smoothstep(t);
    assert.ok(v >= prev);
    prev = v;
  }
});
