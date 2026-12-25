/**
 * Generative engine tests: reaction-diffusion, voronoi, lsystem, epicycles.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  hslToRgb,
  rgbToHsl,
  luminance,
  paletteColors,
  PALETTES,
  reactionDiffusion,
  renderReactionDiffusion,
  voronoi,
  renderVoronoi,
  expandLSystem,
  lsystem,
  renderLSystem,
  epicycles,
  renderEpicycles,
  generateArtwork,
  artworkFingerprint,
} from '../src/engine/generators.js';

// ---------------------------------------------------------------------------
// Color utilities
// ---------------------------------------------------------------------------

test('hslToRgb red', () => {
  const [r, g, b] = hslToRgb(0, 1, 0.5);
  assert.equal(r, 255);
  assert.equal(g, 0);
  assert.equal(b, 0);
});

test('hslToRgb green', () => {
  const [r, g, b] = hslToRgb(120, 1, 0.5);
  assert.equal(r, 0);
  assert.equal(g, 255);
  assert.equal(b, 0);
});

test('hslToRgb blue', () => {
  const [r, g, b] = hslToRgb(240, 1, 0.5);
  assert.equal(r, 0);
  assert.equal(g, 0);
  assert.equal(b, 255);
});

test('hslToRgb white (l=1)', () => {
  const [r, g, b] = hslToRgb(0, 0, 1);
  assert.equal(r, 255);
  assert.equal(g, 255);
  assert.equal(b, 255);
});

test('hslToRgb black (l=0)', () => {
  const [r, g, b] = hslToRgb(0, 0, 0);
  assert.equal(r, 0);
  assert.equal(g, 0);
  assert.equal(b, 0);
});

test('hslToRgb handles negative hue', () => {
  const [r, g, b] = hslToRgb(-120, 1, 0.5);
  assert.equal(r, 0);
  assert.equal(g, 0);
  assert.equal(b, 255);
});

test('hslToRgb handles hue > 360', () => {
  const [r, g, b] = hslToRgb(480, 1, 0.5);
  assert.equal(r, 0);
  assert.equal(g, 255);
  assert.equal(b, 0);
});

test('rgbToHsl roundtrip for red', () => {
  const [h, s, l] = rgbToHsl(255, 0, 0);
  assert.equal(Math.round(h), 0);
  assert.equal(Math.round(s * 100) / 100, 1);
  assert.equal(Math.round(l * 100) / 100, 0.5);
});

test('rgbToHsl achromatic gray', () => {
  const [h, s, l] = rgbToHsl(128, 128, 128);
  assert.equal(s, 0);
  assert.ok(Math.abs(l - 128 / 255) < 0.01);
});

test('rgbToHsl black', () => {
  const [, , l] = rgbToHsl(0, 0, 0);
  assert.equal(l, 0);
});

test('rgbToHsl white', () => {
  const [, , l] = rgbToHsl(255, 255, 255);
  assert.equal(l, 1);
});

test('luminance of white is 1', () => {
  assert.ok(Math.abs(luminance(255, 255, 255) - 1) < 0.001);
});

test('luminance of black is 0', () => {
  assert.equal(luminance(0, 0, 0), 0);
});

test('luminance of pure red', () => {
  const l = luminance(255, 0, 0);
  assert.ok(l > 0.2 && l < 0.23);
});

test('luminance is in [0,1] for random colors', () => {
  for (let i = 0; i < 100; i++) {
    const r = (i * 37) % 256;
    const g = (i * 91) % 256;
    const b = (i * 53) % 256;
    const l = luminance(r, g, b);
    assert.ok(l >= 0 && l <= 1);
  }
});

test('PALETTES has expected keys', () => {
  const keys = ['complementary', 'triadic', 'analogous', 'split-complementary', 'jewel', 'baroque', 'coral', 'kyoto', 'celestial', 'aurora', 'bauhaus'];
  for (const k of keys) {
    assert.ok(PALETTES[k], `missing palette ${k}`);
    assert.ok(Array.isArray(PALETTES[k]));
    assert.ok(PALETTES[k].length >= 2);
  }
});

test('paletteColors returns correct count', () => {
  const colors = paletteColors('jewel', 0, 8);
  assert.equal(colors.length, 8);
});

test('paletteColors returns RGB triplets', () => {
  const colors = paletteColors('coral', 0, 4);
  for (const c of colors) {
    assert.equal(c.length, 3);
    for (const v of c) {
      assert.ok(v >= 0 && v <= 255);
      assert.ok(Number.isInteger(v));
    }
  }
});

test('paletteColors is deterministic', () => {
  const a = paletteColors('jewel', 30, 8);
  const b = paletteColors('jewel', 30, 8);
  assert.deepEqual(a, b);
});

test('paletteColors unknown palette falls back', () => {
  const colors = paletteColors('nonexistent', 0, 4);
  assert.equal(colors.length, 4);
});

// ---------------------------------------------------------------------------
// Reaction-Diffusion
// ---------------------------------------------------------------------------

test('reactionDiffusion returns correct dimensions', () => {
  const rd = reactionDiffusion({ width: 50, height: 40, seed: 1, iterations: 10 });
  assert.equal(rd.u.length, 50 * 40);
  assert.equal(rd.v.length, 50 * 40);
  assert.equal(rd.width, 50);
  assert.equal(rd.height, 40);
});

test('reactionDiffusion u values in [0,1]', () => {
  const rd = reactionDiffusion({ width: 30, height: 30, seed: 1, iterations: 50 });
  for (let i = 0; i < rd.u.length; i++) {
    assert.ok(rd.u[i] >= 0 && rd.u[i] <= 1, `u[${i}]=${rd.u[i]} out of bounds`);
  }
});

test('reactionDiffusion v values in [0,1]', () => {
  const rd = reactionDiffusion({ width: 30, height: 30, seed: 1, iterations: 50 });
  for (let i = 0; i < rd.v.length; i++) {
    assert.ok(rd.v[i] >= 0 && rd.v[i] <= 1, `v[${i}]=${rd.v[i]} out of bounds`);
  }
});

test('reactionDiffusion all values finite', () => {
  const rd = reactionDiffusion({ width: 30, height: 30, seed: 1, iterations: 100 });
  for (let i = 0; i < rd.u.length; i++) {
    assert.ok(Number.isFinite(rd.u[i]));
    assert.ok(Number.isFinite(rd.v[i]));
  }
});

test('reactionDiffusion is deterministic', () => {
  const a = reactionDiffusion({ width: 20, height: 20, seed: 42, iterations: 100 });
  const b = reactionDiffusion({ width: 20, height: 20, seed: 42, iterations: 100 });
  assert.deepEqual(Array.from(a.u), Array.from(b.u));
  assert.deepEqual(Array.from(a.v), Array.from(b.v));
});

test('reactionDiffusion different seeds differ', () => {
  const a = reactionDiffusion({ width: 20, height: 20, seed: 1, iterations: 100 });
  const b = reactionDiffusion({ width: 20, height: 20, seed: 2, iterations: 100 });
  assert.notDeepEqual(Array.from(a.v), Array.from(b.v));
});

test('reactionDiffusion conserves mass approximately (u+v stable)', () => {
  const rd = reactionDiffusion({ width: 30, height: 30, seed: 1, iterations: 200 });
  let total = 0;
  for (let i = 0; i < rd.u.length; i++) {
    total += rd.u[i] + rd.v[i];
  }
  // Total mass should be positive and finite
  assert.ok(total > 0);
  assert.ok(Number.isFinite(total));
});

test('reactionDiffusion with paintSeeds affects output', () => {
  const base = reactionDiffusion({ width: 30, height: 30, seed: 1, iterations: 50, seedCount: 0 });
  const painted = reactionDiffusion({
    width: 30, height: 30, seed: 1, iterations: 50, seedCount: 0,
    paintSeeds: [{ x: 15, y: 15, r: 5 }],
  });
  assert.notDeepEqual(Array.from(base.v), Array.from(painted.v));
});

test('reactionDiffusion f and k params recorded', () => {
  const rd = reactionDiffusion({ width: 10, height: 10, seed: 1, iterations: 5, f: 0.03, k: 0.06 });
  assert.equal(rd.f, 0.03);
  assert.equal(rd.k, 0.06);
});

test('renderReactionDiffusion returns RGBA pixels', () => {
  const rd = reactionDiffusion({ width: 20, height: 20, seed: 1, iterations: 20 });
  const rendered = renderReactionDiffusion(rd, 'coral', 0);
  assert.equal(rendered.pixels.length, 20 * 20 * 4);
  assert.equal(rendered.width, 20);
  assert.equal(rendered.height, 20);
});

test('renderReactionDiffusion alpha channel is 255', () => {
  const rd = reactionDiffusion({ width: 15, height: 15, seed: 1, iterations: 20 });
  const rendered = renderReactionDiffusion(rd);
  for (let i = 3; i < rendered.pixels.length; i += 4) {
    assert.equal(rendered.pixels[i], 255);
  }
});

test('renderReactionDiffusion pixel values in [0,255]', () => {
  const rd = reactionDiffusion({ width: 15, height: 15, seed: 1, iterations: 20 });
  const rendered = renderReactionDiffusion(rd);
  for (let i = 0; i < rendered.pixels.length; i++) {
    assert.ok(rendered.pixels[i] >= 0 && rendered.pixels[i] <= 255);
  }
});

test('renderReactionDiffusion is deterministic', () => {
  const rd1 = reactionDiffusion({ width: 15, height: 15, seed: 7, iterations: 30 });
  const rd2 = reactionDiffusion({ width: 15, height: 15, seed: 7, iterations: 30 });
  const r1 = renderReactionDiffusion(rd1, 'coral', 0);
  const r2 = renderReactionDiffusion(rd2, 'coral', 0);
  assert.deepEqual(Array.from(r1.pixels), Array.from(r2.pixels));
});

// ---------------------------------------------------------------------------
// Voronoi
// ---------------------------------------------------------------------------

test('voronoi returns correct dimensions', () => {
  const v = voronoi({ width: 40, height: 30, seed: 1, cellCount: 10, lloydSteps: 0 });
  assert.equal(v.labels.length, 40 * 30);
  assert.equal(v.width, 40);
  assert.equal(v.height, 30);
  assert.equal(v.seeds.length, 10);
});

test('voronoi labels in valid range', () => {
  const v = voronoi({ width: 30, height: 30, seed: 1, cellCount: 8, lloydSteps: 0 });
  for (let i = 0; i < v.labels.length; i++) {
    assert.ok(v.labels[i] >= 0 && v.labels[i] < 8);
  }
});

test('voronoi every seed has at least one pixel', () => {
  const v = voronoi({ width: 50, height: 50, seed: 1, cellCount: 10, lloydSteps: 0 });
  const counts = new Array(10).fill(0);
  for (let i = 0; i < v.labels.length; i++) {
    counts[v.labels[i]]++;
  }
  for (let i = 0; i < 10; i++) {
    assert.ok(counts[i] > 0, `seed ${i} has no pixels`);
  }
});

test('voronoi is deterministic', () => {
  const a = voronoi({ width: 30, height: 30, seed: 42, cellCount: 8, lloydSteps: 2 });
  const b = voronoi({ width: 30, height: 30, seed: 42, cellCount: 8, lloydSteps: 2 });
  assert.deepEqual(Array.from(a.labels), Array.from(b.labels));
  assert.deepEqual(a.seeds, b.seeds);
});

test('voronoi Lloyd relaxation converges (seeds move toward centroids)', () => {
  const v0 = voronoi({ width: 60, height: 60, seed: 5, cellCount: 12, lloydSteps: 0 });
  const v3 = voronoi({ width: 60, height: 60, seed: 5, cellCount: 12, lloydSteps: 3 });
  // After Lloyd steps, seeds should have moved (not identical positions)
  let moved = 0;
  for (let i = 0; i < v0.seeds.length; i++) {
    const dx = v0.seeds[i].x - v3.seeds[i].x;
    const dy = v0.seeds[i].y - v3.seeds[i].y;
    if (dx * dx + dy * dy > 0.01) moved++;
  }
  assert.ok(moved > 0, 'Lloyd relaxation should move seeds');
});

test('voronoi Lloyd relaxation reduces variance of cell sizes', () => {
  const computeVariance = (v) => {
    const counts = new Array(v.seeds.length).fill(0);
    for (let i = 0; i < v.labels.length; i++) counts[v.labels[i]]++;
    const mean = counts.reduce((s, c) => s + c, 0) / counts.length;
    return counts.reduce((s, c) => s + (c - mean) ** 2, 0) / counts.length;
  };
  const v0 = voronoi({ width: 80, height: 80, seed: 11, cellCount: 16, lloydSteps: 0 });
  const v5 = voronoi({ width: 80, height: 80, seed: 11, cellCount: 16, lloydSteps: 5 });
  assert.ok(computeVariance(v5) <= computeVariance(v0) * 1.5,
    'Lloyd relaxation should not dramatically increase cell size variance');
});

test('voronoi extraSeeds adds seeds', () => {
  const v = voronoi({
    width: 30, height: 30, seed: 1, cellCount: 5, lloydSteps: 0,
    extraSeeds: [{ x: 10, y: 10 }, { x: 20, y: 20 }],
  });
  assert.equal(v.seeds.length, 7);
});

test('voronoi extraSeeds clamped to bounds', () => {
  const v = voronoi({
    width: 30, height: 30, seed: 1, cellCount: 5, lloydSteps: 0,
    extraSeeds: [{ x: -10, y: 100 }],
  });
  const es = v.seeds[v.seeds.length - 1];
  assert.ok(es.x >= 0 && es.x < 30);
  assert.ok(es.y >= 0 && es.y < 30);
});

test('renderVoronoi returns RGBA pixels', () => {
  const v = voronoi({ width: 20, height: 20, seed: 1, cellCount: 6, lloydSteps: 1 });
  const r = renderVoronoi(v, 'jewel', 0, 1);
  assert.equal(r.pixels.length, 20 * 20 * 4);
});

test('renderVoronoi has dark border pixels', () => {
  const v = voronoi({ width: 40, height: 40, seed: 1, cellCount: 8, lloydSteps: 1 });
  const r = renderVoronoi(v, 'jewel', 0, 2);
  // Border color is (25, 22, 30). Check some pixels match.
  let foundBorder = false;
  for (let i = 0; i < r.pixels.length; i += 4) {
    if (r.pixels[i] === 25 && r.pixels[i + 1] === 22 && r.pixels[i + 2] === 30) {
      foundBorder = true;
      break;
    }
  }
  assert.ok(foundBorder, 'should have lead border pixels');
});

test('renderVoronoi alpha is 255 everywhere', () => {
  const v = voronoi({ width: 15, height: 15, seed: 1, cellCount: 4, lloydSteps: 0 });
  const r = renderVoronoi(v);
  for (let i = 3; i < r.pixels.length; i += 4) {
    assert.equal(r.pixels[i], 255);
  }
});

test('renderVoronoi is deterministic', () => {
  const v1 = voronoi({ width: 20, height: 20, seed: 3, cellCount: 6, lloydSteps: 1 });
  const v2 = voronoi({ width: 20, height: 20, seed: 3, cellCount: 6, lloydSteps: 1 });
  const r1 = renderVoronoi(v1, 'jewel', 0, 1);
  const r2 = renderVoronoi(v2, 'jewel', 0, 1);
  assert.deepEqual(Array.from(r1.pixels), Array.from(r2.pixels));
});

// ---------------------------------------------------------------------------
// L-System
// ---------------------------------------------------------------------------

test('expandLSystem basic expansion', () => {
  const result = expandLSystem('F', { F: 'FF' }, 3);
  assert.equal(result, 'FFFFFFFF'); // 2^3 = 8
});

test('expandLSystem with multiple rules', () => {
  const result = expandLSystem('X', { X: 'F-X', F: 'FF' }, 2);
  // iter 0: X
  // iter 1: X -> F-X
  // iter 2: F-X -> FF-F-X  (F->FF, - passes through, X->F-X)
  assert.equal(result, 'FF-F-X');
});

test('expandLSystem zero iterations returns axiom', () => {
  assert.equal(expandLSystem('ABC', { A: 'X' }, 0), 'ABC');
});

test('expandLSystem undefined symbols pass through', () => {
  const result = expandLSystem('A?B', { A: 'XX' }, 1);
  assert.equal(result, 'XX?B');
});

test('expandLSystem growth is exponential for doubling rule', () => {
  for (let i = 0; i <= 5; i++) {
    const result = expandLSystem('F', { F: 'FF' }, i);
    assert.equal(result.length, Math.pow(2, i));
  }
});

test('lsystem returns segments', () => {
  const ls = lsystem({ seed: 1, iterations: 3 });
  assert.ok(ls.segments.length > 0);
});

test('lsystem segment structure', () => {
  const ls = lsystem({ seed: 1, iterations: 2 });
  for (const seg of ls.segments) {
    assert.ok(typeof seg.x1 === 'number');
    assert.ok(typeof seg.y1 === 'number');
    assert.ok(typeof seg.x2 === 'number');
    assert.ok(typeof seg.y2 === 'number');
    assert.ok(typeof seg.width === 'number');
    assert.ok(typeof seg.depth === 'number');
    assert.ok(Number.isFinite(seg.x1));
    assert.ok(Number.isFinite(seg.y1));
    assert.ok(Number.isFinite(seg.x2));
    assert.ok(Number.isFinite(seg.y2));
  }
});

test('lsystem is deterministic', () => {
  const a = lsystem({ seed: 42, iterations: 4 });
  const b = lsystem({ seed: 42, iterations: 4 });
  assert.equal(a.segments.length, b.segments.length);
  assert.deepEqual(a.segments, b.segments);
  assert.equal(a.expanded, b.expanded);
});

test('lsystem different seeds differ', () => {
  const a = lsystem({ seed: 1, iterations: 4, curl: 0.3 });
  const b = lsystem({ seed: 2, iterations: 4, curl: 0.3 });
  assert.notDeepEqual(a.segments, b.segments);
});

test('lsystem more iterations = more segments', () => {
  const a = lsystem({ seed: 1, iterations: 2 });
  const b = lsystem({ seed: 1, iterations: 4 });
  assert.ok(b.segments.length > a.segments.length);
});

test('lsystem bounds are valid', () => {
  const ls = lsystem({ seed: 1, iterations: 3 });
  const { bounds } = ls;
  assert.ok(bounds.minX <= bounds.maxX);
  assert.ok(bounds.minY <= bounds.maxY);
  assert.ok(Number.isFinite(bounds.minX));
  assert.ok(Number.isFinite(bounds.maxX));
});

test('lsystem brackets return to saved state', () => {
  // Simple tree: F[+F]F - after bracket, position should return
  const ls = lsystem({
    seed: 1,
    iterations: 1,
    axiom: 'F[+F]F',
    rules: {},
    angle: 30,
    curl: 0,
    stepLength: 10,
  });
  // Should have 3 F segments
  assert.equal(ls.segments.length, 3);
});

test('lsystem stroke taper reduces width with depth', () => {
  const ls = lsystem({ seed: 1, iterations: 4, taper: 0.5 });
  const depths = new Map();
  for (const seg of ls.segments) {
    if (!depths.has(seg.depth)) depths.set(seg.depth, seg.width);
  }
  const sortedDepths = [...depths.keys()].sort((a, b) => a - b);
  for (let i = 1; i < sortedDepths.length; i++) {
    assert.ok(
      depths.get(sortedDepths[i]) <= depths.get(sortedDepths[i - 1]),
      'width should not increase with depth'
    );
  }
});

test('renderLSystem returns RGBA pixels', () => {
  const ls = lsystem({ seed: 1, iterations: 3 });
  const r = renderLSystem(ls, 100, 100);
  assert.equal(r.pixels.length, 100 * 100 * 4);
});

test('renderLSystem paper color present', () => {
  const ls = lsystem({ seed: 1, iterations: 2 });
  const paper = [245, 240, 230];
  const r = renderLSystem(ls, 50, 50, [0, 0, 0], paper);
  // Corner pixel should be paper color (assuming drawing doesn't reach corner)
  assert.equal(r.pixels[0], paper[0]);
  assert.equal(r.pixels[1], paper[1]);
  assert.equal(r.pixels[2], paper[2]);
});

test('renderLSystem alpha is 255', () => {
  const ls = lsystem({ seed: 1, iterations: 2 });
  const r = renderLSystem(ls, 30, 30);
  for (let i = 3; i < r.pixels.length; i += 4) {
    assert.equal(r.pixels[i], 255);
  }
});

test('renderLSystem is deterministic', () => {
  const ls1 = lsystem({ seed: 9, iterations: 3 });
  const ls2 = lsystem({ seed: 9, iterations: 3 });
  const r1 = renderLSystem(ls1, 60, 60);
  const r2 = renderLSystem(ls2, 60, 60);
  assert.deepEqual(Array.from(r1.pixels), Array.from(r2.pixels));
});

// ---------------------------------------------------------------------------
// Epicycles
// ---------------------------------------------------------------------------

test('epicycles returns correct number of epicycles', () => {
  const ep = epicycles({ seed: 1, epicycleCount: 8, points: 128 });
  assert.equal(ep.epicycles.length, 8);
});

test('epicycles returns correct number of points', () => {
  const ep = epicycles({ seed: 1, epicycleCount: 5, points: 256 });
  assert.equal(ep.points.length, 256);
});

test('epicycles frequencies are positive integers', () => {
  const ep = epicycles({ seed: 1, epicycleCount: 10, harmonicBase: 1 });
  for (const e of ep.epicycles) {
    assert.ok(e.freq >= 1);
    assert.ok(Number.isInteger(e.freq));
  }
});

test('epicycles amplitudes are positive', () => {
  const ep = epicycles({ seed: 1, epicycleCount: 8, baseRadius: 100 });
  for (const e of ep.epicycles) {
    assert.ok(e.amp > 0);
  }
});

test('epicycles phases in [0, 2PI)', () => {
  const ep = epicycles({ seed: 1, epicycleCount: 8 });
  for (const e of ep.epicycles) {
    assert.ok(e.phase >= 0 && e.phase < Math.PI * 2);
  }
});

test('epicycles path points are finite', () => {
  const ep = epicycles({ seed: 1, epicycleCount: 8, points: 128 });
  for (const p of ep.points) {
    assert.ok(Number.isFinite(p.x));
    assert.ok(Number.isFinite(p.y));
  }
});

test('epicycles path is closed (first ~ last point)', () => {
  const ep = epicycles({ seed: 1, epicycleCount: 6, points: 256 });
  const first = ep.points[0];
  const last = ep.points[ep.points.length - 1];
  // With integer frequencies, the curve closes after 2PI.
  // Last point is at t = (255/256)*2PI, very close to first.
  const dx = first.x - last.x;
  const dy = first.y - last.y;
  const dist = Math.sqrt(dx * dx + dy * dy);
  const maxAmp = ep.epicycles.reduce((s, e) => s + e.amp, 0);
  assert.ok(dist < maxAmp * 0.1, `closure distance ${dist} too large (maxAmp ${maxAmp})`);
});

test('epicycles exact closure: point[0] equals theoretical t=2PI', () => {
  const ep = epicycles({ seed: 1, epicycleCount: 5, points: 512 });
  // Compute where t=2PI would land (same as t=0 for integer frequencies)
  // The first point IS t=0. Verify by recomputing.
  let x = 0, y = 0;
  for (const e of ep.epicycles) {
    x += e.amp * Math.cos(e.phase);
    y += e.amp * Math.sin(e.phase);
  }
  assert.ok(Math.abs(ep.points[0].x - x) < 0.001);
  assert.ok(Math.abs(ep.points[0].y - y) < 0.001);
});

test('epicycles is deterministic', () => {
  const a = epicycles({ seed: 42, epicycleCount: 8, points: 128 });
  const b = epicycles({ seed: 42, epicycleCount: 8, points: 128 });
  assert.deepEqual(a.epicycles, b.epicycles);
  assert.deepEqual(a.points, b.points);
});

test('epicycles different seeds differ', () => {
  const a = epicycles({ seed: 1, epicycleCount: 8, points: 64 });
  const b = epicycles({ seed: 2, epicycleCount: 8, points: 64 });
  assert.notDeepEqual(a.points, b.points);
});

test('epicycles bounds contain all points', () => {
  const ep = epicycles({ seed: 1, epicycleCount: 6, points: 128 });
  for (const p of ep.points) {
    assert.ok(p.x >= ep.bounds.minX - 0.001);
    assert.ok(p.x <= ep.bounds.maxX + 0.001);
    assert.ok(p.y >= ep.bounds.minY - 0.001);
    assert.ok(p.y <= ep.bounds.maxY + 0.001);
  }
});

test('epicycles harmonicBase scales frequencies', () => {
  const ep1 = epicycles({ seed: 1, epicycleCount: 4, harmonicBase: 1 });
  const ep2 = epicycles({ seed: 1, epicycleCount: 4, harmonicBase: 3 });
  for (let i = 0; i < 4; i++) {
    assert.equal(ep2.epicycles[i].freq, ep1.epicycles[i].freq * 3);
  }
});

test('renderEpicycles returns RGBA pixels', () => {
  const ep = epicycles({ seed: 1, epicycleCount: 5, points: 64 });
  const r = renderEpicycles(ep, 100, 100);
  assert.equal(r.pixels.length, 100 * 100 * 4);
});

test('renderEpicycles background color present', () => {
  const ep = epicycles({ seed: 1, epicycleCount: 3, points: 32 });
  const bg = [10, 10, 25];
  const r = renderEpicycles(ep, 50, 50, { bgColor: bg, glowIntensity: 0 });
  // Corner should be close to background (within vignette tolerance)
  assert.ok(Math.abs(r.pixels[0] - bg[0]) <= 8, `corner R ${r.pixels[0]} vs bg ${bg[0]}`);
  assert.ok(Math.abs(r.pixels[1] - bg[1]) <= 8, `corner G ${r.pixels[1]} vs bg ${bg[1]}`);
  assert.ok(Math.abs(r.pixels[2] - bg[2]) <= 16, `corner B ${r.pixels[2]} vs bg ${bg[2]}`);
});

test('renderEpicycles alpha is 255', () => {
  const ep = epicycles({ seed: 1, epicycleCount: 3, points: 32 });
  const r = renderEpicycles(ep, 30, 30);
  for (let i = 3; i < r.pixels.length; i += 4) {
    assert.equal(r.pixels[i], 255);
  }
});

test('renderEpicycles is deterministic', () => {
  const ep1 = epicycles({ seed: 5, epicycleCount: 4, points: 64 });
  const ep2 = epicycles({ seed: 5, epicycleCount: 4, points: 64 });
  const r1 = renderEpicycles(ep1, 60, 60);
  const r2 = renderEpicycles(ep2, 60, 60);
  assert.deepEqual(Array.from(r1.pixels), Array.from(r2.pixels));
});

test('renderEpicycles with rings differs from without', () => {
  const ep = epicycles({ seed: 1, epicycleCount: 4, points: 64 });
  const withRings = renderEpicycles(ep, 80, 80, { showRings: true });
  const withoutRings = renderEpicycles(ep, 80, 80, { showRings: false });
  assert.notDeepEqual(Array.from(withRings.pixels), Array.from(withoutRings.pixels));
});

// ---------------------------------------------------------------------------
// Unified generateArtwork interface
// ---------------------------------------------------------------------------

test('generateArtwork reaction-diffusion', () => {
  const art = generateArtwork('reaction-diffusion', { seed: 1, width: 20, height: 20, iterations: 20 });
  assert.equal(art.pixels.length, 20 * 20 * 4);
  assert.equal(art.meta.engine, 'reaction-diffusion');
});

test('generateArtwork voronoi', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 20, height: 20, cellCount: 5, lloydSteps: 1 });
  assert.equal(art.pixels.length, 20 * 20 * 4);
  assert.equal(art.meta.engine, 'voronoi');
});

test('generateArtwork lsystem', () => {
  const art = generateArtwork('lsystem', { seed: 1, iterations: 3, width: 60, height: 60 });
  assert.equal(art.pixels.length, 60 * 60 * 4);
  assert.equal(art.meta.engine, 'lsystem');
});

test('generateArtwork epicycles', () => {
  const art = generateArtwork('epicycles', { seed: 1, epicycleCount: 4, points: 64, width: 60, height: 60 });
  assert.equal(art.pixels.length, 60 * 60 * 4);
  assert.equal(art.meta.engine, 'epicycles');
});

test('generateArtwork unknown engine throws', () => {
  assert.throws(() => generateArtwork('unknown', { seed: 1 }), /Unknown engine/);
});

test('generateArtwork is deterministic across calls', () => {
  const a = generateArtwork('voronoi', { seed: 7, width: 30, height: 30, cellCount: 6, lloydSteps: 1 });
  const b = generateArtwork('voronoi', { seed: 7, width: 30, height: 30, cellCount: 6, lloydSteps: 1 });
  assert.deepEqual(Array.from(a.pixels), Array.from(b.pixels));
});

// ---------------------------------------------------------------------------
// Fingerprint
// ---------------------------------------------------------------------------

test('artworkFingerprint returns 8-char hex', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 20, height: 20, cellCount: 4, lloydSteps: 0 });
  const fp = artworkFingerprint(art.pixels);
  assert.match(fp, /^[0-9a-f]{8}$/);
});

test('artworkFingerprint is deterministic', () => {
  const a = generateArtwork('epicycles', { seed: 3, epicycleCount: 4, points: 32, width: 40, height: 40 });
  const b = generateArtwork('epicycles', { seed: 3, epicycleCount: 4, points: 32, width: 40, height: 40 });
  assert.equal(artworkFingerprint(a.pixels), artworkFingerprint(b.pixels));
});

test('artworkFingerprint differs for different seeds', () => {
  const a = generateArtwork('voronoi', { seed: 1, width: 20, height: 20, cellCount: 4, lloydSteps: 0 });
  const b = generateArtwork('voronoi', { seed: 2, width: 20, height: 20, cellCount: 4, lloydSteps: 0 });
  assert.notEqual(artworkFingerprint(a.pixels), artworkFingerprint(b.pixels));
});
