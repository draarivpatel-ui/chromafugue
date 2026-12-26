/**
 * Presets and export tests: 6 curated presets, MIDI binary format,
 * SVG export, composition JSON, FNV-1a determinism.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, getPreset, presetIds } from '../src/engine/presets.js';
import {
  encodeVLQ,
  buildMidi,
  parseMidiHeader,
  voronoiToSvg,
  lsystemToSvg,
  epicyclesToSvg,
  buildCompositionJson,
  stringifyCompositionJson,
  upscalePixels,
} from '../src/engine/export.js';
import { generateArtwork } from '../src/engine/generators.js';
import { sonify, isNoteInScale, SCALES } from '../src/engine/sonifier.js';
import { computeTelemetry } from '../src/engine/harmony.js';
import { fnv1a } from '../src/engine/prng.js';

// ---------------------------------------------------------------------------
// Presets
// ---------------------------------------------------------------------------

test('PRESETS has exactly 6 presets', () => {
  assert.equal(PRESETS.length, 6);
});

test('preset IDs are unique', () => {
  const ids = PRESETS.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('preset names are unique', () => {
  const names = PRESETS.map((p) => p.name);
  assert.equal(new Set(names).size, names.length);
});

test('each preset has required fields', () => {
  for (const p of PRESETS) {
    assert.ok(p.id, 'missing id');
    assert.ok(p.name, 'missing name');
    assert.ok(p.description, 'missing description');
    assert.ok(p.engine, 'missing engine');
    assert.ok(p.engineParams, 'missing engineParams');
    assert.ok(p.renderOptions, 'missing renderOptions');
    assert.ok(p.scaleName, 'missing scaleName');
    assert.ok(typeof p.rootMidi === 'number', 'missing rootMidi');
    assert.ok(typeof p.tempo === 'number', 'missing tempo');
    assert.ok(p.scanMode, 'missing scanMode');
    assert.ok(typeof p.beats === 'number', 'missing beats');
    assert.ok(p.palette, 'missing palette');
  }
});

test('each preset uses a valid engine', () => {
  const validEngines = ['reaction-diffusion', 'voronoi', 'lsystem', 'epicycles'];
  for (const p of PRESETS) {
    assert.ok(validEngines.includes(p.engine), `invalid engine ${p.engine}`);
  }
});

test('each preset uses a valid scale', () => {
  for (const p of PRESETS) {
    assert.ok(SCALES[p.scaleName], `invalid scale ${p.scaleName}`);
  }
});

test('each preset has a seed', () => {
  for (const p of PRESETS) {
    assert.ok(typeof p.engineParams.seed === 'number', `${p.id} missing seed`);
  }
});

test('preset tempo in reasonable range', () => {
  for (const p of PRESETS) {
    assert.ok(p.tempo >= 40 && p.tempo <= 200, `${p.id} tempo ${p.tempo}`);
  }
});

test('preset rootMidi in valid range', () => {
  for (const p of PRESETS) {
    assert.ok(p.rootMidi >= 0 && p.rootMidi <= 127, `${p.id} rootMidi ${p.rootMidi}`);
  }
});

test('preset beats positive', () => {
  for (const p of PRESETS) {
    assert.ok(p.beats > 0, `${p.id} beats ${p.beats}`);
  }
});

test('preset scanMode is radial or scanline', () => {
  for (const p of PRESETS) {
    assert.ok(['radial', 'scanline'].includes(p.scanMode), `${p.id} scanMode ${p.scanMode}`);
  }
});

test('getPreset returns correct preset', () => {
  const p = getPreset('cathedral-fugue');
  assert.ok(p);
  assert.equal(p.name, 'Cathedral Stained Glass Fugue');
});

test('getPreset returns undefined for unknown id', () => {
  assert.equal(getPreset('nonexistent'), undefined);
});

test('presetIds returns all 6 ids', () => {
  const ids = presetIds();
  assert.equal(ids.length, 6);
});

test('expected preset ids exist', () => {
  const expected = ['cathedral-fugue', 'coral-reef-pulse', 'kyoto-ink-etude', 'celestial-waltz', 'aurora-nocturne', 'bauhaus-canon'];
  const ids = presetIds();
  for (const id of expected) {
    assert.ok(ids.includes(id), `missing preset ${id}`);
  }
});

test('all 4 engines are represented in presets', () => {
  const engines = new Set(PRESETS.map((p) => p.engine));
  assert.ok(engines.has('reaction-diffusion'));
  assert.ok(engines.has('voronoi'));
  assert.ok(engines.has('lsystem'));
  assert.ok(engines.has('epicycles'));
});

test('all 5 scales are represented in presets', () => {
  const scales = new Set(PRESETS.map((p) => p.scaleName));
  assert.ok(scales.has('Pentatonic Major'));
  assert.ok(scales.has('Dorian'));
  assert.ok(scales.has('Lydian'));
  assert.ok(scales.has('Hirajoshi'));
  assert.ok(scales.has('Baroque Minor'));
});

// ---------------------------------------------------------------------------
// Preset end-to-end generation
// ---------------------------------------------------------------------------

for (const preset of PRESETS) {
  test(`preset ${preset.id} generates artwork`, () => {
    const params = { ...preset.engineParams, width: 60, height: 60 };
    // RD uses smaller grid
    if (preset.engine === 'reaction-diffusion') {
      params.width = 40;
      params.height = 40;
      params.iterations = Math.min(params.iterations || 1000, 500);
    }
    if (preset.engine === 'lsystem') {
      params.iterations = Math.min(params.iterations || 5, 4);
    }
    if (preset.engine === 'epicycles') {
      params.points = Math.min(params.points || 512, 128);
    }
    const art = generateArtwork(preset.engine, params, preset.renderOptions);
    assert.ok(art.pixels.length > 0);
    assert.equal(art.meta.engine, preset.engine);
  });

  test(`preset ${preset.id} sonifies with valid scale notes`, () => {
    const params = { ...preset.engineParams, width: 60, height: 60 };
    if (preset.engine === 'reaction-diffusion') {
      params.width = 40;
      params.height = 40;
      params.iterations = Math.min(params.iterations || 1000, 500);
    }
    if (preset.engine === 'lsystem') {
      params.iterations = Math.min(params.iterations || 5, 4);
    }
    if (preset.engine === 'epicycles') {
      params.points = Math.min(params.points || 512, 128);
    }
    const art = generateArtwork(preset.engine, params, preset.renderOptions);
    const { score } = sonify(art.pixels, art.width, art.height, {
      beats: Math.min(preset.beats, 8),
      scanMode: preset.scanMode,
      scaleName: preset.scaleName,
      rootMidi: preset.rootMidi,
      tempo: preset.tempo,
      seed: preset.engineParams.seed,
    });
    assert.ok(score.notes.length > 0, 'should produce notes');
    const scale = SCALES[preset.scaleName];
    for (const note of score.notes) {
      assert.ok(
        isNoteInScale(note.midi, scale, preset.rootMidi),
        `${preset.id}: note ${note.midi} not in ${preset.scaleName}`
      );
    }
  });

  test(`preset ${preset.id} telemetry is valid`, () => {
    const params = { ...preset.engineParams, width: 60, height: 60 };
    if (preset.engine === 'reaction-diffusion') {
      params.width = 40;
      params.height = 40;
      params.iterations = Math.min(params.iterations || 1000, 500);
    }
    if (preset.engine === 'lsystem') {
      params.iterations = Math.min(params.iterations || 5, 4);
    }
    if (preset.engine === 'epicycles') {
      params.points = Math.min(params.points || 512, 128);
    }
    const art = generateArtwork(preset.engine, params, preset.renderOptions);
    const { score } = sonify(art.pixels, art.width, art.height, {
      beats: Math.min(preset.beats, 8),
      scanMode: preset.scanMode,
      scaleName: preset.scaleName,
      rootMidi: preset.rootMidi,
      seed: preset.engineParams.seed,
    });
    const t = computeTelemetry(art.pixels, art.width, art.height, score.notes);
    assert.ok(t.entropy >= 0 && t.entropy <= 12);
    assert.ok(t.harmonyScore >= 0 && t.harmonyScore <= 100);
    assert.ok(t.symmetryIndex >= 0 && t.symmetryIndex <= 100);
    assert.ok(t.ruleOfThirds >= 0 && t.ruleOfThirds <= 100);
    assert.ok(t.consonanceRatio >= 0 && t.consonanceRatio <= 100);
    assert.match(t.fingerprint, /^[0-9a-f]{8}$/);
  });

  test(`preset ${preset.id} is deterministic (same fingerprint on regenerate)`, () => {
    const params = { ...preset.engineParams, width: 60, height: 60 };
    if (preset.engine === 'reaction-diffusion') {
      params.width = 40;
      params.height = 40;
      params.iterations = Math.min(params.iterations || 1000, 500);
    }
    if (preset.engine === 'lsystem') {
      params.iterations = Math.min(params.iterations || 5, 4);
    }
    if (preset.engine === 'epicycles') {
      params.points = Math.min(params.points || 512, 128);
    }
    const art1 = generateArtwork(preset.engine, params, preset.renderOptions);
    const art2 = generateArtwork(preset.engine, params, preset.renderOptions);
    assert.equal(fnv1a(art1.pixels), fnv1a(art2.pixels));
  });
}

// ---------------------------------------------------------------------------
// MIDI encoding
// ---------------------------------------------------------------------------

test('encodeVLQ zero', () => {
  assert.deepEqual(encodeVLQ(0), [0]);
});

test('encodeVLQ small value', () => {
  assert.deepEqual(encodeVLQ(127), [0x7f]);
});

test('encodeVLQ value 128', () => {
  assert.deepEqual(encodeVLQ(128), [0x81, 0x00]);
});

test('encodeVLQ value 255', () => {
  assert.deepEqual(encodeVLQ(255), [0x81, 0x7f]);
});

test('encodeVLQ value 8192', () => {
  assert.deepEqual(encodeVLQ(8192), [0xc0, 0x00]);
});

test('encodeVLQ roundtrip via decode', () => {
  const decode = (bytes) => {
    let value = 0;
    for (const b of bytes) {
      value = (value << 7) | (b & 0x7f);
    }
    return value;
  };
  for (const v of [0, 1, 127, 128, 255, 8191, 8192, 16383, 16384, 0x0fffffff]) {
    assert.equal(decode(encodeVLQ(v)), v, `VLQ roundtrip failed for ${v}`);
  }
});

test('buildMidi returns Uint8Array', () => {
  const midi = buildMidi([{ midi: 60, velocity: 100, startBeat: 0, durationBeats: 1, channel: 0 }]);
  assert.ok(midi instanceof Uint8Array);
});

test('buildMidi starts with MThd header', () => {
  const midi = buildMidi([{ midi: 60, velocity: 100, startBeat: 0, durationBeats: 1, channel: 0 }]);
  assert.equal(midi[0], 0x4d); // M
  assert.equal(midi[1], 0x54); // T
  assert.equal(midi[2], 0x68); // h
  assert.equal(midi[3], 0x64); // d
});

test('buildMidi header length is 6', () => {
  const midi = buildMidi([{ midi: 60, velocity: 100, startBeat: 0, durationBeats: 1, channel: 0 }]);
  assert.equal(midi[4], 0);
  assert.equal(midi[5], 0);
  assert.equal(midi[6], 0);
  assert.equal(midi[7], 6);
});

test('buildMidi format is 0 (type-0)', () => {
  const midi = buildMidi([{ midi: 60, velocity: 100, startBeat: 0, durationBeats: 1, channel: 0 }]);
  assert.equal(midi[8], 0);
  assert.equal(midi[9], 0);
});

test('buildMidi has 1 track', () => {
  const midi = buildMidi([{ midi: 60, velocity: 100, startBeat: 0, durationBeats: 1, channel: 0 }]);
  assert.equal(midi[10], 0);
  assert.equal(midi[11], 1);
});

test('buildMidi contains MTrk chunk', () => {
  const midi = buildMidi([{ midi: 60, velocity: 100, startBeat: 0, durationBeats: 1, channel: 0 }]);
  // MTrk starts at offset 14 (8 + 6 header length)
  assert.equal(midi[14], 0x4d); // M
  assert.equal(midi[15], 0x54); // T
  assert.equal(midi[16], 0x72); // r
  assert.equal(midi[17], 0x6b); // k
});

test('buildMidi track length field matches actual track data', () => {
  const notes = [
    { midi: 60, velocity: 100, startBeat: 0, durationBeats: 1, channel: 0 },
    { midi: 64, velocity: 90, startBeat: 1, durationBeats: 1, channel: 0 },
  ];
  const midi = buildMidi(notes);
  const header = parseMidiHeader(midi);
  assert.ok(header.valid);
  // Total file length = 14 (MThd) + 8 (MTrk header) + trackLength
  assert.equal(midi.length, 14 + 8 + header.trackLength);
});

test('buildMidi ends with end-of-track meta event', () => {
  const midi = buildMidi([{ midi: 60, velocity: 100, startBeat: 0, durationBeats: 1, channel: 0 }]);
  // Last 3 bytes should be FF 2F 00
  assert.equal(midi[midi.length - 3], 0xff);
  assert.equal(midi[midi.length - 2], 0x2f);
  assert.equal(midi[midi.length - 1], 0x00);
});

test('buildMidi empty notes still valid', () => {
  const midi = buildMidi([]);
  const header = parseMidiHeader(midi);
  assert.ok(header.valid);
});

test('buildMidi multiple notes', () => {
  const notes = [];
  for (let i = 0; i < 20; i++) {
    notes.push({ midi: 60 + i, velocity: 80 + i, startBeat: i * 0.5, durationBeats: 0.5, channel: i % 4 });
  }
  const midi = buildMidi(notes);
  const header = parseMidiHeader(midi);
  assert.ok(header.valid);
  assert.equal(header.format, 0);
  assert.equal(header.tracks, 1);
});

test('buildMidi division (ticks per beat) is correct', () => {
  const midi = buildMidi([], { ticksPerBeat: 480 });
  const header = parseMidiHeader(midi);
  assert.equal(header.division, 480);
});

test('buildMidi custom ticksPerBeat', () => {
  const midi = buildMidi([], { ticksPerBeat: 960 });
  const header = parseMidiHeader(midi);
  assert.equal(header.division, 960);
});

test('buildMidi is deterministic', () => {
  const notes = [
    { midi: 60, velocity: 100, startBeat: 0, durationBeats: 1, channel: 0 },
    { midi: 67, velocity: 90, startBeat: 1, durationBeats: 2, channel: 1 },
  ];
  const a = buildMidi(notes, { tempo: 120 });
  const b = buildMidi(notes, { tempo: 120 });
  assert.deepEqual(Array.from(a), Array.from(b));
});

test('buildMidi different tempo produces different bytes', () => {
  const notes = [{ midi: 60, velocity: 100, startBeat: 0, durationBeats: 1, channel: 0 }];
  const a = buildMidi(notes, { tempo: 60 });
  const b = buildMidi(notes, { tempo: 120 });
  assert.notDeepEqual(Array.from(a), Array.from(b));
});

test('parseMidiHeader rejects non-MIDI data', () => {
  const fake = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
  const header = parseMidiHeader(fake);
  assert.equal(header.valid, false);
});

test('parseMidiHeader rejects short data', () => {
  const header = parseMidiHeader(new Uint8Array([0x4d, 0x54]));
  assert.equal(header.valid, false);
});

test('parseMidiHeader valid file', () => {
  const midi = buildMidi([{ midi: 60, velocity: 100, startBeat: 0, durationBeats: 1, channel: 0 }], { tempo: 120, ticksPerBeat: 480 });
  const header = parseMidiHeader(midi);
  assert.equal(header.valid, true);
  assert.equal(header.format, 0);
  assert.equal(header.tracks, 1);
  assert.equal(header.division, 480);
  assert.ok(header.trackLength > 0);
});

// ---------------------------------------------------------------------------
// SVG Export
// ---------------------------------------------------------------------------

test('voronoiToSvg returns valid SVG string', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 6, lloydSteps: 1 });
  const cellColors = art.meta.voronoi.seeds.map(() => [100, 150, 200]);
  const svg = voronoiToSvg(art.meta.voronoi, cellColors);
  assert.ok(svg.startsWith('<svg'));
  assert.ok(svg.includes('</svg>'));
  assert.ok(svg.includes('xmlns="http://www.w3.org/2000/svg"'));
});

test('voronoiToSvg contains polygon elements (exact Voronoi cells)', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 6, lloydSteps: 1 });
  const cellColors = art.meta.voronoi.seeds.map(() => [100, 150, 200]);
  const svg = voronoiToSvg(art.meta.voronoi, cellColors);
  assert.ok(svg.includes('<polygon'), 'should contain polygon elements');
  assert.ok(!svg.includes('<circle'), 'should NOT contain placeholder circle elements');
});

test('voronoiToSvg polygon count matches seed count', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 8, lloydSteps: 2 });
  const cellColors = art.meta.voronoi.seeds.map(() => [100, 150, 200]);
  const svg = voronoiToSvg(art.meta.voronoi, cellColors);
  const polygonMatches = svg.match(/<polygon/g);
  assert.equal(polygonMatches.length, 8, 'should have one polygon per seed');
});

test('voronoiToSvg polygons have valid points with fill and stroke', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 4, lloydSteps: 1 });
  const cellColors = art.meta.voronoi.seeds.map(() => [100, 150, 200]);
  const svg = voronoiToSvg(art.meta.voronoi, cellColors);
  assert.ok(svg.includes('points="'), 'polygons should have points attribute');
  assert.ok(svg.includes('fill="#6496c8"'), 'polygons should have fill color'); // 100,150,200 = #6496c8
  assert.ok(svg.includes('stroke='), 'polygons should have lead border stroke');
});

test('lsystemToSvg returns valid SVG string', () => {
  const art = generateArtwork('lsystem', { seed: 1, iterations: 3, width: 60, height: 60 });
  const svg = lsystemToSvg(art.meta.lsystem, 60, 60);
  assert.ok(svg.startsWith('<svg'));
  assert.ok(svg.includes('</svg>'));
  assert.ok(svg.includes('<line'));
});

test('lsystemToSvg contains stroke color', () => {
  const art = generateArtwork('lsystem', { seed: 1, iterations: 2, width: 60, height: 60 });
  const svg = lsystemToSvg(art.meta.lsystem, 60, 60, [30, 25, 40], [245, 240, 230]);
  assert.ok(svg.includes('#1e1928')); // 30,25,40 in hex
});

test('epicyclesToSvg returns valid SVG string', () => {
  const art = generateArtwork('epicycles', { seed: 1, epicycleCount: 5, points: 64, width: 60, height: 60 });
  const svg = epicyclesToSvg(art.meta.epicycles, 60, 60);
  assert.ok(svg.startsWith('<svg'));
  assert.ok(svg.includes('</svg>'));
  assert.ok(svg.includes('<path'));
});

test('epicyclesToSvg with rings contains circles', () => {
  const art = generateArtwork('epicycles', { seed: 1, epicycleCount: 5, points: 64, width: 60, height: 60 });
  const svg = epicyclesToSvg(art.meta.epicycles, 60, 60, { showRings: true });
  assert.ok(svg.includes('<circle'));
});

test('epicyclesToSvg without rings has no circles', () => {
  const art = generateArtwork('epicycles', { seed: 1, epicycleCount: 5, points: 64, width: 60, height: 60 });
  const svg = epicyclesToSvg(art.meta.epicycles, 60, 60, { showRings: false });
  assert.ok(!svg.includes('<circle'));
});

test('SVG exports are deterministic', () => {
  const art1 = generateArtwork('lsystem', { seed: 5, iterations: 3, width: 60, height: 60 });
  const art2 = generateArtwork('lsystem', { seed: 5, iterations: 3, width: 60, height: 60 });
  const svg1 = lsystemToSvg(art1.meta.lsystem, 60, 60);
  const svg2 = lsystemToSvg(art2.meta.lsystem, 60, 60);
  assert.equal(svg1, svg2);
});

// ---------------------------------------------------------------------------
// Composition JSON
// ---------------------------------------------------------------------------

test('buildCompositionJson returns object with required fields', () => {
  const json = buildCompositionJson({
    presetId: 'test-preset',
    engine: 'voronoi',
    engineParams: { seed: 1 },
    telemetry: { entropy: 5.5, fingerprint: 'abc12345' },
    notes: [{ voice: 'bass', midi: 40, velocity: 100, startBeat: 0, durationBeats: 1, channel: 0 }],
    scaleName: 'Dorian',
    tempo: 120,
    rootMidi: 60,
  });
  assert.equal(json.format, 'chromafugue-composition');
  assert.equal(json.version, 1);
  assert.equal(json.presetId, 'test-preset');
  assert.equal(json.engine, 'voronoi');
  assert.ok(json.music);
  assert.ok(json.telemetry);
  assert.ok(json.compositionHash);
});

test('buildCompositionJson music.notes matches input', () => {
  const notes = [
    { voice: 'bass', midi: 40, velocity: 100, startBeat: 0, durationBeats: 1, channel: 0 },
    { voice: 'melody', midi: 72, velocity: 80, startBeat: 1, durationBeats: 0.5, channel: 2 },
  ];
  const json = buildCompositionJson({
    presetId: 'test',
    engine: 'voronoi',
    engineParams: { seed: 1 },
    telemetry: {},
    notes,
    scaleName: 'Dorian',
    tempo: 120,
    rootMidi: 60,
  });
  assert.equal(json.music.notes.length, 2);
  assert.equal(json.music.noteCount, 2);
  assert.equal(json.music.notes[0].midi, 40);
  assert.equal(json.music.notes[1].midi, 72);
});

test('buildCompositionJson compositionHash is deterministic', () => {
  const params = {
    presetId: 'test',
    engine: 'voronoi',
    engineParams: { seed: 1, cellCount: 8 },
    telemetry: { entropy: 5.5 },
    notes: [{ voice: 'bass', midi: 40, velocity: 100, startBeat: 0, durationBeats: 1, channel: 0 }],
    scaleName: 'Dorian',
    tempo: 120,
    rootMidi: 60,
  };
  const a = buildCompositionJson(params);
  const b = buildCompositionJson(params);
  assert.equal(a.compositionHash, b.compositionHash);
});

test('buildCompositionJson hash is 8-char hex', () => {
  const json = buildCompositionJson({
    presetId: 'test',
    engine: 'voronoi',
    engineParams: { seed: 1 },
    telemetry: {},
    notes: [],
    scaleName: 'Dorian',
    tempo: 120,
    rootMidi: 60,
  });
  assert.match(json.compositionHash, /^[0-9a-f]{8}$/);
});

test('buildCompositionJson different params produce different hash', () => {
  const base = {
    presetId: 'test',
    engine: 'voronoi',
    engineParams: { seed: 1 },
    telemetry: {},
    notes: [],
    scaleName: 'Dorian',
    tempo: 120,
    rootMidi: 60,
  };
  const a = buildCompositionJson(base);
  const b = buildCompositionJson({ ...base, engineParams: { seed: 2 } });
  assert.notEqual(a.compositionHash, b.compositionHash);
});

// ---------------------------------------------------------------------------
// Composition JSON safe serialization (XSS escaping)
// ---------------------------------------------------------------------------

test('stringifyCompositionJson escapes < and > so output is script-safe', () => {
  const composition = buildCompositionJson({
    presetId: '<script>alert(1)</script>',
    engine: 'voronoi',
    engineParams: { seed: 1, note: '<img src=x onerror=alert(1)>' },
    telemetry: { fingerprint: 'abc12345' },
    notes: [],
    scaleName: 'Dorian',
    tempo: 120,
    rootMidi: 60,
  });
  const json = stringifyCompositionJson(composition);
  // No raw angle brackets may appear anywhere in the serialized output.
  assert.ok(!json.includes('<'), 'output must not contain a raw <');
  assert.ok(!json.includes('>'), 'output must not contain a raw >');
  // The escaped forms must be present.
  assert.ok(json.includes('\\u003c'), 'output must contain \\u003c escapes');
  assert.ok(json.includes('\\u003e'), 'output must contain \\u003e escapes');
  assert.ok(!json.includes('<script>'), 'raw <script> tag must not appear');
});

test('stringifyCompositionJson output is valid JSON and round-trips identically', () => {
  const composition = buildCompositionJson({
    presetId: '<script>alert(1)</script>',
    engine: 'lsystem',
    engineParams: { seed: 7, label: 'a<b>c' },
    telemetry: { entropy: 2.5 },
    notes: [{ voice: 'bass', midi: 40, velocity: 100, startBeat: 0, durationBeats: 1, channel: 0 }],
    scaleName: 'Hirajoshi',
    tempo: 96,
    rootMidi: 55,
  });
  const json = stringifyCompositionJson(composition);
  const parsed = JSON.parse(json);
  assert.deepEqual(parsed, composition);
  assert.equal(parsed.presetId, '<script>alert(1)</script>');
  assert.equal(parsed.engineParams.label, 'a<b>c');
});

test('stringifyCompositionJson matches JSON.stringify for benign input', () => {
  const composition = buildCompositionJson({
    presetId: 'plain-preset',
    engine: 'voronoi',
    engineParams: { seed: 1 },
    telemetry: {},
    notes: [],
    scaleName: 'Dorian',
    tempo: 120,
    rootMidi: 60,
  });
  assert.equal(stringifyCompositionJson(composition), JSON.stringify(composition, null, 2));
});

// ---------------------------------------------------------------------------
// upscalePixels
// ---------------------------------------------------------------------------

test('upscalePixels doubles dimensions', () => {
  const pixels = new Uint8ClampedArray(4 * 4 * 4).fill(128);
  const result = upscalePixels(pixels, 4, 4, 2);
  assert.equal(result.width, 8);
  assert.equal(result.height, 8);
  assert.equal(result.pixels.length, 8 * 8 * 4);
});

test('upscalePixels preserves pixel values', () => {
  const pixels = new Uint8ClampedArray(2 * 2 * 4);
  // Red, Green, Blue, White quadrants
  pixels.set([255, 0, 0, 255], 0);
  pixels.set([0, 255, 0, 255], 4);
  pixels.set([0, 0, 255, 255], 8);
  pixels.set([255, 255, 255, 255], 12);
  const result = upscalePixels(pixels, 2, 2, 3);
  // Top-left of upscaled should be red
  assert.equal(result.pixels[0], 255);
  assert.equal(result.pixels[1], 0);
  assert.equal(result.pixels[2], 0);
});

test('upscalePixels factor 1 is identity', () => {
  const pixels = new Uint8ClampedArray([1, 2, 3, 4, 5, 6, 7, 8]);
  const result = upscalePixels(pixels, 2, 1, 1);
  assert.deepEqual(Array.from(result.pixels), Array.from(pixels));
});

test('upscalePixels alpha preserved', () => {
  const pixels = new Uint8ClampedArray(2 * 2 * 4).fill(200);
  const result = upscalePixels(pixels, 2, 2, 4);
  for (let i = 3; i < result.pixels.length; i += 4) {
    assert.equal(result.pixels[i], 200);
  }
});

// ---------------------------------------------------------------------------
// FNV-1a determinism across full pipeline
// ---------------------------------------------------------------------------

test('full pipeline fingerprint is reproducible', () => {
  const generate = () => {
    const art = generateArtwork('voronoi', { seed: 1147, width: 60, height: 60, cellCount: 12, lloydSteps: 2 }, { palette: 'jewel' });
    const { score } = sonify(art.pixels, 60, 60, { beats: 8, scaleName: 'Baroque Minor', rootMidi: 57, seed: 1147 });
    const telemetry = computeTelemetry(art.pixels, 60, 60, score.notes);
    return { art, score, telemetry };
  };
  const a = generate();
  const b = generate();
  assert.equal(a.telemetry.fingerprint, b.telemetry.fingerprint);
  assert.deepEqual(a.score.notes, b.score.notes);
  assert.equal(a.telemetry.entropy, b.telemetry.entropy);
  assert.equal(a.telemetry.harmonyScore, b.telemetry.harmonyScore);
});

test('MIDI bytes deterministic for same score', () => {
  const art = generateArtwork('epicycles', { seed: 42, epicycleCount: 6, points: 64, width: 50, height: 50 });
  const { score } = sonify(art.pixels, 50, 50, { beats: 8, seed: 42, scaleName: 'Lydian' });
  const midi1 = buildMidi(score.notes, { tempo: score.tempo });
  const midi2 = buildMidi(score.notes, { tempo: score.tempo });
  assert.deepEqual(Array.from(midi1), Array.from(midi2));
});
