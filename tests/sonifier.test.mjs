/**
 * Sonifier tests: feature extraction, scale quantization, score composition,
 * consonance analysis.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SCALES,
  SCALE_NAMES,
  VOICES,
  extractFeatures,
  quantizeToScale,
  isNoteInScale,
  composeScore,
  consonanceRatio,
  sonify,
} from '../src/engine/sonifier.js';
import { generateArtwork } from '../src/engine/generators.js';

// Helper: create a small test pattern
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
// Scales
// ---------------------------------------------------------------------------

test('SCALES has all 5 required scales', () => {
  const required = ['Pentatonic Major', 'Dorian', 'Lydian', 'Hirajoshi', 'Baroque Minor'];
  for (const name of required) {
    assert.ok(SCALES[name], `missing scale ${name}`);
    assert.ok(Array.isArray(SCALES[name]));
    assert.ok(SCALES[name].length >= 5);
  }
});

test('SCALE_NAMES matches SCALES keys', () => {
  assert.deepEqual(SCALE_NAMES.sort(), Object.keys(SCALES).sort());
});

test('all scales start at 0 (root)', () => {
  for (const name of SCALE_NAMES) {
    assert.equal(SCALES[name][0], 0, `${name} should start at 0`);
  }
});

test('all scale intervals within octave', () => {
  for (const name of SCALE_NAMES) {
    for (const interval of SCALES[name]) {
      assert.ok(interval >= 0 && interval < 12, `${name} interval ${interval} out of range`);
    }
  }
});

test('scale intervals are sorted ascending', () => {
  for (const name of SCALE_NAMES) {
    const scale = SCALES[name];
    for (let i = 1; i < scale.length; i++) {
      assert.ok(scale[i] > scale[i - 1], `${name} not sorted at index ${i}`);
    }
  }
});

test('scale intervals are unique', () => {
  for (const name of SCALE_NAMES) {
    const scale = SCALES[name];
    assert.equal(new Set(scale).size, scale.length, `${name} has duplicate intervals`);
  }
});

test('Pentatonic Major has 5 notes', () => {
  assert.equal(SCALES['Pentatonic Major'].length, 5);
});

test('Hirajoshi has 5 notes', () => {
  assert.equal(SCALES['Hirajoshi'].length, 5);
});

test('Dorian has 7 notes', () => {
  assert.equal(SCALES['Dorian'].length, 7);
});

test('VOICES has 4 voices', () => {
  assert.deepEqual(Object.keys(VOICES).sort(), ['bass', 'bell', 'melody', 'pad']);
});

test('each voice has valid MIDI range', () => {
  for (const [name, voice] of Object.entries(VOICES)) {
    assert.ok(voice.minMidi < voice.maxMidi, `${name} min >= max`);
    assert.ok(voice.minMidi >= 0 && voice.maxMidi <= 127, `${name} MIDI out of range`);
    assert.ok(voice.channel >= 0 && voice.channel <= 15, `${name} channel out of range`);
  }
});

test('voice channels are unique', () => {
  const channels = Object.values(VOICES).map((v) => v.channel);
  assert.equal(new Set(channels).size, channels.length);
});

// ---------------------------------------------------------------------------
// quantizeToScale
// ---------------------------------------------------------------------------

test('quantizeToScale returns valid MIDI for value 0', () => {
  const midi = quantizeToScale(0, SCALES['Pentatonic Major'], 60, 48, 84);
  assert.ok(midi >= 48 && midi <= 84);
  assert.ok(isNoteInScale(midi, SCALES['Pentatonic Major'], 60));
});

test('quantizeToScale returns valid MIDI for value 1', () => {
  const midi = quantizeToScale(0.9999, SCALES['Pentatonic Major'], 60, 48, 84);
  assert.ok(midi >= 48 && midi <= 84);
});

test('quantizeToScale every emitted note belongs to scale (Pentatonic)', () => {
  const scale = SCALES['Pentatonic Major'];
  for (let i = 0; i <= 100; i++) {
    const v = i / 100;
    const midi = quantizeToScale(v, scale, 60, 48, 84);
    assert.ok(isNoteInScale(midi, scale, 60), `value ${v} -> midi ${midi} not in scale`);
  }
});

test('quantizeToScale every emitted note belongs to scale (Dorian)', () => {
  const scale = SCALES['Dorian'];
  for (let i = 0; i <= 100; i++) {
    const v = i / 100;
    const midi = quantizeToScale(v, scale, 57, 40, 80);
    assert.ok(isNoteInScale(midi, scale, 57), `value ${v} -> midi ${midi} not in scale`);
  }
});

test('quantizeToScale every emitted note belongs to scale (Lydian)', () => {
  const scale = SCALES['Lydian'];
  for (let i = 0; i <= 100; i++) {
    const v = i / 100;
    const midi = quantizeToScale(v, scale, 62, 48, 86);
    assert.ok(isNoteInScale(midi, scale, 62), `value ${v} -> midi ${midi} not in scale`);
  }
});

test('quantizeToScale every emitted note belongs to scale (Hirajoshi)', () => {
  const scale = SCALES['Hirajoshi'];
  for (let i = 0; i <= 100; i++) {
    const v = i / 100;
    const midi = quantizeToScale(v, scale, 60, 48, 84);
    assert.ok(isNoteInScale(midi, scale, 60), `value ${v} -> midi ${midi} not in scale`);
  }
});

test('quantizeToScale every emitted note belongs to scale (Baroque Minor)', () => {
  const scale = SCALES['Baroque Minor'];
  for (let i = 0; i <= 100; i++) {
    const v = i / 100;
    const midi = quantizeToScale(v, scale, 57, 40, 82);
    assert.ok(isNoteInScale(midi, scale, 57), `value ${v} -> midi ${midi} not in scale`);
  }
});

test('quantizeToScale clamps to minMidi', () => {
  const midi = quantizeToScale(0, SCALES['Pentatonic Major'], 60, 60, 84);
  assert.ok(midi >= 60);
});

test('quantizeToScale clamps to maxMidi', () => {
  const midi = quantizeToScale(0.9999, SCALES['Pentatonic Major'], 60, 48, 72);
  assert.ok(midi <= 72);
});

test('quantizeToScale is monotonic non-decreasing', () => {
  const scale = SCALES['Dorian'];
  let prev = -1;
  for (let i = 0; i <= 200; i++) {
    const midi = quantizeToScale(i / 200, scale, 60, 40, 90);
    assert.ok(midi >= prev, `not monotonic at i=${i}: ${midi} < ${prev}`);
    prev = midi;
  }
});

test('quantizeToScale handles negative value (clamped to 0)', () => {
  const midi = quantizeToScale(-0.5, SCALES['Pentatonic Major'], 60, 48, 84);
  assert.ok(midi >= 48);
});

test('quantizeToScale handles value > 1 (clamped)', () => {
  const midi = quantizeToScale(1.5, SCALES['Pentatonic Major'], 60, 48, 84);
  assert.ok(midi <= 84);
});

// ---------------------------------------------------------------------------
// isNoteInScale
// ---------------------------------------------------------------------------

test('isNoteInScale root note is in scale', () => {
  assert.ok(isNoteInScale(60, SCALES['Pentatonic Major'], 60));
});

test('isNoteInScale octave of root is in scale', () => {
  assert.ok(isNoteInScale(72, SCALES['Pentatonic Major'], 60));
  assert.ok(isNoteInScale(48, SCALES['Pentatonic Major'], 60));
});

test('isNoteInScale rejects out-of-scale note', () => {
  // C# (61) is not in C Pentatonic Major [0,2,4,7,9]
  assert.ok(!isNoteInScale(61, SCALES['Pentatonic Major'], 60));
});

test('isNoteInScale works across octaves', () => {
  const scale = SCALES['Dorian'];
  // D Dorian: D E F G A B C -> intervals [0,2,3,5,7,9,10] from D(62)
  assert.ok(isNoteInScale(62, scale, 62)); // D
  assert.ok(isNoteInScale(64, scale, 62)); // E
  assert.ok(isNoteInScale(65, scale, 62)); // F
  assert.ok(!isNoteInScale(66, scale, 62)); // F#
  assert.ok(isNoteInScale(74, scale, 62)); // D octave up
});

test('isNoteInScale handles negative midi difference', () => {
  assert.ok(isNoteInScale(48, SCALES['Pentatonic Major'], 60));
});

// ---------------------------------------------------------------------------
// extractFeatures
// ---------------------------------------------------------------------------

test('extractFeatures returns correct number of beats', () => {
  const pixels = makeTestPixels(40, 40, () => [128, 128, 128]);
  const features = extractFeatures(pixels, 40, 40, { beats: 8 });
  assert.equal(features.length, 8);
});

test('extractFeatures radial mode', () => {
  const pixels = makeTestPixels(40, 40, (x, y) => {
    const dx = x - 20, dy = y - 20;
    const r = Math.sqrt(dx * dx + dy * dy);
    const v = Math.floor((r / 28) * 255);
    return [v, v, v];
  });
  const features = extractFeatures(pixels, 40, 40, { beats: 8, scanMode: 'radial' });
  assert.equal(features.length, 8);
  for (const f of features) {
    assert.ok(f.luminance >= 0 && f.luminance <= 1);
    assert.ok(f.contrast >= 0);
    assert.ok(f.hue >= 0 && f.hue < 360);
    assert.ok(f.saturation >= 0 && f.saturation <= 1);
    assert.ok(f.symmetry >= 0 && f.symmetry <= 1);
  }
});

test('extractFeatures scanline mode', () => {
  const pixels = makeTestPixels(40, 40, (x, y) => {
    const v = Math.floor((y / 40) * 255);
    return [v, v, v];
  });
  const features = extractFeatures(pixels, 40, 40, { beats: 8, scanMode: 'scanline' });
  assert.equal(features.length, 8);
});

test('extractFeatures uniform gray has low contrast', () => {
  const pixels = makeTestPixels(30, 30, () => [128, 128, 128]);
  const features = extractFeatures(pixels, 30, 30, { beats: 4 });
  for (const f of features) {
    assert.ok(f.contrast < 0.01, `contrast ${f.contrast} should be near 0 for uniform image`);
  }
});

test('extractFeatures uniform gray has mid luminance', () => {
  const pixels = makeTestPixels(30, 30, () => [128, 128, 128]);
  const features = extractFeatures(pixels, 30, 30, { beats: 4 });
  for (const f of features) {
    assert.ok(f.luminance > 0.2 && f.luminance < 0.25, `luminance ${f.luminance}`);
  }
});

test('extractFeatures black image has zero luminance', () => {
  const pixels = makeTestPixels(20, 20, () => [0, 0, 0]);
  const features = extractFeatures(pixels, 20, 20, { beats: 4 });
  for (const f of features) {
    assert.ok(f.luminance < 0.01);
  }
});

test('extractFeatures white image has high luminance', () => {
  const pixels = makeTestPixels(20, 20, () => [255, 255, 255]);
  const features = extractFeatures(pixels, 20, 20, { beats: 4 });
  for (const f of features) {
    assert.ok(f.luminance > 0.99);
  }
});

test('extractFeatures is deterministic', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 6, lloydSteps: 1 });
  const f1 = extractFeatures(art.pixels, 40, 40, { beats: 8 });
  const f2 = extractFeatures(art.pixels, 40, 40, { beats: 8 });
  assert.deepEqual(f1, f2);
});

test('extractFeatures beat indices are sequential', () => {
  const pixels = makeTestPixels(30, 30, () => [100, 150, 200]);
  const features = extractFeatures(pixels, 30, 30, { beats: 6 });
  for (let i = 0; i < features.length; i++) {
    assert.equal(features[i].beat, i);
  }
});

test('extractFeatures symmetry is high for symmetric image', () => {
  // Horizontally symmetric gradient
  const pixels = makeTestPixels(40, 40, (x, y) => {
    const v = Math.floor((Math.abs(x - 20) / 20) * 255);
    return [v, v, v];
  });
  const features = extractFeatures(pixels, 40, 40, { beats: 8, scanMode: 'scanline' });
  const avgSym = features.reduce((s, f) => s + f.symmetry, 0) / features.length;
  assert.ok(avgSym > 0.8, `avg symmetry ${avgSym} should be high`);
});

// ---------------------------------------------------------------------------
// composeScore
// ---------------------------------------------------------------------------

test('composeScore returns notes array', () => {
  const pixels = makeTestPixels(40, 40, (x, y) => [(x * 6) % 256, (y * 6) % 256, 128]);
  const features = extractFeatures(pixels, 40, 40, { beats: 8 });
  const score = composeScore(features, { scaleName: 'Pentatonic Major', seed: 1 });
  assert.ok(Array.isArray(score.notes));
  assert.ok(score.notes.length > 0);
});

test('composeScore every note belongs to chosen scale', () => {
  const art = generateArtwork('voronoi', { seed: 5, width: 60, height: 60, cellCount: 8, lloydSteps: 2 });
  const features = extractFeatures(art.pixels, 60, 60, { beats: 12 });

  for (const scaleName of SCALE_NAMES) {
    const rootMidi = 60;
    const score = composeScore(features, { scaleName, rootMidi, seed: 1 });
    const scale = SCALES[scaleName];
    for (const note of score.notes) {
      assert.ok(
        isNoteInScale(note.midi, scale, rootMidi),
        `${scaleName}: note ${note.midi} (voice ${note.voice}) not in scale`
      );
    }
  }
});

test('composeScore notes have valid MIDI range per voice', () => {
  const art = generateArtwork('epicycles', { seed: 3, epicycleCount: 6, points: 64, width: 60, height: 60 });
  const features = extractFeatures(art.pixels, 60, 60, { beats: 12 });
  const score = composeScore(features, { scaleName: 'Dorian', rootMidi: 60, seed: 1 });

  for (const note of score.notes) {
    const voice = VOICES[note.voice];
    assert.ok(voice, `unknown voice ${note.voice}`);
    assert.ok(note.midi >= voice.minMidi, `${note.voice} midi ${note.midi} < min ${voice.minMidi}`);
    assert.ok(note.midi <= voice.maxMidi, `${note.voice} midi ${note.midi} > max ${voice.maxMidi}`);
  }
});

test('composeScore velocities in [1,127]', () => {
  const art = generateArtwork('lsystem', { seed: 2, iterations: 3, width: 60, height: 60 });
  const features = extractFeatures(art.pixels, 60, 60, { beats: 8 });
  const score = composeScore(features, { seed: 1 });
  for (const note of score.notes) {
    assert.ok(note.velocity >= 1 && note.velocity <= 127, `velocity ${note.velocity}`);
    assert.ok(Number.isInteger(note.velocity));
  }
});

test('composeScore durations positive', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 5, lloydSteps: 1 });
  const features = extractFeatures(art.pixels, 40, 40, { beats: 8 });
  const score = composeScore(features, { seed: 1 });
  for (const note of score.notes) {
    assert.ok(note.durationBeats > 0);
  }
});

test('composeScore startBeats within range', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 5, lloydSteps: 1 });
  const features = extractFeatures(art.pixels, 40, 40, { beats: 8 });
  const score = composeScore(features, { seed: 1 });
  for (const note of score.notes) {
    assert.ok(note.startBeat >= 0 && note.startBeat < 8);
  }
});

test('composeScore is deterministic', () => {
  const art = generateArtwork('voronoi', { seed: 7, width: 40, height: 40, cellCount: 6, lloydSteps: 1 });
  const features = extractFeatures(art.pixels, 40, 40, { beats: 8 });
  const s1 = composeScore(features, { scaleName: 'Dorian', seed: 42 });
  const s2 = composeScore(features, { scaleName: 'Dorian', seed: 42 });
  assert.deepEqual(s1.notes, s2.notes);
});

test('composeScore different seeds may differ (bell voice randomness)', () => {
  const art = generateArtwork('epicycles', { seed: 1, epicycleCount: 8, points: 128, width: 80, height: 80 });
  const features = extractFeatures(art.pixels, 80, 80, { beats: 16 });
  const s1 = composeScore(features, { seed: 1 });
  const s2 = composeScore(features, { seed: 999 });
  // At minimum the structure should be valid; seeds may or may not change output
  assert.ok(s1.notes.length > 0);
  assert.ok(s2.notes.length > 0);
});

test('composeScore notes sorted by startBeat', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 5, lloydSteps: 1 });
  const features = extractFeatures(art.pixels, 40, 40, { beats: 8 });
  const score = composeScore(features, { seed: 1 });
  for (let i = 1; i < score.notes.length; i++) {
    assert.ok(score.notes[i].startBeat >= score.notes[i - 1].startBeat);
  }
});

test('composeScore includes bass voice', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 5, lloydSteps: 1 });
  const features = extractFeatures(art.pixels, 40, 40, { beats: 8 });
  const score = composeScore(features, { seed: 1 });
  const voices = new Set(score.notes.map((n) => n.voice));
  assert.ok(voices.has('bass'), 'should have bass notes');
});

test('composeScore includes melody voice', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 5, lloydSteps: 1 });
  const features = extractFeatures(art.pixels, 40, 40, { beats: 8 });
  const score = composeScore(features, { seed: 1 });
  const voices = new Set(score.notes.map((n) => n.voice));
  assert.ok(voices.has('melody'), 'should have melody notes');
});

test('composeScore tempo and scaleName recorded', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 30, height: 30, cellCount: 4, lloydSteps: 0 });
  const features = extractFeatures(art.pixels, 30, 30, { beats: 4 });
  const score = composeScore(features, { scaleName: 'Lydian', tempo: 140, rootMidi: 62, seed: 1 });
  assert.equal(score.tempo, 140);
  assert.equal(score.scaleName, 'Lydian');
  assert.equal(score.rootMidi, 62);
});

test('composeScore unknown scale falls back to Pentatonic', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 30, height: 30, cellCount: 4, lloydSteps: 0 });
  const features = extractFeatures(art.pixels, 30, 30, { beats: 4 });
  const score = composeScore(features, { scaleName: 'Nonexistent', rootMidi: 60, seed: 1 });
  const scale = SCALES['Pentatonic Major'];
  for (const note of score.notes) {
    assert.ok(isNoteInScale(note.midi, scale, 60));
  }
});

test('composeScore all 4 voices can appear', () => {
  // Bright, high-contrast, symmetric image to trigger all voices
  const pixels = makeTestPixels(60, 60, (x, y) => {
    const dx = x - 30, dy = y - 30;
    const r = Math.sqrt(dx * dx + dy * dy);
    const v = r % 20 < 10 ? 255 : 0;
    return [v, 255 - v, (v * 2) % 256];
  });
  const features = extractFeatures(pixels, 60, 60, { beats: 16 });
  const score = composeScore(features, { seed: 7 });
  const voices = new Set(score.notes.map((n) => n.voice));
  assert.ok(voices.size >= 3, `expected at least 3 voices, got ${voices.size}: ${[...voices]}`);
});

// ---------------------------------------------------------------------------
// consonanceRatio
// ---------------------------------------------------------------------------

test('consonanceRatio empty notes returns 100', () => {
  assert.equal(consonanceRatio([]), 100);
});

test('consonanceRatio single note returns 100', () => {
  assert.equal(consonanceRatio([{ midi: 60, startBeat: 0 }]), 100);
});

test('consonanceRatio octave pair is consonant', () => {
  const notes = [
    { midi: 60, startBeat: 0 },
    { midi: 72, startBeat: 0 },
  ];
  assert.equal(consonanceRatio(notes), 100);
});

test('consonanceRatio fifth pair is consonant', () => {
  const notes = [
    { midi: 60, startBeat: 0 },
    { midi: 67, startBeat: 0 },
  ];
  assert.equal(consonanceRatio(notes), 100);
});

test('consonanceRatio major third is consonant', () => {
  const notes = [
    { midi: 60, startBeat: 0 },
    { midi: 64, startBeat: 0 },
  ];
  assert.equal(consonanceRatio(notes), 100);
});

test('consonanceRatio tritone is dissonant', () => {
  const notes = [
    { midi: 60, startBeat: 0 },
    { midi: 66, startBeat: 0 },
  ];
  assert.equal(consonanceRatio(notes), 0);
});

test('consonanceRatio minor second is dissonant', () => {
  const notes = [
    { midi: 60, startBeat: 0 },
    { midi: 61, startBeat: 0 },
  ];
  assert.equal(consonanceRatio(notes), 0);
});

test('consonanceRatio mixed pairs', () => {
  const notes = [
    { midi: 60, startBeat: 0 },
    { midi: 64, startBeat: 0 }, // major third: consonant
    { midi: 66, startBeat: 0 }, // tritone from 60: dissonant, major third from 64? 66-64=2 (major 2nd: dissonant)
  ];
  // Pairs: (60,64)=consonant, (60,66)=dissonant, (64,66)=dissonant
  // 1/3 = 33%
  assert.equal(consonanceRatio(notes), 33);
});

test('consonanceRatio result in [0,100]', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 5, lloydSteps: 1 });
  const { score } = sonify(art.pixels, 40, 40, { beats: 8, seed: 1 });
  const ratio = consonanceRatio(score.notes);
  assert.ok(ratio >= 0 && ratio <= 100);
});

test('consonanceRatio different beats analyzed separately', () => {
  const notes = [
    { midi: 60, startBeat: 0 },
    { midi: 61, startBeat: 0 }, // dissonant pair at beat 0
    { midi: 60, startBeat: 1 },
    { midi: 67, startBeat: 1 }, // consonant pair at beat 1
  ];
  // Beat 0: 1 pair, dissonant. Beat 1: 1 pair, consonant. Total: 1/2 = 50%
  assert.equal(consonanceRatio(notes), 50);
});

// ---------------------------------------------------------------------------
// sonify (full pipeline)
// ---------------------------------------------------------------------------

test('sonify returns features and score', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 5, lloydSteps: 1 });
  const result = sonify(art.pixels, 40, 40, { beats: 8, seed: 1 });
  assert.ok(result.features);
  assert.ok(result.score);
  assert.equal(result.features.length, 8);
  assert.ok(result.score.notes.length > 0);
});

test('sonify is deterministic', () => {
  const art = generateArtwork('epicycles', { seed: 3, epicycleCount: 5, points: 64, width: 50, height: 50 });
  const r1 = sonify(art.pixels, 50, 50, { beats: 8, seed: 10, scaleName: 'Dorian' });
  const r2 = sonify(art.pixels, 50, 50, { beats: 8, seed: 10, scaleName: 'Dorian' });
  assert.deepEqual(r1.score.notes, r2.score.notes);
});

test('sonify all scales produce valid notes', () => {
  const art = generateArtwork('lsystem', { seed: 1, iterations: 3, width: 50, height: 50 });
  for (const scaleName of SCALE_NAMES) {
    const { score } = sonify(art.pixels, 50, 50, { beats: 8, seed: 1, scaleName, rootMidi: 60 });
    const scale = SCALES[scaleName];
    for (const note of score.notes) {
      assert.ok(isNoteInScale(note.midi, scale, 60), `${scaleName}: ${note.midi} not in scale`);
    }
  }
});
