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
  transposeDiatonic,
  fitToVoiceRange,
  composeScore,
  composeFugalScore,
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

// ---------------------------------------------------------------------------
// transposeDiatonic
// ---------------------------------------------------------------------------

test('transposeDiatonic up 4 degrees from root gives diatonic fifth', () => {
  // C Dorian: C D Eb F G A Bb -> [0,2,3,5,7,9,10]
  // C (degree 0) + 4 degrees = G (degree 4) = 7 semitones up
  const scale = SCALES['Dorian'];
  const result = transposeDiatonic(60, scale, 60, 4);
  assert.equal(result, 67); // G4
  assert.ok(isNoteInScale(result, scale, 60));
});

test('transposeDiatonic up 4 degrees wraps across octave boundary', () => {
  // C Pentatonic: C D E G A -> [0,2,4,7,9]
  // A (degree 4, midi 69) + 4 degrees = degree 8 = G above octave = 79
  const scale = SCALES['Pentatonic Major'];
  const result = transposeDiatonic(69, scale, 60, 4);
  assert.ok(isNoteInScale(result, scale, 60));
  // Verify it is exactly 4 scale degrees up
  const result2 = transposeDiatonic(result, scale, 60, -4);
  assert.equal(result2, 69);
});

test('transposeDiatonic down 4 degrees inverts up 4 degrees', () => {
  const scale = SCALES['Baroque Minor'];
  for (let midi = 48; midi <= 84; midi++) {
    if (!isNoteInScale(midi, scale, 60)) continue;
    const up = transposeDiatonic(midi, scale, 60, 4);
    const back = transposeDiatonic(up, scale, 60, -4);
    assert.equal(back, midi, `roundtrip failed for midi ${midi}`);
  }
});

test('transposeDiatonic always returns in-scale notes', () => {
  for (const scaleName of SCALE_NAMES) {
    const scale = SCALES[scaleName];
    for (let midi = 36; midi <= 96; midi++) {
      for (const deg of [-7, -4, -2, 0, 2, 4, 7]) {
        const result = transposeDiatonic(midi, scale, 60, deg);
        assert.ok(
          isNoteInScale(result, scale, 60),
          `${scaleName}: transposeDiatonic(${midi}, ${deg}) = ${result} not in scale`
        );
      }
    }
  }
});

test('transposeDiatonic zero degrees returns same pitch class', () => {
  const scale = SCALES['Lydian'];
  const result = transposeDiatonic(64, scale, 60, 0);
  assert.equal(((result - 64) % 12 + 12) % 12, 0);
});

// ---------------------------------------------------------------------------
// fitToVoiceRange
// ---------------------------------------------------------------------------

test('fitToVoiceRange keeps note in range when already inside', () => {
  assert.equal(fitToVoiceRange(60, 48, 72), 60);
});

test('fitToVoiceRange shifts up by octave when below range', () => {
  const result = fitToVoiceRange(40, 48, 72);
  assert.ok(result >= 48 && result <= 72);
  assert.equal(((result - 40) % 12 + 12) % 12, 0); // same pitch class
});

test('fitToVoiceRange shifts down by octave when above range', () => {
  const result = fitToVoiceRange(84, 48, 72);
  assert.ok(result >= 48 && result <= 72);
  assert.equal(((result - 84) % 12 + 12) % 12, 0); // same pitch class
});

test('fitToVoiceRange preserves pitch class', () => {
  for (let midi = 24; midi <= 108; midi++) {
    const fitted = fitToVoiceRange(midi, 48, 72);
    assert.ok(fitted >= 48 && fitted <= 72);
    assert.equal(((fitted - midi) % 12 + 12) % 12, 0);
  }
});

// ---------------------------------------------------------------------------
// composeFugalScore
// ---------------------------------------------------------------------------

test('composeFugalScore returns fugal metadata', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 60, height: 60, cellCount: 8, lloydSteps: 2 });
  const features = extractFeatures(art.pixels, 60, 60, { beats: 16 });
  const score = composeFugalScore(features, { scaleName: 'Dorian', rootMidi: 60, seed: 1 });

  assert.equal(score.fugal, true);
  assert.ok(score.fugue);
  assert.ok(Array.isArray(score.fugue.subjectRaw));
  assert.ok(Array.isArray(score.fugue.answerRaw));
  assert.equal(score.fugue.subjectRaw.length, score.fugue.answerRaw.length);
  assert.equal(score.fugue.answerDegrees, 4);
  assert.ok(score.fugue.entries);
});

test('fugue staggered voice entries: Voice 2 after Voice 1, Voice 3 after Voice 2, Voice 4 after Voice 3', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 60, height: 60, cellCount: 8, lloydSteps: 2 });
  const features = extractFeatures(art.pixels, 60, 60, { beats: 16 });
  const score = composeFugalScore(features, { scaleName: 'Dorian', rootMidi: 60, seed: 1 });

  const { entries } = score.fugue;
  assert.ok(entries.pad > entries.melody, `pad entry ${entries.pad} should be after melody ${entries.melody}`);
  assert.ok(entries.bass > entries.pad, `bass entry ${entries.bass} should be after pad ${entries.pad}`);
  assert.ok(entries.bell > entries.bass, `bell entry ${entries.bell} should be after bass ${entries.bass}`);

  // Verify actual first note start beats match the metadata
  const firstStart = (voice) => {
    const vNotes = score.notes.filter((n) => n.voice === voice);
    return vNotes.length > 0 ? Math.min(...vNotes.map((n) => n.startBeat)) : Infinity;
  };
  assert.ok(firstStart('pad') > firstStart('melody'), 'pad first note after melody first note');
  assert.ok(firstStart('bass') > firstStart('pad'), 'bass first note after pad first note');
  assert.ok(firstStart('bell') > firstStart('bass'), 'bell first note after bass first note');
});

test('fugue answer is exact scale-aware transposition of subject', () => {
  const art = generateArtwork('voronoi', { seed: 5, width: 60, height: 60, cellCount: 8, lloydSteps: 2 });
  const features = extractFeatures(art.pixels, 60, 60, { beats: 16 });

  for (const scaleName of SCALE_NAMES) {
    const rootMidi = 60;
    const scale = SCALES[scaleName];
    const score = composeFugalScore(features, { scaleName, rootMidi, seed: 1 });
    const { subjectRaw, answerRaw, answerDegrees } = score.fugue;

    assert.equal(subjectRaw.length, answerRaw.length, `${scaleName}: subject/answer length mismatch`);
    for (let i = 0; i < subjectRaw.length; i++) {
      const expected = transposeDiatonic(subjectRaw[i], scale, rootMidi, answerDegrees);
      assert.equal(
        answerRaw[i],
        expected,
        `${scaleName}: answer[${i}]=${answerRaw[i]} expected ${expected} (subject[${i}]=${subjectRaw[i]} + ${answerDegrees} degrees)`
      );
    }
  }
});

test('fugue answerDegrees is scale-aware: +3 for 5-note scales, +4 for 7-note scales', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 60, height: 60, cellCount: 8, lloydSteps: 2 });
  const features = extractFeatures(art.pixels, 60, 60, { beats: 16 });

  for (const scaleName of SCALE_NAMES) {
    const scale = SCALES[scaleName];
    const score = composeFugalScore(features, { scaleName, rootMidi: 60, seed: 1 });
    const expected = scale.length === 5 ? 3 : 4;
    assert.equal(
      score.fugue.answerDegrees,
      expected,
      `${scaleName}: answerDegrees ${score.fugue.answerDegrees} expected ${expected} for a ${scale.length}-note scale`
    );
  }
});

test('fugue answer is a true perfect fifth (7 semitones) from the tonic for Pentatonic Major', () => {
  const scale = SCALES['Pentatonic Major'];
  const art = generateArtwork('voronoi', { seed: 1, width: 60, height: 60, cellCount: 8, lloydSteps: 2 });
  const features = extractFeatures(art.pixels, 60, 60, { beats: 16 });
  const rootMidi = 60;
  const score = composeFugalScore(features, { scaleName: 'Pentatonic Major', rootMidi, seed: 1 });
  const answer = transposeDiatonic(rootMidi, scale, rootMidi, score.fugue.answerDegrees);
  assert.equal(score.fugue.answerDegrees, 3);
  assert.equal(answer - rootMidi, 7, `expected 7 semitones, got ${answer - rootMidi}`);
  assert.equal(answer, 67); // G4 above C4
});

test('fugue answer is a true perfect fifth (7 semitones) from the tonic for Hirajoshi', () => {
  const scale = SCALES['Hirajoshi'];
  const art = generateArtwork('voronoi', { seed: 1, width: 60, height: 60, cellCount: 8, lloydSteps: 2 });
  const features = extractFeatures(art.pixels, 60, 60, { beats: 16 });
  const rootMidi = 60;
  const score = composeFugalScore(features, { scaleName: 'Hirajoshi', rootMidi, seed: 1 });
  const answer = transposeDiatonic(rootMidi, scale, rootMidi, score.fugue.answerDegrees);
  assert.equal(score.fugue.answerDegrees, 3);
  assert.equal(answer - rootMidi, 7, `expected 7 semitones, got ${answer - rootMidi}`);
  assert.equal(answer, 67); // G4 above C4
});

test('fugue answer is a true perfect fifth (7 semitones) from the tonic for all 7-note scales', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 60, height: 60, cellCount: 8, lloydSteps: 2 });
  const features = extractFeatures(art.pixels, 60, 60, { beats: 16 });
  const rootMidi = 60;

  for (const scaleName of ['Dorian', 'Lydian', 'Baroque Minor']) {
    const scale = SCALES[scaleName];
    assert.equal(scale.length, 7, `${scaleName} should be a 7-note scale`);
    const score = composeFugalScore(features, { scaleName, rootMidi, seed: 1 });
    const answer = transposeDiatonic(rootMidi, scale, rootMidi, score.fugue.answerDegrees);
    assert.equal(score.fugue.answerDegrees, 4, `${scaleName}: answerDegrees should be 4`);
    assert.equal(answer - rootMidi, 7, `${scaleName}: expected 7 semitones, got ${answer - rootMidi}`);
    assert.equal(answer, 67, `${scaleName}: expected G4 (67), got ${answer}`);
  }
});

test('fugue answer is a true perfect fifth (7 semitones) from the tonic for every scale', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 60, height: 60, cellCount: 8, lloydSteps: 2 });
  const features = extractFeatures(art.pixels, 60, 60, { beats: 16 });
  const rootMidi = 60;

  for (const scaleName of SCALE_NAMES) {
    const scale = SCALES[scaleName];
    const score = composeFugalScore(features, { scaleName, rootMidi, seed: 1 });
    const answer = transposeDiatonic(rootMidi, scale, rootMidi, score.fugue.answerDegrees);
    assert.equal(
      answer - rootMidi,
      7,
      `${scaleName}: tonic answer interval ${answer - rootMidi} semitones, expected a true perfect fifth (7)`
    );
    assert.ok(isNoteInScale(answer, scale, rootMidi), `${scaleName}: answer ${answer} not in scale`);
  }
});

test('fugue answer notes in score match subject transposed up 4 scale degrees (pitch class)', () => {
  const art = generateArtwork('voronoi', { seed: 3, width: 60, height: 60, cellCount: 8, lloydSteps: 2 });
  const features = extractFeatures(art.pixels, 60, 60, { beats: 16 });
  const rootMidi = 60;
  const scaleName = 'Baroque Minor';
  const scale = SCALES[scaleName];
  const score = composeFugalScore(features, { scaleName, rootMidi, seed: 1 });
  const { subjectRaw, answerRaw, entries, subjectLength } = score.fugue;

  // Voice 1 subject notes (melody, first subjectLength beats from entry)
  const melodySubject = score.notes.filter(
    (n) => n.voice === 'melody' && n.startBeat >= entries.melody && n.startBeat < entries.melody + subjectLength
  );
  // Voice 2 answer notes (pad, first subjectLength beats from entry)
  const padAnswer = score.notes.filter(
    (n) => n.voice === 'pad' && n.startBeat >= entries.pad && n.startBeat < entries.pad + subjectLength
  );

  assert.ok(melodySubject.length > 0, 'should have melody subject notes');
  assert.ok(padAnswer.length > 0, 'should have pad answer notes');

  for (let i = 0; i < subjectRaw.length; i++) {
    const expectedPC = ((answerRaw[i] % 12) + 12) % 12;
    // Find the pad answer note at the corresponding beat
    const answerNote = padAnswer.find((n) => n.startBeat === entries.pad + i);
    if (answerNote) {
      const actualPC = ((answerNote.midi % 12) + 12) % 12;
      assert.equal(actualPC, expectedPC, `answer note ${i} pitch class: got ${actualPC}, expected ${expectedPC}`);
    }
  }
});

test('composeFugalScore all notes belong to chosen scale', () => {
  const art = generateArtwork('epicycles', { seed: 3, epicycleCount: 6, points: 64, width: 60, height: 60 });
  const features = extractFeatures(art.pixels, 60, 60, { beats: 16 });

  for (const scaleName of SCALE_NAMES) {
    const rootMidi = 57;
    const scale = SCALES[scaleName];
    const score = composeFugalScore(features, { scaleName, rootMidi, seed: 1 });
    for (const note of score.notes) {
      assert.ok(
        isNoteInScale(note.midi, scale, rootMidi),
        `${scaleName}: note ${note.midi} (voice ${note.voice}) not in scale`
      );
    }
  }
});

test('composeFugalScore notes have valid MIDI range per voice', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 60, height: 60, cellCount: 8, lloydSteps: 2 });
  const features = extractFeatures(art.pixels, 60, 60, { beats: 16 });
  const score = composeFugalScore(features, { scaleName: 'Dorian', rootMidi: 60, seed: 1 });

  for (const note of score.notes) {
    const voice = VOICES[note.voice];
    assert.ok(voice, `unknown voice ${note.voice}`);
    assert.ok(note.midi >= voice.minMidi, `${note.voice} midi ${note.midi} < min ${voice.minMidi}`);
    assert.ok(note.midi <= voice.maxMidi, `${note.voice} midi ${note.midi} > max ${voice.maxMidi}`);
  }
});

test('composeFugalScore is deterministic', () => {
  const art = generateArtwork('voronoi', { seed: 7, width: 40, height: 40, cellCount: 6, lloydSteps: 1 });
  const features = extractFeatures(art.pixels, 40, 40, { beats: 16 });
  const s1 = composeFugalScore(features, { scaleName: 'Dorian', seed: 42 });
  const s2 = composeFugalScore(features, { scaleName: 'Dorian', seed: 42 });
  assert.deepEqual(s1.notes, s2.notes);
  assert.deepEqual(s1.fugue.subjectRaw, s2.fugue.subjectRaw);
  assert.deepEqual(s1.fugue.answerRaw, s2.fugue.answerRaw);
});

test('composeFugalScore velocities in [1,127]', () => {
  const art = generateArtwork('lsystem', { seed: 2, iterations: 3, width: 60, height: 60 });
  const features = extractFeatures(art.pixels, 60, 60, { beats: 16 });
  const score = composeFugalScore(features, { seed: 1 });
  for (const note of score.notes) {
    assert.ok(note.velocity >= 1 && note.velocity <= 127, `velocity ${note.velocity}`);
    assert.ok(Number.isInteger(note.velocity));
  }
});

test('composeFugalScore durations positive', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 5, lloydSteps: 1 });
  const features = extractFeatures(art.pixels, 40, 40, { beats: 16 });
  const score = composeFugalScore(features, { seed: 1 });
  for (const note of score.notes) {
    assert.ok(note.durationBeats > 0);
  }
});

test('composeFugalScore notes sorted by startBeat', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 5, lloydSteps: 1 });
  const features = extractFeatures(art.pixels, 40, 40, { beats: 16 });
  const score = composeFugalScore(features, { seed: 1 });
  for (let i = 1; i < score.notes.length; i++) {
    assert.ok(score.notes[i].startBeat >= score.notes[i - 1].startBeat);
  }
});

test('composeFugalScore handles small beat counts gracefully', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 30, height: 30, cellCount: 4, lloydSteps: 0 });
  for (const beats of [2, 4, 6, 8]) {
    const features = extractFeatures(art.pixels, 30, 30, { beats });
    const score = composeFugalScore(features, { seed: 1 });
    assert.ok(score.notes.length > 0, `beats=${beats} should produce notes`);
    assert.equal(score.beats, beats);
  }
});

test('sonify defaults to fugal mode', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 5, lloydSteps: 1 });
  const { score } = sonify(art.pixels, 40, 40, { beats: 16, seed: 1 });
  assert.equal(score.fugal, true);
  assert.ok(score.fugue);
});

test('sonify with fugalMode false uses parallel composition', () => {
  const art = generateArtwork('voronoi', { seed: 1, width: 40, height: 40, cellCount: 5, lloydSteps: 1 });
  const { score } = sonify(art.pixels, 40, 40, { beats: 16, seed: 1, fugalMode: false });
  assert.ok(!score.fugal || score.fugal === false);
  assert.ok(!score.fugue);
});

test('sonify fugal mode produces valid notes across all scales', () => {
  const art = generateArtwork('lsystem', { seed: 1, iterations: 3, width: 50, height: 50 });
  for (const scaleName of SCALE_NAMES) {
    const { score } = sonify(art.pixels, 50, 50, { beats: 16, seed: 1, scaleName, rootMidi: 60 });
    const scale = SCALES[scaleName];
    assert.ok(score.notes.length > 0);
    for (const note of score.notes) {
      assert.ok(isNoteInScale(note.midi, scale, 60), `${scaleName}: ${note.midi} not in scale`);
    }
  }
});
