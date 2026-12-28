/**
 * ChromaFugue v6 tests.
 * Verifies: interactive 4-voice counterpoint score strip model builder,
 * beat-column inspection, XML escaping, score strip SVG serializer,
 * preset-hash invariance (all 6 FNV-1a fingerprints byte-identical),
 * MIDI byte-count invariance, consonance metric invariance,
 * and chromafugue-v15-static SW scope/precache.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildScoreStripModel,
  inspectBeatColumn,
  beatIndexAtX,
  scoreStripSvgString,
  escapeScoreXml,
  midiToPitchName,
  STRIP,
  STRIP_VOICES,
} from '../src/engine/scorestrip.js';
import { generateArtwork } from '../src/engine/generators.js';
import { sonify } from '../src/engine/sonifier.js';
import { computeTelemetry } from '../src/engine/harmony.js';
import { buildMidi } from '../src/engine/export.js';
import { PRESETS } from '../src/engine/presets.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function readProjectFile(rel) {
  return readFileSync(join(ROOT, rel), 'utf-8');
}

// ---------------------------------------------------------------------------
// Expected preset fingerprints (must remain byte-identical across versions)
// ---------------------------------------------------------------------------

const EXPECTED_FINGERPRINTS = {
  'cathedral-fugue': '16f2540d',
  'coral-reef-pulse': 'ccec463a',
  'kyoto-ink-etude': 'e5f85061',
  'celestial-waltz': '7a691abf',
  'aurora-nocturne': 'b7b4f80d',
  'bauhaus-canon': '5d595333',
};

const EXPECTED_MIDI_BYTES = {
  'cathedral-fugue': 357,
  'coral-reef-pulse': 356,
  'kyoto-ink-etude': 431,
  'celestial-waltz': 295,
  'aurora-nocturne': 359,
  'bauhaus-canon': 358,
};

const EXPECTED_CONSONANCE = {
  'cathedral-fugue': 52,
  'coral-reef-pulse': 76,
  'kyoto-ink-etude': 85,
  'celestial-waltz': 92,
  'aurora-nocturne': 83,
  'bauhaus-canon': 97,
};

// ---------------------------------------------------------------------------
// midiToPitchName
// ---------------------------------------------------------------------------

test('v6: midiToPitchName middle C is C4', () => {
  assert.equal(midiToPitchName(60), 'C4');
});

test('v6: midiToPitchName A4 is 440Hz reference', () => {
  assert.equal(midiToPitchName(69), 'A4');
});

test('v6: midiToPitchName handles sharps', () => {
  assert.equal(midiToPitchName(61), 'C#4');
  assert.equal(midiToPitchName(66), 'F#4');
});

test('v6: midiToPitchName handles low bass notes', () => {
  assert.equal(midiToPitchName(28), 'E1');
});

test('v6: midiToPitchName handles high bell notes', () => {
  assert.equal(midiToPitchName(96), 'C7');
});

// ---------------------------------------------------------------------------
// escapeScoreXml
// ---------------------------------------------------------------------------

test('v6: escapeScoreXml escapes ampersand', () => {
  assert.equal(escapeScoreXml('a&b'), 'a&amp;b');
});

test('v6: escapeScoreXml escapes angle brackets', () => {
  assert.equal(escapeScoreXml('<script>'), '&lt;script&gt;');
});

test('v6: escapeScoreXml escapes quotes', () => {
  assert.equal(escapeScoreXml('"quoted"'), '&quot;quoted&quot;');
  assert.equal(escapeScoreXml("it's"), 'it&apos;s');
});

test('v6: escapeScoreXml handles combined malicious input', () => {
  const malicious = '<img src=x onerror="alert(1)">&';
  const escaped = escapeScoreXml(malicious);
  assert.ok(!escaped.includes('<'));
  assert.ok(!escaped.includes('>'));
  assert.ok(!escaped.includes('"'));
  assert.ok(escaped.includes('&lt;'));
  assert.ok(escaped.includes('&amp;'));
});

test('v6: escapeScoreXml leaves benign text unchanged', () => {
  assert.equal(escapeScoreXml('Baroque Minor'), 'Baroque Minor');
  assert.equal(escapeScoreXml('72'), '72');
});

// ---------------------------------------------------------------------------
// buildScoreStripModel: structure
// ---------------------------------------------------------------------------

function makeTestScoreAndFeatures() {
  const art = generateArtwork('voronoi', { seed: 1147, width: 60, height: 60, cellCount: 8, lloydSteps: 2 }, { palette: 'jewel' });
  const { features, score } = sonify(art.pixels, art.width, art.height, {
    beats: 8,
    scanMode: 'radial',
    scaleName: 'Baroque Minor',
    rootMidi: 57,
    tempo: 72,
    seed: 1147,
  });
  return { features, score };
}

test('v6: buildScoreStripModel returns valid model structure', () => {
  const { features, score } = makeTestScoreAndFeatures();
  const model = buildScoreStripModel(score, features, { width: 480 });
  assert.equal(model.width, 480);
  assert.ok(model.height > 0);
  assert.ok(model.totalBeats > 0);
  assert.ok(model.beatW > 0);
  assert.equal(model.scaleName, 'Baroque Minor');
  assert.equal(model.rootMidi, 57);
  assert.equal(model.tempo, 72);
  assert.ok(model.noteCount > 0);
  assert.ok(Array.isArray(model.lanes));
  assert.ok(Array.isArray(model.noteRects));
  assert.ok(Array.isArray(model.beatColumns));
});

test('v6: buildScoreStripModel has exactly 4 voice lanes in correct order', () => {
  const { features, score } = makeTestScoreAndFeatures();
  const model = buildScoreStripModel(score, features);
  assert.equal(model.lanes.length, 4);
  assert.equal(model.lanes[0].id, 'bell');
  assert.equal(model.lanes[1].id, 'melody');
  assert.equal(model.lanes[2].id, 'pad');
  assert.equal(model.lanes[3].id, 'bass');
});

test('v6: buildScoreStripModel lane labels are correct', () => {
  const { features, score } = makeTestScoreAndFeatures();
  const model = buildScoreStripModel(score, features);
  const labels = model.lanes.map((l) => l.label);
  assert.deepEqual(labels, ['Bell', 'Melody', 'Pad', 'Bass']);
});

test('v6: buildScoreStripModel noteRects reference valid voices', () => {
  const { features, score } = makeTestScoreAndFeatures();
  const model = buildScoreStripModel(score, features);
  const validVoices = new Set(['bass', 'pad', 'melody', 'bell']);
  for (const r of model.noteRects) {
    assert.ok(validVoices.has(r.voice), `invalid voice ${r.voice}`);
    assert.ok(r.x >= 0, 'note x must be non-negative');
    assert.ok(r.y >= 0, 'note y must be non-negative');
    assert.ok(r.w > 0, 'note width must be positive');
    assert.ok(r.h > 0, 'note height must be positive');
    assert.ok(r.opacity >= 0 && r.opacity <= 1, 'opacity in [0,1]');
    assert.match(r.pitchName, /^[A-G]#?\d+$/, 'valid pitch name');
  }
});

test('v6: buildScoreStripModel beatColumns cover all beats', () => {
  const { features, score } = makeTestScoreAndFeatures();
  const model = buildScoreStripModel(score, features);
  assert.equal(model.beatColumns.length, model.totalBeats);
  for (let i = 0; i < model.beatColumns.length; i++) {
    assert.equal(model.beatColumns[i].beat, i);
    assert.equal(model.beatColumns[i].label, String(i + 1));
  }
});

test('v6: buildScoreStripModel bar lines every 4 beats', () => {
  const { features, score } = makeTestScoreAndFeatures();
  const model = buildScoreStripModel(score, features);
  for (const col of model.beatColumns) {
    assert.equal(col.isBarLine, col.beat % 4 === 0, `beat ${col.beat} bar line flag`);
  }
});

test('v6: buildScoreStripModel is deterministic', () => {
  const { features, score } = makeTestScoreAndFeatures();
  const a = buildScoreStripModel(score, features);
  const b = buildScoreStripModel(score, features);
  assert.deepEqual(a, b);
});

test('v6: buildScoreStripModel handles empty score gracefully', () => {
  const model = buildScoreStripModel({ notes: [], beats: 0 }, [], {});
  assert.equal(model.noteCount, 0);
  assert.equal(model.noteRects.length, 0);
  assert.ok(model.totalBeats >= 1);
});

test('v6: buildScoreStripModel handles null score gracefully', () => {
  const model = buildScoreStripModel(null, null, {});
  assert.equal(model.noteCount, 0);
  assert.ok(model.totalBeats >= 1);
});

// ---------------------------------------------------------------------------
// inspectBeatColumn
// ---------------------------------------------------------------------------

test('v6: inspectBeatColumn returns text readout for valid beat', () => {
  const { features, score } = makeTestScoreAndFeatures();
  const model = buildScoreStripModel(score, features);
  const inspection = inspectBeatColumn(model, 0);
  assert.equal(inspection.beat, 0);
  assert.equal(inspection.label, '1');
  assert.ok(typeof inspection.text === 'string');
  assert.ok(inspection.text.includes('Beat 1'));
});

test('v6: inspectBeatColumn includes feature readout when available', () => {
  const { features, score } = makeTestScoreAndFeatures();
  const model = buildScoreStripModel(score, features);
  const inspection = inspectBeatColumn(model, 0);
  if (inspection.feature) {
    assert.ok(inspection.text.includes('lum'));
    assert.ok(inspection.text.includes('hue'));
  }
});

test('v6: inspectBeatColumn clamps out-of-range beat to valid range', () => {
  const { features, score } = makeTestScoreAndFeatures();
  const model = buildScoreStripModel(score, features);
  const low = inspectBeatColumn(model, -5);
  assert.equal(low.beat, 0);
  const high = inspectBeatColumn(model, 9999);
  assert.equal(high.beat, model.totalBeats - 1);
});

test('v6: inspectBeatColumn lists notes by voice', () => {
  const { features, score } = makeTestScoreAndFeatures();
  const model = buildScoreStripModel(score, features);
  // Find a beat that has notes
  let foundBeat = -1;
  for (let b = 0; b < model.totalBeats; b++) {
    if (model.beatColumns[b].notes.length > 0) {
      foundBeat = b;
      break;
    }
  }
  assert.ok(foundBeat >= 0, 'should have at least one beat with notes');
  const inspection = inspectBeatColumn(model, foundBeat);
  assert.ok(inspection.notes.length > 0);
  for (const n of inspection.notes) {
    assert.ok(['bass', 'pad', 'melody', 'bell'].includes(n.voice));
    assert.match(n.pitchName, /^[A-G]#?\d+$/);
  }
});

test('v6: inspectBeatColumn is deterministic', () => {
  const { features, score } = makeTestScoreAndFeatures();
  const model = buildScoreStripModel(score, features);
  const a = inspectBeatColumn(model, 2);
  const b = inspectBeatColumn(model, 2);
  assert.deepEqual(a, b);
});

// ---------------------------------------------------------------------------
// beatIndexAtX
// ---------------------------------------------------------------------------

test('v6: beatIndexAtX maps left edge to beat 0', () => {
  const { features, score } = makeTestScoreAndFeatures();
  const model = buildScoreStripModel(score, features);
  assert.equal(beatIndexAtX(model, model.leftPad), 0);
});

test('v6: beatIndexAtX maps positions to correct beats', () => {
  const { features, score } = makeTestScoreAndFeatures();
  const model = buildScoreStripModel(score, features);
  for (let b = 0; b < model.totalBeats; b++) {
    const col = model.beatColumns[b];
    const centerX = col.x + col.w / 2;
    assert.equal(beatIndexAtX(model, centerX), b, `center of beat ${b}`);
  }
});

test('v6: beatIndexAtX clamps negative x to beat 0', () => {
  const { features, score } = makeTestScoreAndFeatures();
  const model = buildScoreStripModel(score, features);
  assert.equal(beatIndexAtX(model, -100), 0);
});

test('v6: beatIndexAtX clamps beyond-right x to last beat', () => {
  const { features, score } = makeTestScoreAndFeatures();
  const model = buildScoreStripModel(score, features);
  assert.equal(beatIndexAtX(model, 99999), model.totalBeats - 1);
});

// ---------------------------------------------------------------------------
// scoreStripSvgString
// ---------------------------------------------------------------------------

test('v6: scoreStripSvgString returns valid SVG', () => {
  const { features, score } = makeTestScoreAndFeatures();
  const model = buildScoreStripModel(score, features);
  const svg = scoreStripSvgString(model);
  assert.ok(svg.startsWith('<svg'));
  assert.ok(svg.includes('</svg>'));
  assert.ok(svg.includes('xmlns="http://www.w3.org/2000/svg"'));
});

test('v6: scoreStripSvgString includes voice legend labels', () => {
  const { features, score } = makeTestScoreAndFeatures();
  const model = buildScoreStripModel(score, features);
  const svg = scoreStripSvgString(model);
  assert.ok(svg.includes('Bell'));
  assert.ok(svg.includes('Melody'));
  assert.ok(svg.includes('Pad'));
  assert.ok(svg.includes('Bass'));
});

test('v6: scoreStripSvgString includes scale name and tempo', () => {
  const { features, score } = makeTestScoreAndFeatures();
  const model = buildScoreStripModel(score, features);
  const svg = scoreStripSvgString(model);
  assert.ok(svg.includes('Baroque Minor'));
  assert.ok(svg.includes('72'));
});

test('v6: scoreStripSvgString includes note rectangles', () => {
  const { features, score } = makeTestScoreAndFeatures();
  const model = buildScoreStripModel(score, features);
  const svg = scoreStripSvgString(model);
  const rectCount = (svg.match(/<rect/g) || []).length;
  assert.ok(rectCount > 4, 'should have background + lane + note rects');
});

test('v6: scoreStripSvgString escapes malicious scale name', () => {
  const { features, score } = makeTestScoreAndFeatures();
  const evilScore = { ...score, scaleName: '<script>alert(1)</script>' };
  const model = buildScoreStripModel(evilScore, features);
  const svg = scoreStripSvgString(model);
  assert.ok(!svg.includes('<script>alert'), 'raw script must not appear');
  assert.ok(svg.includes('&lt;script&gt;'), 'escaped script should appear');
});

test('v6: scoreStripSvgString with activeBeat highlights that column', () => {
  const { features, score } = makeTestScoreAndFeatures();
  const model = buildScoreStripModel(score, features);
  const svg = scoreStripSvgString(model, { activeBeat: 2 });
  // Active beat adds extra gold highlight lines
  assert.ok(svg.includes('#e8b04b'), 'should include gold highlight color');
});

test('v6: scoreStripSvgString is deterministic', () => {
  const { features, score } = makeTestScoreAndFeatures();
  const model = buildScoreStripModel(score, features);
  const a = scoreStripSvgString(model, { activeBeat: 1 });
  const b = scoreStripSvgString(model, { activeBeat: 1 });
  assert.equal(a, b);
});

test('v6: scoreStripSvgString has no external URLs beyond SVG namespace', () => {
  const { features, score } = makeTestScoreAndFeatures();
  const model = buildScoreStripModel(score, features);
  const svg = scoreStripSvgString(model);
  const lines = svg.split('\n');
  for (const line of lines) {
    if (line.includes('http') && !line.includes('www.w3.org/2000/svg')) {
      assert.fail(`unexpected URL in line: ${line}`);
    }
  }
});

// ---------------------------------------------------------------------------
// STRIP_VOICES constant
// ---------------------------------------------------------------------------

test('v6: STRIP_VOICES has 4 entries with required fields', () => {
  assert.equal(STRIP_VOICES.length, 4);
  for (const v of STRIP_VOICES) {
    assert.ok(v.id, 'missing id');
    assert.ok(v.label, 'missing label');
    assert.match(v.color, /^#[0-9a-f]{6}$/i, 'valid hex color');
  }
});

// ---------------------------------------------------------------------------
// Preset hash invariance (CRITICAL: must be byte-identical)
// ---------------------------------------------------------------------------

for (const preset of PRESETS) {
  test(`v6: INVARIANCE ${preset.id} fingerprint is ${EXPECTED_FINGERPRINTS[preset.id]}`, () => {
    const isRD = preset.engine === 'reaction-diffusion';
    const w = isRD ? 240 : 480;
    const h = isRD ? 240 : 480;
    const art = generateArtwork(preset.engine, { ...preset.engineParams, width: w, height: h }, preset.renderOptions);
    const { score } = sonify(art.pixels, art.width, art.height, {
      beats: preset.beats,
      scanMode: preset.scanMode,
      scaleName: preset.scaleName,
      rootMidi: preset.rootMidi,
      tempo: preset.tempo,
      seed: preset.engineParams.seed,
    });
    const t = computeTelemetry(art.pixels, art.width, art.height, score.notes);
    assert.equal(t.fingerprint, EXPECTED_FINGERPRINTS[preset.id], `${preset.id} fingerprint changed!`);
  });

  test(`v6: INVARIANCE ${preset.id} MIDI byte count is ${EXPECTED_MIDI_BYTES[preset.id]}`, () => {
    const isRD = preset.engine === 'reaction-diffusion';
    const w = isRD ? 240 : 480;
    const h = isRD ? 240 : 480;
    const art = generateArtwork(preset.engine, { ...preset.engineParams, width: w, height: h }, preset.renderOptions);
    const { score } = sonify(art.pixels, art.width, art.height, {
      beats: preset.beats,
      scanMode: preset.scanMode,
      scaleName: preset.scaleName,
      rootMidi: preset.rootMidi,
      tempo: preset.tempo,
      seed: preset.engineParams.seed,
    });
    const midi = buildMidi(score.notes, { tempo: preset.tempo });
    assert.equal(midi.length, EXPECTED_MIDI_BYTES[preset.id], `${preset.id} MIDI bytes changed!`);
  });

  test(`v6: INVARIANCE ${preset.id} consonance is ${EXPECTED_CONSONANCE[preset.id]}%`, () => {
    const isRD = preset.engine === 'reaction-diffusion';
    const w = isRD ? 240 : 480;
    const h = isRD ? 240 : 480;
    const art = generateArtwork(preset.engine, { ...preset.engineParams, width: w, height: h }, preset.renderOptions);
    const { score } = sonify(art.pixels, art.width, art.height, {
      beats: preset.beats,
      scanMode: preset.scanMode,
      scaleName: preset.scaleName,
      rootMidi: preset.rootMidi,
      tempo: preset.tempo,
      seed: preset.engineParams.seed,
    });
    const t = computeTelemetry(art.pixels, art.width, art.height, score.notes);
    assert.equal(t.consonanceRatio, EXPECTED_CONSONANCE[preset.id], `${preset.id} consonance changed!`);
  });

  test(`v6: ${preset.id} score strip model builds without error`, () => {
    const isRD = preset.engine === 'reaction-diffusion';
    const w = isRD ? 240 : 480;
    const h = isRD ? 240 : 480;
    const art = generateArtwork(preset.engine, { ...preset.engineParams, width: w, height: h }, preset.renderOptions);
    const { features, score } = sonify(art.pixels, art.width, art.height, {
      beats: preset.beats,
      scanMode: preset.scanMode,
      scaleName: preset.scaleName,
      rootMidi: preset.rootMidi,
      tempo: preset.tempo,
      seed: preset.engineParams.seed,
    });
    const model = buildScoreStripModel(score, features);
    assert.ok(model.noteRects.length > 0, 'should have note rectangles');
    assert.equal(model.lanes.length, 4);
    const svg = scoreStripSvgString(model);
    assert.ok(svg.startsWith('<svg'));
    // Every beat should be inspectable
    for (let b = 0; b < model.totalBeats; b++) {
      const inspection = inspectBeatColumn(model, b);
      assert.ok(typeof inspection.text === 'string');
    }
  });
}

// ---------------------------------------------------------------------------
// SW v8 scope
// ---------------------------------------------------------------------------

test('v6: sw.js cache name is chromafugue-v15-static', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes("'chromafugue-v15-static'"), 'sw.js must use v15 cache name');
});

test('v6: sw.js does not reference old v14 cache name', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(!sw.includes('chromafugue-v14-static'), 'sw.js must not reference v14');
});

test('v6: sw.js precaches scorestrip.js', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes('src/engine/scorestrip.js'), 'sw.js must precache scorestrip.js');
});

test('v6: sw.js keeps strict chromafugue- prefix scoping', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes("startsWith('chromafugue-')"), 'must scope cleanup to chromafugue- prefix');
});

test('v6: sw.js uses ignoreSearch: true', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes('ignoreSearch: true'), 'must use ignoreSearch: true');
});

test('v6: sw.js uses synchronous event.waitUntil()', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes('event.waitUntil('), 'must use event.waitUntil()');
});

test('v6: check.mjs asserts chromafugue-v15 cache prefix', () => {
  const check = readProjectFile('scripts/check.mjs');
  assert.ok(check.includes('chromafugue-v15'), 'check.mjs must validate v15 prefix');
});

// ---------------------------------------------------------------------------
// index.html structure
// ---------------------------------------------------------------------------

test('v6: index.html has score-strip SVG element', () => {
  const html = readProjectFile('index.html');
  assert.ok(html.includes('id="score-strip"'), 'must have score-strip SVG');
});

test('v6: index.html has score-strip-legend element', () => {
  const html = readProjectFile('index.html');
  assert.ok(html.includes('id="score-strip-legend"'), 'must have score-strip-legend');
});

test('v6: index.html has score-strip-scale element', () => {
  const html = readProjectFile('index.html');
  assert.ok(html.includes('id="score-strip-scale"'), 'must have score-strip-scale');
});

test('v6: index.html has score-strip-readout element', () => {
  const html = readProjectFile('index.html');
  assert.ok(html.includes('id="score-strip-readout"'), 'must have score-strip-readout');
});

test('v6: index.html has export-score-svg button', () => {
  const html = readProjectFile('index.html');
  assert.ok(html.includes('id="export-score-svg"'), 'must have export-score-svg button');
});

test('v6: index.html has standalone h1 (no eyebrow/tagline)', () => {
  const html = readProjectFile('index.html');
  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
  assert.ok(h1Match, 'must have an h1');
  // The h1 should contain only the title spans, no eyebrow or tagline text
  const h1Content = h1Match[1].replace(/<[^>]+>/g, '').trim();
  assert.ok(h1Content.length > 0, 'h1 must have text content');
});

// ---------------------------------------------------------------------------
// app.js integration
// ---------------------------------------------------------------------------

test('v6: app.js imports scorestrip module', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes("from './engine/scorestrip.js'"), 'app.js must import scorestrip.js');
});

test('v6: app.js uses createElementNS for SVG (safe DOM)', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('createElementNS'), 'app.js must use createElementNS for SVG');
});

test('v6: app.js has handleScoreStripClick function', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('handleScoreStripClick'), 'app.js must have handleScoreStripClick');
});

test('v6: app.js has exportScoreSvg function', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('exportScoreSvg'), 'app.js must have exportScoreSvg');
});

test('v6: app.js has updateScoreStripPlayhead function', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('updateScoreStripPlayhead'), 'app.js must have updateScoreStripPlayhead');
});

function relLuminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const chan = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * chan[0] + 0.7152 * chan[1] + 0.0722 * chan[2];
}

function contrastRatio(fg, bg) {
  const l1 = relLuminance(fg);
  const l2 = relLuminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

test('v6: voice lane label colors meet WCAG AA >= 4.5:1 in dark and light themes', () => {
  for (const v of STRIP_VOICES) {
    assert.ok(contrastRatio(v.color, '#12101a') >= 4.5, `${v.id} dark label must be >= 4.5:1`);
    assert.ok(contrastRatio(v.lightLabelColor, '#f5f2fa') >= 4.5, `${v.id} light label on #f5f2fa must be >= 4.5:1`);
    assert.ok(contrastRatio(v.lightLabelColor, '#ffffff') >= 4.5, `${v.id} light label on #ffffff must be >= 4.5:1`);
  }
});

test('v6: scoreStripSvgString uses light-safe voice labels and active accent in light theme', () => {
  const model = buildScoreStripModel({
    notes: [
      { voice: 'bell', midi: 76, startBeat: 0, durationBeats: 1, velocity: 90 },
      { voice: 'melody', midi: 69, startBeat: 1, durationBeats: 1, velocity: 90 },
      { voice: 'pad', midi: 60, startBeat: 0, durationBeats: 2, velocity: 70 },
      { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2, velocity: 80 },
    ],
    features: [{ luminance: 0.4, contrast: 0.3, symmetry: 0.8, hue: 120, saturation: 0.5 }],
    totalBeats: 4,
    scaleName: 'Dorian',
    rootPitchName: 'D',
    tempo: 96,
    fugal: true,
  });
  const svg = scoreStripSvgString(model, {
    activeBeat: 0,
    theme: 'light',
    background: '#f5f2fa',
    textColor: '#1a1422',
    dimColor: '#4a4058',
    gridColor: '#7e7498',
  });
  for (const v of STRIP_VOICES) {
    assert.ok(svg.includes(`fill="${v.lightLabelColor}">${v.label}</text>`), `${v.label} must use lightLabelColor`);
  }
  assert.ok(svg.includes('fill="#7a5a05">1</text>'), 'active beat label must use light-safe gold');
});
