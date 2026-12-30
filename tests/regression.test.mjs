/**
 * Regression tests for R1 adversarial review fixes.
 * Verifies: Voronoi SVG polygons, Kyoto lushness, Coral entropy,
 * Celestial coverage, Lloyd relaxation balance, click-free stopPlayback.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRESETS, getPreset } from '../src/engine/presets.js';
import { generateArtwork, voronoi, lsystem, reactionDiffusion, renderReactionDiffusion, epicycles, renderEpicycles } from '../src/engine/generators.js';
import { voronoiToSvg, voronoiCellPolygon } from '../src/engine/export.js';
import { computeTelemetry, colorEntropy } from '../src/engine/harmony.js';
import { sonify } from '../src/engine/sonifier.js';

// ---------------------------------------------------------------------------
// Helper: compute non-background coverage (fraction of pixels not matching
// the single most common color)
// ---------------------------------------------------------------------------
function coveragePercent(pixels) {
  const colorCounts = new Map();
  for (let i = 0; i < pixels.length; i += 4) {
    const key = (pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2];
    colorCounts.set(key, (colorCounts.get(key) || 0) + 1);
  }
  let maxCount = 0;
  for (const c of colorCounts.values()) maxCount = Math.max(maxCount, c);
  const total = pixels.length / 4;
  return ((total - maxCount) / total) * 100;
}

// ---------------------------------------------------------------------------
// Fix 3: Voronoi SVG export uses exact polygons, not circle placeholders
// ---------------------------------------------------------------------------

test('REGRESSION: voronoiToSvg emits polygons, zero circle placeholders', () => {
  const preset = getPreset('cathedral-fugue');
  const art = generateArtwork('voronoi', { ...preset.engineParams, width: 80, height: 80 }, preset.renderOptions);
  const { seeds } = art.meta.voronoi;
  const cellColors = seeds.map(() => [100, 150, 200]);
  const svg = voronoiToSvg(art.meta.voronoi, cellColors);

  const polygonCount = (svg.match(/<polygon/g) || []).length;
  const circleCount = (svg.match(/<circle/g) || []).length;

  assert.ok(polygonCount > 0, 'must emit at least one polygon');
  assert.equal(circleCount, 0, 'must emit zero circle placeholder cells');
  assert.equal(polygonCount, seeds.length, 'one polygon per seed');
});

test('REGRESSION: voronoiCellPolygon produces valid convex polygons within bounds', () => {
  const seeds = [
    { x: 10, y: 10 },
    { x: 30, y: 10 },
    { x: 20, y: 30 },
    { x: 5, y: 25 },
  ];
  const width = 40;
  const height = 40;

  for (let i = 0; i < seeds.length; i++) {
    const poly = voronoiCellPolygon(seeds, i, width, height);
    assert.ok(poly.length >= 3, `cell ${i} should have at least 3 vertices, got ${poly.length}`);
    for (const p of poly) {
      assert.ok(p.x >= -0.01 && p.x <= width + 0.01, `cell ${i} vertex x=${p.x} out of bounds`);
      assert.ok(p.y >= -0.01 && p.y <= height + 0.01, `cell ${i} vertex y=${p.y} out of bounds`);
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), `cell ${i} vertex must be finite`);
    }
  }
});

test('REGRESSION: voronoiCellPolygon is deterministic', () => {
  const seeds = [
    { x: 10, y: 10 },
    { x: 30, y: 20 },
    { x: 20, y: 35 },
  ];
  const a = voronoiCellPolygon(seeds, 0, 40, 40);
  const b = voronoiCellPolygon(seeds, 0, 40, 40);
  assert.deepEqual(a, b);
});

test('REGRESSION: voronoiCellPolygon for single seed returns full bounding box', () => {
  const seeds = [{ x: 20, y: 20 }];
  const poly = voronoiCellPolygon(seeds, 0, 40, 40);
  assert.equal(poly.length, 4);
  // Should be the full canvas bounding box
  const xs = poly.map((p) => p.x).sort((a, b) => a - b);
  const ys = poly.map((p) => p.y).sort((a, b) => a - b);
  assert.equal(xs[0], 0);
  assert.equal(xs[xs.length - 1], 40);
  assert.equal(ys[0], 0);
  assert.equal(ys[ys.length - 1], 40);
});

// ---------------------------------------------------------------------------
// Fix 1: Kyoto Ink Botanical Etude is lush (not sparse)
// ---------------------------------------------------------------------------

test('REGRESSION: Kyoto preset grammar includes L leaf commands', () => {
  const preset = getPreset('kyoto-ink-etude');
  const rules = preset.engineParams.rules;
  const ruleStr = JSON.stringify(rules);
  assert.ok(ruleStr.includes('L'), 'Kyoto grammar must include L leaf commands');
});

test('REGRESSION: Kyoto preset produces non-empty leaves array', () => {
  const preset = getPreset('kyoto-ink-etude');
  const ls = lsystem({ ...preset.engineParams });
  assert.ok(ls.leaves.length > 0, `Kyoto must produce leaves, got ${ls.leaves.length}`);
  assert.ok(ls.leaves.length >= 50, `Kyoto should produce many leaves (>=50), got ${ls.leaves.length}`);
});

test('REGRESSION: Kyoto preset achieves rich entropy (>= 2.0 bits)', () => {
  const preset = getPreset('kyoto-ink-etude');
  const art = generateArtwork('lsystem', { ...preset.engineParams, width: 480, height: 480 }, preset.renderOptions);
  const entropy = colorEntropy(art.pixels);
  assert.ok(entropy >= 2.0, `Kyoto entropy ${entropy.toFixed(2)} bits should be >= 2.0`);
});

test('REGRESSION: Kyoto preset achieves non-background coverage (>= 25%)', () => {
  const preset = getPreset('kyoto-ink-etude');
  const art = generateArtwork('lsystem', { ...preset.engineParams, width: 480, height: 480 }, preset.renderOptions);
  const coverage = coveragePercent(art.pixels);
  assert.ok(coverage >= 25, `Kyoto coverage ${coverage.toFixed(1)}% should be >= 25%`);
});

test('REGRESSION: Kyoto preset has many segments (lush, not sparse)', () => {
  const preset = getPreset('kyoto-ink-etude');
  const ls = lsystem({ ...preset.engineParams });
  assert.ok(ls.segments.length >= 500, `Kyoto should have >=500 segments, got ${ls.segments.length}`);
});

// ---------------------------------------------------------------------------
// Fix 2: Coral Reef Pulse achieves rich entropy (not flat dark swamp)
// ---------------------------------------------------------------------------

test('REGRESSION: Coral Reef Pulse uses coral-regime f/k parameters', () => {
  const preset = getPreset('coral-reef-pulse');
  const { f, k } = preset.engineParams;
  // Coral/labyrinth regime: f around 0.037, k around 0.06
  assert.ok(f >= 0.03 && f <= 0.04, `f=${f} should be in coral regime [0.03, 0.04]`);
  assert.ok(k >= 0.055 && k <= 0.065, `k=${k} should be in coral regime [0.055, 0.065]`);
});

test('REGRESSION: Coral Reef Pulse achieves rich entropy (>= 3.5 bits)', () => {
  const preset = getPreset('coral-reef-pulse');
  const art = generateArtwork('reaction-diffusion', { ...preset.engineParams, width: 240, height: 240 }, preset.renderOptions);
  const entropy = colorEntropy(art.pixels);
  assert.ok(entropy >= 3.5, `Coral entropy ${entropy.toFixed(2)} bits should be >= 3.5`);
});

test('REGRESSION: Coral Reef Pulse has non-flat color coverage (>= 50%)', () => {
  const preset = getPreset('coral-reef-pulse');
  const art = generateArtwork('reaction-diffusion', { ...preset.engineParams, width: 240, height: 240 }, preset.renderOptions);
  const coverage = coveragePercent(art.pixels);
  assert.ok(coverage >= 50, `Coral coverage ${coverage.toFixed(1)}% should be >= 50% (not flat swamp)`);
});

test('REGRESSION: renderReactionDiffusion normalizes v against dynamic range', () => {
  // Create an RD field with a known small dynamic range
  const rd = reactionDiffusion({ width: 60, height: 60, seed: 1, iterations: 500, f: 0.037, k: 0.06, seedCount: 20 });
  let vMin = Infinity, vMax = -Infinity;
  for (let i = 0; i < rd.v.length; i++) {
    if (rd.v[i] < vMin) vMin = rd.v[i];
    if (rd.v[i] > vMax) vMax = rd.v[i];
  }
  // After normalization, the rendered output should use a wide range of colors
  const rendered = renderReactionDiffusion(rd, 'coral', 0);
  const entropy = colorEntropy(rendered.pixels);
  assert.ok(entropy >= 2.0, `Normalized RD entropy ${entropy.toFixed(2)} should be >= 2.0 (vMax=${vMax.toFixed(3)}, vMin=${vMin.toFixed(3)})`);
});

// ---------------------------------------------------------------------------
// Fix 4: Celestial Epicycle Waltz has rich multi-harmonic coverage
// ---------------------------------------------------------------------------

test('REGRESSION: Celestial Waltz uses many epicycles (>= 12)', () => {
  const preset = getPreset('celestial-waltz');
  assert.ok(preset.engineParams.epicycleCount >= 12, `Celestial should have >=12 epicycles, got ${preset.engineParams.epicycleCount}`);
});

test('REGRESSION: Celestial Waltz achieves non-background coverage (>= 30%)', () => {
  const preset = getPreset('celestial-waltz');
  const art = generateArtwork('epicycles', { ...preset.engineParams, width: 480, height: 480 }, preset.renderOptions);
  const coverage = coveragePercent(art.pixels);
  assert.ok(coverage >= 30, `Celestial coverage ${coverage.toFixed(1)}% should be >= 30%`);
});

test('REGRESSION: Celestial Waltz achieves rich entropy (>= 1.5 bits)', () => {
  const preset = getPreset('celestial-waltz');
  const art = generateArtwork('epicycles', { ...preset.engineParams, width: 480, height: 480 }, preset.renderOptions);
  const entropy = colorEntropy(art.pixels);
  assert.ok(entropy >= 1.5, `Celestial entropy ${entropy.toFixed(2)} bits should be >= 1.5`);
});

test('REGRESSION: epicycles amplitude decay is 1/sqrt(f) not 1/f (richer harmonics)', () => {
  const ep = epicycles({ seed: 1, epicycleCount: 10, baseRadius: 100, harmonicBase: 1 });
  // With 1/sqrt(f) decay, the ratio of amp[0] to amp[9] should be ~sqrt(10) ≈ 3.16
  // With old 1/f decay, it would be ~10
  const sorted = [...ep.epicycles].sort((a, b) => a.freq - b.freq);
  const ratio = sorted[0].amp / sorted[sorted.length - 1].amp;
  assert.ok(ratio < 6, `amplitude ratio ${ratio.toFixed(2)} should be < 6 (1/sqrt(f) decay, not 1/f)`);
});

// ---------------------------------------------------------------------------
// Fix 6: Lloyd relaxation produces balanced cell sizes (max/min ratio < 2.5)
// ---------------------------------------------------------------------------

test('REGRESSION: Lloyd relaxation with 12 steps achieves max/min cell area ratio < 2.5', () => {
  const v = voronoi({ width: 120, height: 120, seed: 1147, cellCount: 48, lloydSteps: 12 });
  const counts = new Array(v.seeds.length).fill(0);
  for (let i = 0; i < v.labels.length; i++) counts[v.labels[i]]++;
  const minCount = Math.min(...counts);
  const maxCount = Math.max(...counts);
  const ratio = maxCount / minCount;
  assert.ok(ratio < 2.5, `Lloyd(12) max/min cell ratio ${ratio.toFixed(2)} should be < 2.5 (min=${minCount}, max=${maxCount})`);
});

test('REGRESSION: Lloyd relaxation improves balance over 0 steps', () => {
  const v0 = voronoi({ width: 120, height: 120, seed: 1147, cellCount: 48, lloydSteps: 0 });
  const v12 = voronoi({ width: 120, height: 120, seed: 1147, cellCount: 48, lloydSteps: 12 });

  const ratioOf = (v) => {
    const counts = new Array(v.seeds.length).fill(0);
    for (let i = 0; i < v.labels.length; i++) counts[v.labels[i]]++;
    return Math.max(...counts) / Math.min(...counts);
  };

  const r0 = ratioOf(v0);
  const r12 = ratioOf(v12);
  assert.ok(r12 < r0, `Lloyd(12) ratio ${r12.toFixed(2)} should be better than Lloyd(0) ratio ${r0.toFixed(2)}`);
});

test('REGRESSION: Cathedral and Bauhaus presets use lloydSteps >= 12', () => {
  const cathedral = getPreset('cathedral-fugue');
  const bauhaus = getPreset('bauhaus-canon');
  assert.ok(cathedral.engineParams.lloydSteps >= 12, `Cathedral lloydSteps=${cathedral.engineParams.lloydSteps} should be >= 12`);
  assert.ok(bauhaus.engineParams.lloydSteps >= 12, `Bauhaus lloydSteps=${bauhaus.engineParams.lloydSteps} should be >= 12`);
});

// ---------------------------------------------------------------------------
// Fix 5: stopPlayback click-free (structural verification)
// ---------------------------------------------------------------------------

test('REGRESSION: stopPlayback source contains gain ramp (click-free)', async () => {
  const { readFileSync } = await import('node:fs');
  const { join, dirname } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const appSource = readFileSync(join(root, 'src', 'app.js'), 'utf-8');

  // Verify the stopPlayback function contains a gain ramp before stopping
  const stopFnMatch = appSource.match(/function stopPlayback\(\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(stopFnMatch, 'stopPlayback function should exist');
  const stopFnBody = stopFnMatch[1];

  assert.ok(
    stopFnBody.includes('linearRampToValueAtTime') || stopFnBody.includes('exponentialRampToValueAtTime'),
    'stopPlayback must ramp gain before stopping (click-free)'
  );
  assert.ok(
    stopFnBody.includes('0.0001'),
    'stopPlayback must ramp to 0.0001 (near-zero, not instant zero)'
  );
});

// ---------------------------------------------------------------------------
// Full pipeline: all 6 presets produce valid output after fixes
// ---------------------------------------------------------------------------

test('REGRESSION: all 6 presets generate artwork with entropy > 1.5 bits', () => {
  for (const preset of PRESETS) {
    const isRD = preset.engine === 'reaction-diffusion';
    const w = isRD ? 240 : 480;
    const h = isRD ? 240 : 480;
    const art = generateArtwork(preset.engine, { ...preset.engineParams, width: w, height: h }, preset.renderOptions);
    const entropy = colorEntropy(art.pixels);
    assert.ok(entropy > 1.5, `${preset.id} entropy ${entropy.toFixed(2)} should be > 1.5 bits`);
  }
});

test('REGRESSION: all 6 presets achieve coverage > 25%', () => {
  for (const preset of PRESETS) {
    const isRD = preset.engine === 'reaction-diffusion';
    const w = isRD ? 240 : 480;
    const h = isRD ? 240 : 480;
    const art = generateArtwork(preset.engine, { ...preset.engineParams, width: w, height: h }, preset.renderOptions);
    const coverage = coveragePercent(art.pixels);
    assert.ok(coverage > 25, `${preset.id} coverage ${coverage.toFixed(1)}% should be > 25%`);
  }
});

// ---------------------------------------------------------------------------
// P0-1: AI disclosure is visible on the live page footer
// ---------------------------------------------------------------------------

test('REGRESSION: index.html footer contains the honest AI disclosure sentence', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const html = readFileSync(join(root, 'index.html'), 'utf-8');
  assert.ok(
    html.includes('AI coding tools wrote most of the code and tests.'),
    'index.html must contain the exact AI disclosure sentence in the footer'
  );
});
