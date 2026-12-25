/**
 * ChromaFugue Mathematical Aesthetics & Color-Harmony Telemetry
 * Computes quantitative visual and musical metrics from canvas pixels
 * and note scores.
 *
 * Metrics:
 * - Shannon Color Entropy (bits)
 * - Palette Harmony Score (0-100)
 * - Bilateral/Radial Symmetry Index (0-100)
 * - Rule-of-Thirds Visual Balance
 * - Harmonic Consonance Ratio (%)
 * - FNV-1a Artwork Fingerprint Hash
 */

import { clamp } from './prng.js';
import { luminance, rgbToHsl } from './generators.js';
import { fnv1a } from './prng.js';
import { consonanceRatio } from './sonifier.js';

// ---------------------------------------------------------------------------
// Shannon Color Entropy
// ---------------------------------------------------------------------------

/**
 * Compute Shannon entropy of the color distribution (in bits).
 * Quantizes colors to a 3D histogram (4 bits per channel = 4096 bins).
 * @param {Uint8ClampedArray} pixels - RGBA data
 * @returns {number} entropy in bits (0 to 12)
 */
export function colorEntropy(pixels) {
  const bins = new Map();
  const total = pixels.length / 4;

  for (let i = 0; i < pixels.length; i += 4) {
    // Quantize to 4 bits per channel
    const r = pixels[i] >> 4;
    const g = pixels[i + 1] >> 4;
    const b = pixels[i + 2] >> 4;
    const key = (r << 8) | (g << 4) | b;
    bins.set(key, (bins.get(key) || 0) + 1);
  }

  let entropy = 0;
  for (const count of bins.values()) {
    const p = count / total;
    if (p > 0) {
      entropy -= p * Math.log2(p);
    }
  }
  return entropy;
}

// ---------------------------------------------------------------------------
// Palette Harmony Score
// ---------------------------------------------------------------------------

/**
 * Compute palette harmony score (0-100) based on hue relationships.
 * Checks how well the dominant hues align with classic harmony schemes:
 * complementary, triadic, analogous, split-complementary.
 *
 * @param {Uint8ClampedArray} pixels
 * @returns {{ score: number, dominantHues: number[], harmonyType: string }}
 */
export function paletteHarmony(pixels) {
  // Build hue histogram (36 bins, 10 degrees each)
  const hueBins = new Array(36).fill(0);
  let total = 0;

  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
    const [h, s, l] = rgbToHsl(r, g, b);
    // Skip near-grayscale pixels
    if (s < 0.15 || l < 0.1 || l > 0.95) continue;
    const bin = Math.floor(h / 10) % 36;
    hueBins[bin]++;
    total++;
  }

  if (total === 0) {
    return { score: 50, dominantHues: [], harmonyType: 'achromatic' };
  }

  // Find dominant hues (peaks in histogram)
  const threshold = total * 0.02;
  const dominantHues = [];
  for (let i = 0; i < 36; i++) {
    if (hueBins[i] >= threshold) {
      dominantHues.push(i * 10 + 5);
    }
  }

  if (dominantHues.length === 0) {
    return { score: 50, dominantHues: [], harmonyType: 'achromatic' };
  }

  // Score against harmony templates
  const scores = {
    complementary: scoreComplementary(dominantHues),
    triadic: scoreTriadic(dominantHues),
    analogous: scoreAnalogous(dominantHues),
    splitComplementary: scoreSplitComplementary(dominantHues),
  };

  const bestType = Object.entries(scores).reduce((a, b) => (b[1] > a[1] ? b : a));
  const [harmonyType, rawScore] = bestType;

  // Normalize: more dominant hues up to a point increases richness
  const richnessBonus = Math.min(dominantHues.length * 5, 20);
  const score = clamp(Math.round(rawScore + richnessBonus), 0, 100);

  return { score, dominantHues, harmonyType };
}

function hueDistance(h1, h2) {
  const d = Math.abs(h1 - h2) % 360;
  return d > 180 ? 360 - d : d;
}

function scoreComplementary(hues) {
  // Best when two clusters ~180 apart
  if (hues.length < 2) return 30;
  let best = 0;
  for (let i = 0; i < hues.length; i++) {
    for (let j = i + 1; j < hues.length; j++) {
      const d = hueDistance(hues[i], hues[j]);
      const score = Math.max(0, 100 - Math.abs(d - 180) * 1.5);
      best = Math.max(best, score);
    }
  }
  return best;
}

function scoreTriadic(hues) {
  // Best when three clusters ~120 apart
  if (hues.length < 3) return 20;
  let best = 0;
  for (let i = 0; i < hues.length; i++) {
    for (let j = i + 1; j < hues.length; j++) {
      for (let k = j + 1; k < hues.length; k++) {
        const d1 = hueDistance(hues[i], hues[j]);
        const d2 = hueDistance(hues[j], hues[k]);
        const d3 = hueDistance(hues[i], hues[k]);
        const err = Math.abs(d1 - 120) + Math.abs(d2 - 120) + Math.abs(d3 - 120);
        const score = Math.max(0, 100 - err * 0.5);
        best = Math.max(best, score);
      }
    }
  }
  return best;
}

function scoreAnalogous(hues) {
  // Best when hues are within 60 degrees of each other
  if (hues.length < 2) return 40;
  const min = Math.min(...hues);
  const max = Math.max(...hues);
  const spread = max - min;
  if (spread <= 60) return 100 - spread * 0.5;
  return Math.max(0, 60 - (spread - 60) * 0.5);
}

function scoreSplitComplementary(hues) {
  // One base hue + two hues ~150 and ~210 from base
  if (hues.length < 3) return 20;
  let best = 0;
  for (let i = 0; i < hues.length; i++) {
    for (let j = 0; j < hues.length; j++) {
      if (i === j) continue;
      for (let k = 0; k < hues.length; k++) {
        if (k === i || k === j) continue;
        const d1 = hueDistance(hues[i], hues[j]);
        const d2 = hueDistance(hues[i], hues[k]);
        const err = Math.abs(d1 - 150) + Math.abs(d2 - 210);
        const score = Math.max(0, 100 - err * 0.4);
        best = Math.max(best, score);
      }
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Symmetry Index
// ---------------------------------------------------------------------------

/**
 * Compute bilateral (mirror) and radial symmetry index (0-100).
 * @param {Uint8ClampedArray} pixels
 * @param {number} width
 * @param {number} height
 * @returns {{ bilateral: number, radial: number, overall: number }}
 */
export function symmetryIndex(pixels, width, height) {
  // Bilateral: compare left half with mirrored right half
  let bilateralDiff = 0;
  let bilateralCount = 0;
  const halfW = Math.floor(width / 2);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < halfW; x++) {
      const o1 = (y * width + x) * 4;
      const o2 = (y * width + (width - 1 - x)) * 4;
      const l1 = luminance(pixels[o1], pixels[o1 + 1], pixels[o1 + 2]);
      const l2 = luminance(pixels[o2], pixels[o2 + 1], pixels[o2 + 2]);
      bilateralDiff += Math.abs(l1 - l2);
      bilateralCount++;
    }
  }
  const bilateral = bilateralCount > 0
    ? clamp(Math.round((1 - bilateralDiff / bilateralCount) * 100), 0, 100)
    : 0;

  // Radial: compare each pixel with its 180-degree rotation counterpart.
  // For a radially symmetric image, pixel at (x, y) should match the pixel
  // at the point-reflected position through the image center.
  // Center in pixel-index space is ((width-1)/2, (height-1)/2).
  const cx2 = width - 1; // 2 * centerX
  const cy2 = height - 1; // 2 * centerY

  let radialDiff = 0;
  let radialCount = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const mx = cx2 - x;
      const my = cy2 - y;
      if (mx === x && my === y) continue; // center pixel maps to itself
      const o1 = (y * width + x) * 4;
      const o2 = (my * width + mx) * 4;
      const l1 = luminance(pixels[o1], pixels[o1 + 1], pixels[o1 + 2]);
      const l2 = luminance(pixels[o2], pixels[o2 + 1], pixels[o2 + 2]);
      radialDiff += Math.abs(l1 - l2);
      radialCount++;
    }
  }

  const radial = radialCount > 0
    ? clamp(Math.round((1 - radialDiff / radialCount) * 100), 0, 100)
    : 0;

  const overall = Math.round((bilateral + radial) / 2);
  return { bilateral, radial, overall };
}

// ---------------------------------------------------------------------------
// Rule of Thirds Balance
// ---------------------------------------------------------------------------

/**
 * Compute rule-of-thirds visual balance (0-100).
 * Measures how much visual weight (luminance * saturation) falls near
 * the four rule-of-thirds intersection points vs. center.
 *
 * @param {Uint8ClampedArray} pixels
 * @param {number} width
 * @param {number} height
 * @returns {{ score: number, weights: { tl: number, tr: number, bl: number, br: number, center: number } }}
 */
export function ruleOfThirdsBalance(pixels, width, height) {
  const points = {
    tl: [width / 3, height / 3],
    tr: [(2 * width) / 3, height / 3],
    bl: [width / 3, (2 * height) / 3],
    br: [(2 * width) / 3, (2 * height) / 3],
    center: [width / 2, height / 2],
  };

  const weights = { tl: 0, tr: 0, bl: 0, br: 0, center: 0 };
  const radius = Math.min(width, height) / 6;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const r = pixels[o], g = pixels[o + 1], b = pixels[o + 2];
      const lum = luminance(r, g, b);
      const [, s] = rgbToHsl(r, g, b);
      const weight = lum * (0.5 + s * 0.5);

      for (const [key, [px, py]] of Object.entries(points)) {
        const dx = x - px;
        const dy = y - py;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < radius) {
          const falloff = 1 - dist / radius;
          weights[key] += weight * falloff;
        }
      }
    }
  }

  // Normalize weights
  const total = Object.values(weights).reduce((s, v) => s + v, 0) || 1;
  for (const k of Object.keys(weights)) {
    weights[k] /= total;
  }

  // Ideal: thirds points carry more weight than center
  const thirdsWeight = weights.tl + weights.tr + weights.bl + weights.br;
  const centerWeight = weights.center;
  // Good balance: thirds ~ 70-90%, center ~ 10-30%
  const thirdsScore = thirdsWeight > 0.5 ? Math.min(100, thirdsWeight * 120) : thirdsWeight * 80;
  const distributionScore = 100 - Math.abs(0.25 - weights.tl) * 200
    - Math.abs(0.25 - weights.tr) * 200
    - Math.abs(0.25 - weights.bl) * 200
    - Math.abs(0.25 - weights.br) * 200;
  const score = clamp(Math.round(thirdsScore * 0.6 + Math.max(0, distributionScore) * 0.4), 0, 100);

  return { score, weights };
}

// ---------------------------------------------------------------------------
// Full telemetry report
// ---------------------------------------------------------------------------

/**
 * Compute the complete aesthetics telemetry report.
 * @param {Uint8ClampedArray} pixels
 * @param {number} width
 * @param {number} height
 * @param {Array} [notes] - note events for consonance (optional)
 * @returns {object} full telemetry
 */
export function computeTelemetry(pixels, width, height, notes = null) {
  const entropy = colorEntropy(pixels);
  const harmony = paletteHarmony(pixels);
  const symmetry = symmetryIndex(pixels, width, height);
  const thirds = ruleOfThirdsBalance(pixels, width, height);
  const consonance = notes ? consonanceRatio(notes) : null;
  const fingerprint = fnv1a(pixels);

  return {
    entropy: Math.round(entropy * 100) / 100,
    entropyBits: Math.round(entropy * 100) / 100,
    harmonyScore: harmony.score,
    harmonyType: harmony.harmonyType,
    dominantHues: harmony.dominantHues,
    bilateralSymmetry: symmetry.bilateral,
    radialSymmetry: symmetry.radial,
    symmetryIndex: symmetry.overall,
    ruleOfThirds: thirds.score,
    thirdsWeights: thirds.weights,
    consonanceRatio: consonance,
    fingerprint,
  };
}
