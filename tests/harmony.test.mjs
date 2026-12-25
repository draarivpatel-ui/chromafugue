/**
 * Harmony telemetry tests: entropy, palette harmony, symmetry,
 * rule of thirds, full telemetry report.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  colorEntropy,
  paletteHarmony,
  symmetryIndex,
  ruleOfThirdsBalance,
  computeTelemetry,
} from '../src/engine/harmony.js';
import { generateArtwork } from '../src/engine/generators.js';
import { sonify } from '../src/engine/sonifier.js';

function makeTestPixels(width, height, fn) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = fn(x, y);
      const o = (y * width + x) * 4;
      pixels[o] = r;
      pixels[o + 1] = g;
      pixels[o + 2] = b;
      pixels[o + 3] = 255;
    }
  }
  return pixels;
}

// ---------------------------------------------------------------------------
// Color Entropy
// ---------------------------------------------------------------------------

test('colorEntropy of uniform image is 0', () => {
  const pixels = makeTestPixels(20, 20, () => [128, 128, 128]);
  assert.equal(colorEntropy(pixels), 0);
});

test('colorEntropy of black image is 0', () => {
  const pixels = makeTestPixels(20, 20, () => [0, 0, 0]);
  assert.equal(colorEntropy(pixels), 0);
});

test('colorEntropy of two-color image is 1 bit', () => {
  const pixels = makeTestPixels(20, 20, (x) => (x < 10 ? [0, 0, 0] : [255, 255, 255]));
  const h = colorEntropy(pixels);
  assert.ok(Math.abs(h - 1) < 0.01, `entropy ${h} should be ~1 bit`);
});

test('colorEntropy of 4-color image is 2 bits', () => {
  const colors = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0]];
  const pixels = makeTestPixels(20, 20, (x, y) => colors[(Math.floor(x / 10) + Math.floor(y / 10) * 2) % 4]);
  const h = colorEntropy(pixels);
  assert.ok(Math.abs(h - 2) < 0.01, `entropy ${h} should be ~2 bits`);
});

test('colorEntropy is non-negative', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 6, lloydSteps: 1 });
  assert.ok(colorEntropy(art.pixels) >= 0);
});

test('colorEntropy upper bound is 12 bits (4096 bins)', () => {
  const art = generateArtwork('epicycles', { seed: 1, epicycleCount: 8, points: 256, width: 80, height: 80 });
  const h = colorEntropy(art.pixels);
  assert.ok(h <= 12, `entropy ${h} exceeds 12 bits`);
});

test('colorEntropy is deterministic', () => {
  const art = generateArtwork('voronoi', { seed: 3, width: 40, height: 40, cellCount: 6, lloydSteps: 1 });
  assert.equal(colorEntropy(art.pixels), colorEntropy(art.pixels));
});

test('colorEntropy higher for more complex image', () => {
  const simple = makeTestPixels(40, 40, () => [100, 100, 100]);
  const complex = generateArtwork('reaction-diffusion', { seed: 1, width: 40, height: 40, iterations: 200 }).pixels;
  assert.ok(colorEntropy(complex) > colorEntropy(simple));
});

// ---------------------------------------------------------------------------
// Palette Harmony
// ---------------------------------------------------------------------------

test('paletteHarmony returns score in [0,100]', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 6, lloydSteps: 1 });
  const h = paletteHarmony(art.pixels);
  assert.ok(h.score >= 0 && h.score <= 100);
});

test('paletteHarmony returns dominantHues array', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 6, lloydSteps: 1, }, { palette: 'jewel' });
  const h = paletteHarmony(art.pixels);
  assert.ok(Array.isArray(h.dominantHues));
});

test('paletteHarmony returns harmonyType string', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 6, lloydSteps: 1 });
  const h = paletteHarmony(art.pixels);
  assert.equal(typeof h.harmonyType, 'string');
});

test('paletteHarmony achromatic image', () => {
  const pixels = makeTestPixels(20, 20, () => [128, 128, 128]);
  const h = paletteHarmony(pixels);
  assert.equal(h.harmonyType, 'achromatic');
});

test('paletteHarmony complementary colors score high', () => {
  // Red and cyan are complementary (180 apart)
  const pixels = makeTestPixels(40, 40, (x) => (x < 20 ? [255, 0, 0] : [0, 255, 255]));
  const h = paletteHarmony(pixels);
  assert.ok(h.score > 50, `complementary score ${h.score} should be > 50`);
});

test('paletteHarmony analogous colors detected', () => {
  // Three hues close together (30 degrees apart)
  const pixels = makeTestPixels(60, 40, (x) => {
    const section = Math.floor(x / 20);
    if (section === 0) return [255, 0, 0];       // red (0)
    if (section === 1) return [255, 128, 0];     // orange (~30)
    return [255, 255, 0];                         // yellow (~60)
  });
  const h = paletteHarmony(pixels);
  assert.ok(h.score > 30, `analogous score ${h.score}`);
});

test('paletteHarmony is deterministic', () => {
  const art = generateArtwork('voronoi', { seed: 5, width: 40, height: 40, cellCount: 6, lloydSteps: 1 });
  const h1 = paletteHarmony(art.pixels);
  const h2 = paletteHarmony(art.pixels);
  assert.deepEqual(h1, h2);
});

test('paletteHarmony dominant hues in [0,360)', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 60, height: 60, cellCount: 10, lloydSteps: 2 }, { palette: 'jewel' });
  const h = paletteHarmony(art.pixels);
  for (const hue of h.dominantHues) {
    assert.ok(hue >= 0 && hue < 360);
  }
});

// ---------------------------------------------------------------------------
// Symmetry Index
// ---------------------------------------------------------------------------

test('symmetryIndex returns bounds', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 6, lloydSteps: 1 });
  const s = symmetryIndex(art.pixels, 40, 40);
  assert.ok(s.bilateral >= 0 && s.bilateral <= 100);
  assert.ok(s.radial >= 0 && s.radial <= 100);
  assert.ok(s.overall >= 0 && s.overall <= 100);
});

test('symmetryIndex perfectly symmetric image scores high bilateral', () => {
  // Mirror-symmetric image
  const pixels = makeTestPixels(40, 40, (x, y) => {
    const mx = x < 20 ? x : 39 - x;
    const v = (mx * 12) % 256;
    return [v, v, v];
  });
  const s = symmetryIndex(pixels, 40, 40);
  assert.ok(s.bilateral > 95, `bilateral ${s.bilateral} should be > 95 for mirror image`);
});

test('symmetryIndex asymmetric image scores lower bilateral', () => {
  // Left black, right white
  const pixels = makeTestPixels(40, 40, (x) => (x < 20 ? [0, 0, 0] : [255, 255, 255]));
  const s = symmetryIndex(pixels, 40, 40);
  assert.ok(s.bilateral < 50, `bilateral ${s.bilateral} should be < 50 for asymmetric image`);
});

test('symmetryIndex uniform image has high symmetry', () => {
  const pixels = makeTestPixels(30, 30, () => [200, 100, 50]);
  const s = symmetryIndex(pixels, 30, 30);
  assert.ok(s.bilateral > 95);
  assert.ok(s.radial > 90);
});

test('symmetryIndex radial symmetry for concentric circles', () => {
  // Wide concentric rings centered at pixel-index center ((w-1)/2, (h-1)/2)
  const w = 60, h = 60;
  const ccx = (w - 1) / 2;
  const ccy = (h - 1) / 2;
  const pixels = makeTestPixels(w, h, (x, y) => {
    const dx = x - ccx, dy = y - ccy;
    const r = Math.sqrt(dx * dx + dy * dy);
    const v = Math.floor(r / 3) % 2 === 0 ? 255 : 0;
    return [v, v, v];
  });
  const s = symmetryIndex(pixels, w, h);
  assert.ok(s.radial > 90, `radial ${s.radial} should be high for concentric circles`);
});

test('symmetryIndex is deterministic', () => {
  const art = generateArtwork('epicycles', { seed: 1, epicycleCount: 6, points: 128, width: 60, height: 60 });
  const s1 = symmetryIndex(art.pixels, 60, 60);
  const s2 = symmetryIndex(art.pixels, 60, 60);
  assert.deepEqual(s1, s2);
});

test('symmetryIndex overall is average of bilateral and radial', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 6, lloydSteps: 1 });
  const s = symmetryIndex(art.pixels, 40, 40);
  assert.equal(s.overall, Math.round((s.bilateral + s.radial) / 2));
});

// ---------------------------------------------------------------------------
// Rule of Thirds
// ---------------------------------------------------------------------------

test('ruleOfThirdsBalance returns score in [0,100]', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 60, height: 60, cellCount: 6, lloydSteps: 1 });
  const r = ruleOfThirdsBalance(art.pixels, 60, 60);
  assert.ok(r.score >= 0 && r.score <= 100);
});

test('ruleOfThirdsBalance returns weights object', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 60, height: 60, cellCount: 6, lloydSteps: 1 });
  const r = ruleOfThirdsBalance(art.pixels, 60, 60);
  assert.ok(typeof r.weights.tl === 'number');
  assert.ok(typeof r.weights.tr === 'number');
  assert.ok(typeof r.weights.bl === 'number');
  assert.ok(typeof r.weights.br === 'number');
  assert.ok(typeof r.weights.center === 'number');
});

test('ruleOfThirdsBalance weights sum to ~1', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 60, height: 60, cellCount: 6, lloydSteps: 1 });
  const r = ruleOfThirdsBalance(art.pixels, 60, 60);
  const sum = r.weights.tl + r.weights.tr + r.weights.bl + r.weights.br + r.weights.center;
  assert.ok(Math.abs(sum - 1) < 0.01, `weights sum to ${sum}`);
});

test('ruleOfThirdsBalance center-weighted image has high center weight', () => {
  // Bright spot at center
  const pixels = makeTestPixels(60, 60, (x, y) => {
    const dx = x - 30, dy = y - 30;
    const d = Math.sqrt(dx * dx + dy * dy);
    const v = d < 10 ? 255 : 0;
    return [v, v, v];
  });
  const r = ruleOfThirdsBalance(pixels, 60, 60);
  assert.ok(r.weights.center > 0.5, `center weight ${r.weights.center} should dominate`);
});

test('ruleOfThirdsBalance is deterministic', () => {
  const art = generateArtwork('lsystem', { seed: 1, iterations: 3, width: 60, height: 60 });
  const r1 = ruleOfThirdsBalance(art.pixels, 60, 60);
  const r2 = ruleOfThirdsBalance(art.pixels, 60, 60);
  assert.deepEqual(r1, r2);
});

// ---------------------------------------------------------------------------
// Full Telemetry
// ---------------------------------------------------------------------------

test('computeTelemetry returns all fields', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 6, lloydSteps: 1 });
  const t = computeTelemetry(art.pixels, 40, 40);
  assert.ok(typeof t.entropy === 'number');
  assert.ok(typeof t.harmonyScore === 'number');
  assert.ok(typeof t.harmonyType === 'string');
  assert.ok(typeof t.bilateralSymmetry === 'number');
  assert.ok(typeof t.radialSymmetry === 'number');
  assert.ok(typeof t.symmetryIndex === 'number');
  assert.ok(typeof t.ruleOfThirds === 'number');
  assert.ok(typeof t.fingerprint === 'string');
});

test('computeTelemetry entropy in valid range', () => {
  const art = generateArtwork('epicycles', { seed: 1, epicycleCount: 6, points: 128, width: 60, height: 60 });
  const t = computeTelemetry(art.pixels, 60, 60);
  assert.ok(t.entropy >= 0 && t.entropy <= 12);
});

test('computeTelemetry harmony score in [0,100]', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 6, lloydSteps: 1 });
  const t = computeTelemetry(art.pixels, 40, 40);
  assert.ok(t.harmonyScore >= 0 && t.harmonyScore <= 100);
});

test('computeTelemetry symmetry in [0,100]', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 6, lloydSteps: 1 });
  const t = computeTelemetry(art.pixels, 40, 40);
  assert.ok(t.symmetryIndex >= 0 && t.symmetryIndex <= 100);
  assert.ok(t.bilateralSymmetry >= 0 && t.bilateralSymmetry <= 100);
  assert.ok(t.radialSymmetry >= 0 && t.radialSymmetry <= 100);
});

test('computeTelemetry ruleOfThirds in [0,100]', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 6, lloydSteps: 1 });
  const t = computeTelemetry(art.pixels, 40, 40);
  assert.ok(t.ruleOfThirds >= 0 && t.ruleOfThirds <= 100);
});

test('computeTelemetry fingerprint is 8-char hex', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 6, lloydSteps: 1 });
  const t = computeTelemetry(art.pixels, 40, 40);
  assert.match(t.fingerprint, /^[0-9a-f]{8}$/);
});

test('computeTelemetry with notes includes consonanceRatio', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 6, lloydSteps: 1 });
  const { score } = sonify(art.pixels, 40, 40, { beats: 8, seed: 1 });
  const t = computeTelemetry(art.pixels, 40, 40, score.notes);
  assert.ok(t.consonanceRatio !== null);
  assert.ok(t.consonanceRatio >= 0 && t.consonanceRatio <= 100);
});

test('computeTelemetry without notes has null consonance', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 6, lloydSteps: 1 });
  const t = computeTelemetry(art.pixels, 40, 40);
  assert.equal(t.consonanceRatio, null);
});

test('computeTelemetry is deterministic', () => {
  const art = generateArtwork('epicycles', { seed: 7, epicycleCount: 5, points: 64, width: 50, height: 50 });
  const t1 = computeTelemetry(art.pixels, 50, 50);
  const t2 = computeTelemetry(art.pixels, 50, 50);
  assert.deepEqual(t1, t2);
});

test('computeTelemetry fingerprint matches across identical generations', () => {
  const a = generateArtwork('voronoi', { seed: 42, width: 40, height: 40, cellCount: 6, lloydSteps: 2 });
  const b = generateArtwork('voronoi', { seed: 42, width: 40, height: 40, cellCount: 6, lloydSteps: 2 });
  const ta = computeTelemetry(a.pixels, 40, 40);
  const tb = computeTelemetry(b.pixels, 40, 40);
  assert.equal(ta.fingerprint, tb.fingerprint);
});

test('computeTelemetry fingerprint differs for different seeds', () => {
  const a = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 6, lloydSteps: 2 });
  const b = generateArtwork('voronoi', { seed: 2, width: 40, height: 40, cellCount: 6, lloydSteps: 2 });
  const ta = computeTelemetry(a.pixels, 40, 40);
  const tb = computeTelemetry(b.pixels, 40, 40);
  assert.notEqual(ta.fingerprint, tb.fingerprint);
});
