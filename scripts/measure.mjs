#!/usr/bin/env node
/**
 * Measure telemetry for all 6 presets at full resolution.
 * Used to populate README.md and DEVPOST_SUBMISSION_PACK.md tables.
 */
import { PRESETS } from '../src/engine/presets.js';
import { generateArtwork } from '../src/engine/generators.js';
import { sonify } from '../src/engine/sonifier.js';
import { computeTelemetry } from '../src/engine/harmony.js';
import { buildMidi } from '../src/engine/export.js';

const CANVAS = 480;
const RD_SIZE = 240;

const ENGINE_LABELS = {
  voronoi: 'Voronoi',
  'reaction-diffusion': 'Reaction-Diffusion',
  lsystem: 'L-System',
  epicycles: 'Epicycles',
};

const HARMONY_LABELS = {
  splitComplementary: 'split-complementary',
};

console.log('| Preset | Engine | Scale | Entropy (bits) | Harmony | Symmetry | Consonance | Notes | MIDI bytes | FNV-1a |');
console.log('|---|---|---|---|---|---|---|---|---|---|');

for (const preset of PRESETS) {
  const isRD = preset.engine === 'reaction-diffusion';
  const w = isRD ? RD_SIZE : CANVAS;
  const h = isRD ? RD_SIZE : CANVAS;
  const params = { ...preset.engineParams, width: w, height: h };
  const art = generateArtwork(preset.engine, params, preset.renderOptions);
  const { score } = sonify(art.pixels, art.width, art.height, {
    beats: preset.beats,
    scanMode: preset.scanMode,
    scaleName: preset.scaleName,
    rootMidi: preset.rootMidi,
    tempo: preset.tempo,
    seed: preset.engineParams.seed,
  });
  const t = computeTelemetry(art.pixels, art.width, art.height, score.notes);
  const midi = buildMidi(score.notes, { tempo: preset.tempo });

  // Coverage: fraction of pixels that differ from the most common color
  const colorCounts = new Map();
  for (let i = 0; i < art.pixels.length; i += 4) {
    const key = (art.pixels[i] << 16) | (art.pixels[i + 1] << 8) | art.pixels[i + 2];
    colorCounts.set(key, (colorCounts.get(key) || 0) + 1);
  }
  let maxCount = 0;
  for (const c of colorCounts.values()) maxCount = Math.max(maxCount, c);
  const total = art.pixels.length / 4;
  const coverage = ((total - maxCount) / total * 100).toFixed(1);

  const engineLabel = ENGINE_LABELS[preset.engine] || preset.engine;
  const harmonyLabel = HARMONY_LABELS[t.harmonyType] || t.harmonyType;

  console.log(
    `| ${preset.name} | ${engineLabel} | ${preset.scaleName} | ` +
    `${t.entropy} | ${t.harmonyScore} (${harmonyLabel}) | ${t.symmetryIndex} | ` +
    `${t.consonanceRatio}% | ${score.notes.length} | ${midi.length} | \`${t.fingerprint}\` | ` +
    `coverage=${coverage}% distinctColors=${colorCounts.size}`
  );
}
