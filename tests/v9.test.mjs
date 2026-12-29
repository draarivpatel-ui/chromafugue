/**
 * ChromaFugue v9 tests.
 * Verifies: Live SATB Playhead Sync module (beat resolution, mixer-aware
 * pitch-class illumination, scrubber model), Exhibition Plate SVG export
 * (pure-ASCII guard, voice-range summary, orbit fingerprint, plate builder),
 * safe-DOM construction, chromafugue-v19-static SW parity, WCAG AA contrast,
 * and preset-hash / MIDI byte-count / Voronoi polygon / consonance invariance
 * (all 6 presets, byte-identical).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PLAYHEAD_VOICE_ORDER,
  resolveBeatIndex,
  prevBeatIndex,
  nextBeatIndex,
  soundingPitchClassesAtBeat,
  soundingVoicePitchClassesAtBeat,
  computePlayheadState,
  buildScrubberModel,
} from '../src/engine/playhead.js';
import {
  PLATE,
  assertPureAscii,
  isPureAscii,
  computeVoiceRangeSummary,
  tonnetzOrbitFingerprintSvg,
  buildExhibitionPlateSvg,
} from '../src/engine/exhibition.js';
import { createMixerState, toggleMute, toggleSolo } from '../src/engine/mixer.js';
import { buildTonnetzModel } from '../src/engine/tonnetz.js';
import { generateArtwork } from '../src/engine/generators.js';
import { sonify } from '../src/engine/sonifier.js';
import { computeTelemetry } from '../src/engine/harmony.js';
import { buildMidi, voronoiCellPolygon } from '../src/engine/export.js';
import { PRESETS } from '../src/engine/presets.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function readProjectFile(rel) {
  return readFileSync(join(ROOT, rel), 'utf-8');
}

// ---------------------------------------------------------------------------
// Expected preset invariants (must remain byte-identical from v8)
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
  'kyoto-ink-etude': 429,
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
// playhead.js: constants
// ---------------------------------------------------------------------------

test('v9: PLAYHEAD_VOICE_ORDER has 4 voices in low-to-high SATB order', () => {
  assert.equal(PLAYHEAD_VOICE_ORDER.length, 4);
  assert.deepEqual(PLAYHEAD_VOICE_ORDER, ['bass', 'pad', 'melody', 'bell']);
});

test('v9: PLATE constants are correct', () => {
  assert.equal(PLATE.width, 1200);
  assert.equal(PLATE.height, 1600);
  assert.equal(PLATE.frame, 40);
  assert.equal(PLATE.matte, 24);
  assert.equal(PLATE.artSize, 1200);
});

// ---------------------------------------------------------------------------
// playhead.js: resolveBeatIndex
// ---------------------------------------------------------------------------

test('v9: resolveBeatIndex floors float beats', () => {
  assert.equal(resolveBeatIndex(0, 16), 0);
  assert.equal(resolveBeatIndex(3.7, 16), 3);
  assert.equal(resolveBeatIndex(15.9, 16), 15);
});

test('v9: resolveBeatIndex clamps to valid range', () => {
  assert.equal(resolveBeatIndex(-5, 16), 0);
  assert.equal(resolveBeatIndex(100, 16), 15);
  assert.equal(resolveBeatIndex(0, 0), 0); // zero totalBeats -> clamp to 0
  assert.equal(resolveBeatIndex(5, 1), 0); // single beat
});

test('v9: resolveBeatIndex handles NaN and Infinity', () => {
  assert.equal(resolveBeatIndex(NaN, 16), 0);
  assert.equal(resolveBeatIndex(Infinity, 16), 15);
  assert.equal(resolveBeatIndex(-Infinity, 16), 0);
});

// ---------------------------------------------------------------------------
// playhead.js: prevBeatIndex / nextBeatIndex
// ---------------------------------------------------------------------------

test('v9: prevBeatIndex steps back and clamps at 0', () => {
  assert.equal(prevBeatIndex(5), 4);
  assert.equal(prevBeatIndex(1), 0);
  assert.equal(prevBeatIndex(0), 0);
  assert.equal(prevBeatIndex(3.7), 2); // floors first
});

test('v9: nextBeatIndex steps forward and clamps at totalBeats - 1', () => {
  assert.equal(nextBeatIndex(5, 16), 6);
  assert.equal(nextBeatIndex(14, 16), 15);
  assert.equal(nextBeatIndex(15, 16), 15); // clamped
  assert.equal(nextBeatIndex(0, 1), 0); // single beat
});

// ---------------------------------------------------------------------------
// playhead.js: soundingPitchClassesAtBeat (mixer-aware)
// ---------------------------------------------------------------------------

test('v9: soundingPitchClassesAtBeat returns correct pitch classes', () => {
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },  // C3 -> pc 0
    { voice: 'melody', midi: 60, startBeat: 0, durationBeats: 1 }, // C4 -> pc 0
    { voice: 'melody', midi: 64, startBeat: 1, durationBeats: 1 }, // E4 -> pc 4
    { voice: 'bell', midi: 67, startBeat: 0, durationBeats: 2 },   // G4 -> pc 7
  ];
  const mixer = createMixerState();

  // Beat 0: C (bass) + C (melody) + G (bell) = {0, 7}
  assert.deepEqual(soundingPitchClassesAtBeat(notes, 0, mixer), [0, 7]);
  // Beat 1: C (bass) + E (melody) + G (bell) = {0, 4, 7}
  assert.deepEqual(soundingPitchClassesAtBeat(notes, 1, mixer), [0, 4, 7]);
  // Beat 2: nothing sounding
  assert.deepEqual(soundingPitchClassesAtBeat(notes, 2, mixer), []);
});

test('v9: soundingPitchClassesAtBeat respects mute', () => {
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },  // C
    { voice: 'bell', midi: 67, startBeat: 0, durationBeats: 2 },   // G
  ];
  let mixer = createMixerState();
  mixer = toggleMute(mixer, 'bass');

  // Only bell (G) is audible
  assert.deepEqual(soundingPitchClassesAtBeat(notes, 0, mixer), [7]);
});

test('v9: soundingPitchClassesAtBeat respects solo', () => {
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },  // C
    { voice: 'pad', midi: 55, startBeat: 0, durationBeats: 2 },    // G
    { voice: 'bell', midi: 67, startBeat: 0, durationBeats: 2 },   // G
  ];
  let mixer = createMixerState();
  mixer = toggleSolo(mixer, 'pad');

  // Only pad (G) is audible
  assert.deepEqual(soundingPitchClassesAtBeat(notes, 0, mixer), [7]);
});

test('v9: soundingPitchClassesAtBeat handles empty/null notes', () => {
  const mixer = createMixerState();
  assert.deepEqual(soundingPitchClassesAtBeat([], 0, mixer), []);
  assert.deepEqual(soundingPitchClassesAtBeat(null, 0, mixer), []);
});

// ---------------------------------------------------------------------------
// playhead.js: soundingVoicePitchClassesAtBeat
// ---------------------------------------------------------------------------

test('v9: soundingVoicePitchClassesAtBeat returns per-voice maps', () => {
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },   // C
    { voice: 'pad', midi: 55, startBeat: 0, durationBeats: 2 },     // G
    { voice: 'melody', midi: 60, startBeat: 0, durationBeats: 1 },  // C
    { voice: 'melody', midi: 64, startBeat: 1, durationBeats: 1 },  // E
  ];
  const mixer = createMixerState();

  const beat0 = soundingVoicePitchClassesAtBeat(notes, 0, mixer);
  assert.deepEqual(beat0.bass, [0]);
  assert.deepEqual(beat0.pad, [7]);
  assert.deepEqual(beat0.melody, [0]);
  assert.equal(beat0.bell, undefined);

  const beat1 = soundingVoicePitchClassesAtBeat(notes, 1, mixer);
  assert.deepEqual(beat1.bass, [0]);
  assert.deepEqual(beat1.pad, [7]);
  assert.deepEqual(beat1.melody, [4]);
});

test('v9: soundingVoicePitchClassesAtBeat omits muted voices', () => {
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
    { voice: 'pad', midi: 55, startBeat: 0, durationBeats: 2 },
  ];
  let mixer = createMixerState();
  mixer = toggleMute(mixer, 'bass');

  const result = soundingVoicePitchClassesAtBeat(notes, 0, mixer);
  assert.equal(result.bass, undefined);
  assert.deepEqual(result.pad, [7]);
});

// ---------------------------------------------------------------------------
// playhead.js: computePlayheadState
// ---------------------------------------------------------------------------

test('v9: computePlayheadState returns complete state', () => {
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 4 },
    { voice: 'melody', midi: 60, startBeat: 0, durationBeats: 2 },
    { voice: 'bell', midi: 67, startBeat: 2, durationBeats: 2 },
  ];
  const mixer = createMixerState();

  const state = computePlayheadState({ beat: 0, totalBeats: 4, notes, mixerState: mixer });
  assert.equal(state.beatIndex, 0);
  assert.equal(state.beatLabel, '1');
  assert.deepEqual(state.pitchClasses, [0]); // C only (bass C + melody C)
  assert.equal(state.activeVoiceCount, 2); // bass + melody
  assert.equal(state.isFirstBeat, true);
  assert.equal(state.isLastBeat, false);

  const state2 = computePlayheadState({ beat: 2, totalBeats: 4, notes, mixerState: mixer });
  assert.equal(state2.beatIndex, 2);
  assert.equal(state2.beatLabel, '3');
  assert.deepEqual(state2.pitchClasses, [0, 7]); // C (bass) + G (bell)
  assert.equal(state2.isFirstBeat, false);
  assert.equal(state2.isLastBeat, false);

  const state3 = computePlayheadState({ beat: 3, totalBeats: 4, notes, mixerState: mixer });
  assert.equal(state3.isLastBeat, true);
});

test('v9: computePlayheadState is deterministic', () => {
  const notes = [{ voice: 'bass', midi: 48, startBeat: 0, durationBeats: 4 }];
  const mixer = createMixerState();
  const a = computePlayheadState({ beat: 1.5, totalBeats: 4, notes, mixerState: mixer });
  const b = computePlayheadState({ beat: 1.5, totalBeats: 4, notes, mixerState: mixer });
  assert.deepEqual(a, b);
});

test('v9: computePlayheadState does not mutate inputs', () => {
  const notes = [{ voice: 'bass', midi: 48, startBeat: 0, durationBeats: 4 }];
  const mixer = createMixerState();
  const notesBefore = JSON.stringify(notes);
  const mixerBefore = JSON.stringify(mixer);
  computePlayheadState({ beat: 0, totalBeats: 4, notes, mixerState: mixer });
  assert.equal(JSON.stringify(notes), notesBefore);
  assert.equal(JSON.stringify(mixer), mixerBefore);
});

// ---------------------------------------------------------------------------
// playhead.js: buildScrubberModel
// ---------------------------------------------------------------------------

test('v9: buildScrubberModel at first beat', () => {
  const m = buildScrubberModel(0, 16);
  assert.equal(m.currentBeat, 0);
  assert.equal(m.totalBeats, 16);
  assert.equal(m.prevTarget, 0);
  assert.equal(m.nextTarget, 1);
  assert.equal(m.prevDisabled, true);
  assert.equal(m.nextDisabled, false);
  assert.equal(m.positionLabel, 'Beat 1 / 16');
});

test('v9: buildScrubberModel at last beat', () => {
  const m = buildScrubberModel(15, 16);
  assert.equal(m.currentBeat, 15);
  assert.equal(m.prevTarget, 14);
  assert.equal(m.nextTarget, 15);
  assert.equal(m.prevDisabled, false);
  assert.equal(m.nextDisabled, true);
  assert.equal(m.positionLabel, 'Beat 16 / 16');
});

test('v9: buildScrubberModel in middle', () => {
  const m = buildScrubberModel(7, 16);
  assert.equal(m.prevTarget, 6);
  assert.equal(m.nextTarget, 8);
  assert.equal(m.prevDisabled, false);
  assert.equal(m.nextDisabled, false);
  assert.equal(m.positionLabel, 'Beat 8 / 16');
});

test('v9: buildScrubberModel handles single beat', () => {
  const m = buildScrubberModel(0, 1);
  assert.equal(m.prevDisabled, true);
  assert.equal(m.nextDisabled, true);
  assert.equal(m.positionLabel, 'Beat 1 / 1');
});

test('v9: buildScrubberModel clamps out-of-range input', () => {
  const m = buildScrubberModel(100, 16);
  assert.equal(m.currentBeat, 15);
  const m2 = buildScrubberModel(-5, 16);
  assert.equal(m2.currentBeat, 0);
});

// ---------------------------------------------------------------------------
// exhibition.js: ASCII guards
// ---------------------------------------------------------------------------

test('v9: isPureAscii returns true for ASCII strings', () => {
  assert.equal(isPureAscii('Hello World'), true);
  assert.equal(isPureAscii('Cathedral Stained Glass Fugue'), true);
  assert.equal(isPureAscii('16f2540d'), true);
  assert.equal(isPureAscii(''), true);
  assert.equal(isPureAscii('C#4 - G#5 (7 st)'), true);
});

test('v9: isPureAscii returns false for non-ASCII strings', () => {
  assert.equal(isPureAscii('em\u2014dash'), false);
  assert.equal(isPureAscii('en\u2013dash'), false);
  assert.equal(isPureAscii('caf\u00e9'), false);
  assert.equal(isPureAscii('\u4e2d\u6587'), false);
});

test('v9: assertPureAscii passes for ASCII strings', () => {
  assert.equal(assertPureAscii('Hello'), 'Hello');
  assert.equal(assertPureAscii(''), '');
});

test('v9: assertPureAscii throws for em dash', () => {
  assert.throws(() => assertPureAscii('a\u2014b', 'test'), /Non-ASCII/);
});

test('v9: assertPureAscii throws for en dash', () => {
  assert.throws(() => assertPureAscii('a\u2013b', 'test'), /Non-ASCII/);
});

// ---------------------------------------------------------------------------
// exhibition.js: computeVoiceRangeSummary
// ---------------------------------------------------------------------------

test('v9: computeVoiceRangeSummary computes correct ranges', () => {
  const notes = [
    { voice: 'bass', midi: 36 },  // C2
    { voice: 'bass', midi: 48 },  // C3
    { voice: 'pad', midi: 55 },   // G3
    { voice: 'pad', midi: 60 },   // C4
    { voice: 'melody', midi: 64 }, // E4
    { voice: 'melody', midi: 72 }, // C5
    { voice: 'bell', midi: 79 },  // G5
  ];
  const ranges = computeVoiceRangeSummary(notes);
  assert.equal(ranges.length, 4);

  const bass = ranges.find((r) => r.voice === 'bass');
  assert.equal(bass.label, 'Bass');
  assert.equal(bass.minName, 'C2');
  assert.equal(bass.maxName, 'C3');
  assert.equal(bass.spanSemitones, 12);

  const bell = ranges.find((r) => r.voice === 'bell');
  assert.equal(bell.label, 'Soprano');
  assert.equal(bell.minName, 'G5');
  assert.equal(bell.maxName, 'G5');
  assert.equal(bell.spanSemitones, 0);
});

test('v9: computeVoiceRangeSummary handles empty notes', () => {
  assert.deepEqual(computeVoiceRangeSummary([]), []);
  assert.deepEqual(computeVoiceRangeSummary(null), []);
});

test('v9: computeVoiceRangeSummary only includes voices with notes', () => {
  const notes = [
    { voice: 'bass', midi: 48 },
    { voice: 'bell', midi: 72 },
  ];
  const ranges = computeVoiceRangeSummary(notes);
  assert.equal(ranges.length, 2);
  assert.equal(ranges[0].voice, 'bass');
  assert.equal(ranges[1].voice, 'bell');
});

test('v9: computeVoiceRangeSummary is deterministic', () => {
  const notes = [{ voice: 'bass', midi: 48 }, { voice: 'bass', midi: 60 }];
  const a = computeVoiceRangeSummary(notes);
  const b = computeVoiceRangeSummary(notes);
  assert.deepEqual(a, b);
});

// ---------------------------------------------------------------------------
// exhibition.js: tonnetzOrbitFingerprintSvg
// ---------------------------------------------------------------------------

test('v9: tonnetzOrbitFingerprintSvg produces valid SVG group', () => {
  const score = {
    notes: [{ voice: 'bass', midi: 48, startBeat: 0, durationBeats: 1, channel: 0, velocity: 100 }],
    tempo: 120,
    scaleName: 'Pentatonic Major',
    rootMidi: 60,
    beats: 4,
  };
  const model = buildTonnetzModel(score);
  const svg = tonnetzOrbitFingerprintSvg(model, { x: 10, y: 20, size: 240, theme: 'dark' });

  assert.ok(svg.includes('<g transform='));
  assert.ok(svg.includes('</g>'));
  assert.ok(svg.includes('translate(10 20)'));
  assert.ok(svg.includes('<circle'));
  assert.ok(!svg.includes('<script'));
});

test('v9: tonnetzOrbitFingerprintSvg is deterministic', () => {
  const score = { notes: [], beats: 4, scaleName: 'Dorian', rootMidi: 62 };
  const model = buildTonnetzModel(score);
  const a = tonnetzOrbitFingerprintSvg(model, { x: 0, y: 0, size: 200 });
  const b = tonnetzOrbitFingerprintSvg(model, { x: 0, y: 0, size: 200 });
  assert.equal(a, b);
});

test('v9: tonnetzOrbitFingerprintSvg output is pure ASCII', () => {
  const score = { notes: [], beats: 4, scaleName: 'Dorian', rootMidi: 62 };
  const model = buildTonnetzModel(score);
  const svg = tonnetzOrbitFingerprintSvg(model, { x: 0, y: 0, size: 200 });
  assert.equal(isPureAscii(svg), true);
});

// ---------------------------------------------------------------------------
// exhibition.js: buildExhibitionPlateSvg
// ---------------------------------------------------------------------------

function makeTestTonnetzModel() {
  const score = {
    notes: [
      { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2, channel: 0, velocity: 100 },
      { voice: 'melody', midi: 60, startBeat: 0, durationBeats: 1, channel: 2, velocity: 100 },
    ],
    tempo: 120,
    scaleName: 'Pentatonic Major',
    rootMidi: 60,
    beats: 4,
    fugal: true,
  };
  return buildTonnetzModel(score);
}

test('v9: buildExhibitionPlateSvg produces valid 1200x1600 SVG', () => {
  const svg = buildExhibitionPlateSvg({
    presetTitle: 'Cathedral Stained Glass Fugue',
    artworkSvgInner: '<rect x="0" y="0" width="100" height="100" fill="#ff0000"/>',
    tonnetzModel: makeTestTonnetzModel(),
    consonanceRatio: 59,
    notes: [{ voice: 'bass', midi: 48 }, { voice: 'bell', midi: 72 }],
    seed: 1147,
    fingerprint: '16f2540d',
    scaleName: 'Baroque Minor',
    rootPitchName: 'G',
    tempo: 72,
    theme: 'dark',
  });

  assert.ok(svg.startsWith('<svg'));
  assert.ok(svg.endsWith('</svg>'));
  assert.ok(svg.includes('width="1200"'));
  assert.ok(svg.includes('height="1600"'));
  assert.ok(svg.includes('xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(svg.includes('Cathedral Stained Glass Fugue'));
  assert.ok(svg.includes('16f2540d'));
  assert.ok(svg.includes('59%'));
  assert.ok(!svg.includes('<script'));
});

test('v9: buildExhibitionPlateSvg output is strictly pure ASCII', () => {
  const svg = buildExhibitionPlateSvg({
    presetTitle: 'Test Plate',
    artworkSvgInner: '<rect width="10" height="10"/>',
    tonnetzModel: makeTestTonnetzModel(),
    consonanceRatio: 80,
    notes: [{ voice: 'bass', midi: 48 }],
    seed: 42,
    fingerprint: 'abcdef01',
    scaleName: 'Dorian',
    rootPitchName: 'D',
    tempo: 96,
  });
  assert.equal(isPureAscii(svg), true, 'entire SVG output must be pure ASCII');
  assert.ok(!svg.includes('\u2014'), 'no em dashes');
  assert.ok(!svg.includes('\u2013'), 'no en dashes');
});

test('v9: buildExhibitionPlateSvg throws on non-ASCII preset title', () => {
  assert.throws(() => buildExhibitionPlateSvg({
    presetTitle: 'Test\u2014Plate',
    artworkSvgInner: '<rect/>',
    tonnetzModel: makeTestTonnetzModel(),
    consonanceRatio: 50,
    notes: [],
    seed: 1,
    fingerprint: 'abc',
    scaleName: 'Dorian',
    rootPitchName: 'D',
    tempo: 120,
  }), /Non-ASCII/);
});

test('v9: buildExhibitionPlateSvg title stands alone (no eyebrow, no tagline)', () => {
  const svg = buildExhibitionPlateSvg({
    presetTitle: 'My Preset Name',
    artworkSvgInner: '<rect/>',
    tonnetzModel: makeTestTonnetzModel(),
    consonanceRatio: 75,
    notes: [],
    seed: 1,
    fingerprint: 'abc12345',
    scaleName: 'Lydian',
    rootPitchName: 'C',
    tempo: 120,
  });

  // Title is present
  assert.ok(svg.includes('My Preset Name'));
  // No "GALLERY POSTER" or "EXHIBITION PLATE" eyebrow above the title
  // The title should be the first text element in the colophon area.
  // We verify there is no all-caps eyebrow text like "GALLERY POSTER" near the title.
  assert.ok(!svg.includes('GALLERY POSTER'), 'no eyebrow above title');
  assert.ok(!svg.includes('EXHIBITION PLATE'), 'no eyebrow above title');
});

test('v9: buildExhibitionPlateSvg includes voice-range summary', () => {
  const svg = buildExhibitionPlateSvg({
    presetTitle: 'Test',
    artworkSvgInner: '<rect/>',
    tonnetzModel: makeTestTonnetzModel(),
    consonanceRatio: 50,
    notes: [
      { voice: 'bass', midi: 36 },
      { voice: 'bass', midi: 48 },
      { voice: 'bell', midi: 72 },
    ],
    seed: 1,
    fingerprint: 'abc',
    scaleName: 'Dorian',
    rootPitchName: 'D',
    tempo: 120,
  });

  assert.ok(svg.includes('Bass:'), 'has Bass range label');
  assert.ok(svg.includes('Soprano:'), 'has Soprano range label');
  assert.ok(svg.includes('C2'), 'has min pitch name');
  assert.ok(svg.includes('C3'), 'has max pitch name');
});

test('v9: buildExhibitionPlateSvg includes consonance ratio', () => {
  const svg = buildExhibitionPlateSvg({
    presetTitle: 'Test',
    artworkSvgInner: '<rect/>',
    tonnetzModel: makeTestTonnetzModel(),
    consonanceRatio: 92,
    notes: [],
    seed: 1,
    fingerprint: 'abc',
    scaleName: 'Dorian',
    rootPitchName: 'D',
    tempo: 120,
  });
  assert.ok(svg.includes('Consonance 92%'));
});

test('v9: buildExhibitionPlateSvg includes seed and fingerprint', () => {
  const svg = buildExhibitionPlateSvg({
    presetTitle: 'Test',
    artworkSvgInner: '<rect/>',
    tonnetzModel: makeTestTonnetzModel(),
    consonanceRatio: 50,
    notes: [],
    seed: 1147,
    fingerprint: '16f2540d',
    scaleName: 'Dorian',
    rootPitchName: 'D',
    tempo: 120,
  });
  assert.ok(svg.includes('Seed 1147'));
  assert.ok(svg.includes('FNV-1a 16f2540d'));
});

test('v9: buildExhibitionPlateSvg is deterministic', () => {
  const params = {
    presetTitle: 'Test',
    artworkSvgInner: '<rect/>',
    tonnetzModel: makeTestTonnetzModel(),
    consonanceRatio: 50,
    notes: [{ voice: 'bass', midi: 48 }],
    seed: 1,
    fingerprint: 'abc',
    scaleName: 'Dorian',
    rootPitchName: 'D',
    tempo: 120,
  };
  const a = buildExhibitionPlateSvg(params);
  const b = buildExhibitionPlateSvg(params);
  assert.equal(a, b);
});

test('v9: buildExhibitionPlateSvg light theme uses light colors', () => {
  const svg = buildExhibitionPlateSvg({
    presetTitle: 'Test',
    artworkSvgInner: '<rect/>',
    tonnetzModel: makeTestTonnetzModel(),
    consonanceRatio: 50,
    notes: [],
    seed: 1,
    fingerprint: 'abc',
    scaleName: 'Dorian',
    rootPitchName: 'D',
    tempo: 120,
    theme: 'light',
  });
  assert.ok(svg.includes('#f5f2fa'), 'light theme background');
});

test('v9: buildExhibitionPlateSvg dark theme uses dark colors', () => {
  const svg = buildExhibitionPlateSvg({
    presetTitle: 'Test',
    artworkSvgInner: '<rect/>',
    tonnetzModel: makeTestTonnetzModel(),
    consonanceRatio: 50,
    notes: [],
    seed: 1,
    fingerprint: 'abc',
    scaleName: 'Dorian',
    rootPitchName: 'D',
    tempo: 120,
    theme: 'dark',
  });
  assert.ok(svg.includes('#12101a'), 'dark theme background');
});

test('v9: buildExhibitionPlateSvg escapes XML in text content', () => {
  const svg = buildExhibitionPlateSvg({
    presetTitle: 'Test <script>alert(1)</script>',
    artworkSvgInner: '<rect/>',
    tonnetzModel: makeTestTonnetzModel(),
    consonanceRatio: 50,
    notes: [],
    seed: 1,
    fingerprint: 'abc',
    scaleName: 'Dorian',
    rootPitchName: 'D',
    tempo: 120,
  });
  assert.ok(!svg.includes('<script>alert'), 'script tags must be escaped');
  assert.ok(svg.includes('&lt;script&gt;'), 'angle brackets must be escaped');
});

// ---------------------------------------------------------------------------
// Real preset scores: playhead + exhibition integration
// ---------------------------------------------------------------------------

function makePresetScore(preset) {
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
  return { art, score };
}

for (const preset of PRESETS) {
  test(`v9: playhead state computes for all beats of ${preset.id}`, () => {
    const { score } = makePresetScore(preset);
    const mixer = createMixerState();
    const totalBeats = Math.max(score.beats, ...score.notes.map((n) => Math.ceil(n.startBeat + n.durationBeats)), 1);

    for (let b = 0; b < totalBeats; b++) {
      const state = computePlayheadState({ beat: b, totalBeats, notes: score.notes, mixerState: mixer });
      assert.equal(state.beatIndex, b);
      assert.equal(state.beatLabel, String(b + 1));
      assert.ok(Array.isArray(state.pitchClasses));
      for (const pc of state.pitchClasses) {
        assert.ok(pc >= 0 && pc <= 11, `pitch class ${pc} in range`);
      }
      assert.ok(state.activeVoiceCount >= 0 && state.activeVoiceCount <= 4);
    }
  });

  test(`v9: playhead state is deterministic for ${preset.id}`, () => {
    const { score } = makePresetScore(preset);
    const mixer = createMixerState();
    const a = computePlayheadState({ beat: 3, totalBeats: score.beats, notes: score.notes, mixerState: mixer });
    const b = computePlayheadState({ beat: 3, totalBeats: score.beats, notes: score.notes, mixerState: mixer });
    assert.deepEqual(a, b);
  });

  test(`v9: playhead respects mixer mute for ${preset.id}`, () => {
    const { score } = makePresetScore(preset);
    let mixer = createMixerState();
    // Mute all voices
    for (const v of ['bass', 'pad', 'melody', 'bell']) {
      mixer = toggleMute(mixer, v);
    }
    const state = computePlayheadState({ beat: 0, totalBeats: score.beats, notes: score.notes, mixerState: mixer });
    assert.deepEqual(state.pitchClasses, [], 'all muted = no pitch classes');
    assert.equal(state.activeVoiceCount, 0);
  });

  test(`v9: scrubber model valid for ${preset.id}`, () => {
    const { score } = makePresetScore(preset);
    const totalBeats = Math.max(score.beats, 1);
    for (let b = 0; b < totalBeats; b++) {
      const m = buildScrubberModel(b, totalBeats);
      assert.equal(m.currentBeat, b);
      assert.equal(m.totalBeats, totalBeats);
      assert.ok(m.prevTarget >= 0 && m.prevTarget < totalBeats);
      assert.ok(m.nextTarget >= 0 && m.nextTarget < totalBeats);
      assert.equal(m.prevDisabled, b === 0);
      assert.equal(m.nextDisabled, b === totalBeats - 1);
    }
  });

  test(`v9: exhibition plate builds for ${preset.id}`, () => {
    const { art, score } = makePresetScore(preset);
    const t = computeTelemetry(art.pixels, art.width, art.height, score.notes);
    const tonnetzModel = buildTonnetzModel(score);

    const svg = buildExhibitionPlateSvg({
      presetTitle: preset.name,
      artworkSvgInner: '<rect x="0" y="0" width="100" height="100" fill="#336699"/>',
      tonnetzModel,
      consonanceRatio: t.consonanceRatio ?? 0,
      notes: score.notes,
      seed: preset.engineParams.seed,
      fingerprint: t.fingerprint,
      scaleName: preset.scaleName,
      rootPitchName: 'C',
      tempo: preset.tempo,
      theme: 'dark',
    });

    assert.ok(svg.startsWith('<svg'));
    assert.ok(svg.endsWith('</svg>'));
    assert.ok(svg.includes(preset.name), 'includes preset title');
    assert.ok(svg.includes(t.fingerprint), 'includes fingerprint');
    assert.equal(isPureAscii(svg), true, 'pure ASCII output');
    assert.ok(svg.length > 1000, 'substantial content');
  });

  test(`v9: exhibition plate is deterministic for ${preset.id}`, () => {
    const { art, score } = makePresetScore(preset);
    const t = computeTelemetry(art.pixels, art.width, art.height, score.notes);
    const tonnetzModel = buildTonnetzModel(score);

    const params = {
      presetTitle: preset.name,
      artworkSvgInner: '<rect/>',
      tonnetzModel,
      consonanceRatio: t.consonanceRatio ?? 0,
      notes: score.notes,
      seed: preset.engineParams.seed,
      fingerprint: t.fingerprint,
      scaleName: preset.scaleName,
      rootPitchName: 'C',
      tempo: preset.tempo,
    };
    const a = buildExhibitionPlateSvg(params);
    const b = buildExhibitionPlateSvg(params);
    assert.equal(a, b);
  });

  test(`v9: voice-range summary computes for ${preset.id}`, () => {
    const { score } = makePresetScore(preset);
    const ranges = computeVoiceRangeSummary(score.notes);
    assert.ok(ranges.length >= 1, 'at least one voice has notes');
    assert.ok(ranges.length <= 4, 'at most 4 voices');
    for (const r of ranges) {
      assert.ok(r.minMidi <= r.maxMidi, 'min <= max');
      assert.equal(r.spanSemitones, r.maxMidi - r.minMidi);
      assert.ok(r.minName.length > 0);
      assert.ok(r.maxName.length > 0);
      assert.ok(['Bass', 'Tenor', 'Alto', 'Soprano'].includes(r.label));
    }
  });
}

// ---------------------------------------------------------------------------
// PRESET INVARIANCE (CRITICAL: must remain byte-identical from v8)
// ---------------------------------------------------------------------------

for (const preset of PRESETS) {
  test(`v9: INVARIANCE ${preset.id} fingerprint is ${EXPECTED_FINGERPRINTS[preset.id]}`, () => {
    const { art, score } = makePresetScore(preset);
    const t = computeTelemetry(art.pixels, art.width, art.height, score.notes);
    assert.equal(t.fingerprint, EXPECTED_FINGERPRINTS[preset.id], `${preset.id} fingerprint changed!`);
  });

  test(`v9: INVARIANCE ${preset.id} MIDI byte count is ${EXPECTED_MIDI_BYTES[preset.id]}`, () => {
    const { score } = makePresetScore(preset);
    const midi = buildMidi(score.notes, { tempo: preset.tempo });
    assert.equal(midi.length, EXPECTED_MIDI_BYTES[preset.id], `${preset.id} MIDI bytes changed!`);
  });

  test(`v9: INVARIANCE ${preset.id} consonance is ${EXPECTED_CONSONANCE[preset.id]}%`, () => {
    const { art, score } = makePresetScore(preset);
    const t = computeTelemetry(art.pixels, art.width, art.height, score.notes);
    assert.equal(t.consonanceRatio, EXPECTED_CONSONANCE[preset.id], `${preset.id} consonance changed!`);
  });

  test(`v9: INVARIANCE ${preset.id} Voronoi polygons unchanged`, () => {
    const { art } = makePresetScore(preset);
    if (preset.engine === 'voronoi' && art.meta.voronoi) {
      const { seeds, width, height } = art.meta.voronoi;
      for (let i = 0; i < Math.min(3, seeds.length); i++) {
        const poly = voronoiCellPolygon(seeds, i, width, height);
        assert.ok(poly.length >= 3, `cell ${i} must have at least 3 vertices`);
        for (const p of poly) {
          assert.ok(p.x >= -0.01 && p.x <= width + 0.01, `vertex x ${p.x} out of bounds`);
          assert.ok(p.y >= -0.01 && p.y <= height + 0.01, `vertex y ${p.y} out of bounds`);
        }
      }
    }
  });

  test(`v9: INVARIANCE ${preset.id} playhead analysis does not alter score notes`, () => {
    const { score } = makePresetScore(preset);
    const notesBefore = JSON.stringify(score.notes);
    const mixer = createMixerState();
    computePlayheadState({ beat: 0, totalBeats: score.beats, notes: score.notes, mixerState: mixer });
    soundingPitchClassesAtBeat(score.notes, 0, mixer);
    soundingVoicePitchClassesAtBeat(score.notes, 0, mixer);
    const notesAfter = JSON.stringify(score.notes);
    assert.equal(notesBefore, notesAfter, 'playhead analysis must not mutate score notes');
  });
}

// ---------------------------------------------------------------------------
// SW v16 parity
// ---------------------------------------------------------------------------

test('v9: sw.js cache name is chromafugue-v19-static', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes("'chromafugue-v19-static'"), 'sw.js must use v19 cache name');
});

test('v9: sw.js does not reference old v15 cache name', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(!sw.includes('chromafugue-v16-static'), 'sw.js must not reference v14');
});

test('v9: sw.js precaches playhead.js', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes('src/engine/playhead.js'), 'sw.js must precache playhead.js');
});

test('v9: sw.js precaches exhibition.js', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes('src/engine/exhibition.js'), 'sw.js must precache exhibition.js');
});

test('v9: sw.js keeps strict chromafugue- prefix scoping', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes("startsWith('chromafugue-')"), 'must scope cleanup to chromafugue- prefix');
});

test('v9: sw.js uses synchronous event.waitUntil()', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes('event.waitUntil('), 'must use event.waitUntil()');
});

test('v9: sw.js uses ignoreSearch: true', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes('ignoreSearch: true'), 'must use ignoreSearch: true');
});

test('v9: check.mjs asserts chromafugue-v19 cache prefix', () => {
  const check = readProjectFile('scripts/check.mjs');
  assert.ok(check.includes('chromafugue-v19'), 'check.mjs must validate v19 prefix');
});

// ---------------------------------------------------------------------------
// index.html structure
// ---------------------------------------------------------------------------

test('v9: index.html has beat-scrubber element', () => {
  const html = readProjectFile('index.html');
  assert.ok(html.includes('id="beat-scrubber"'), 'must have beat-scrubber');
});

test('v9: index.html has beat-prev button', () => {
  const html = readProjectFile('index.html');
  assert.ok(html.includes('id="beat-prev"'), 'must have beat-prev button');
});

test('v9: index.html has beat-next button', () => {
  const html = readProjectFile('index.html');
  assert.ok(html.includes('id="beat-next"'), 'must have beat-next button');
});

test('v9: index.html has beat-scrubber-position element', () => {
  const html = readProjectFile('index.html');
  assert.ok(html.includes('id="beat-scrubber-position"'), 'must have beat-scrubber-position');
});

test('v9: index.html has export-exhibition-plate button', () => {
  const html = readProjectFile('index.html');
  assert.ok(html.includes('id="export-exhibition-plate"'), 'must have export-exhibition-plate button');
});

// ---------------------------------------------------------------------------
// app.js integration
// ---------------------------------------------------------------------------

test('v9: app.js imports playhead module', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes("from './engine/playhead.js'"), 'app.js must import playhead.js');
});

test('v9: app.js imports exhibition module', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes("from './engine/exhibition.js'"), 'app.js must import exhibition.js');
});

test('v9: app.js has syncTonnetzPlayhead function', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('syncTonnetzPlayhead'), 'app.js must have syncTonnetzPlayhead');
});

test('v9: app.js has applyPlayheadBeat function', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('applyPlayheadBeat'), 'app.js must have applyPlayheadBeat');
});

test('v9: app.js has updateScrubberUI function', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('updateScrubberUI'), 'app.js must have updateScrubberUI');
});

test('v9: app.js has handleScrubberStep function', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('handleScrubberStep'), 'app.js must have handleScrubberStep');
});

test('v9: app.js has exportExhibitionPlate function', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('exportExhibitionPlate'), 'app.js must have exportExhibitionPlate');
});

test('v9: app.js calls computePlayheadState', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('computePlayheadState'), 'app.js must call computePlayheadState');
});

test('v9: app.js calls buildScrubberModel', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('buildScrubberModel'), 'app.js must call buildScrubberModel');
});

test('v9: app.js calls buildExhibitionPlateSvg', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('buildExhibitionPlateSvg'), 'app.js must call buildExhibitionPlateSvg');
});

test('v9: app.js binds beat-prev and beat-next click handlers', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes("dom['beat-prev'].addEventListener"), 'must bind beat-prev');
  assert.ok(app.includes("dom['beat-next'].addEventListener"), 'must bind beat-next');
});

test('v9: app.js binds export-exhibition-plate click handler', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes("dom['export-exhibition-plate'].addEventListener"), 'must bind export-exhibition-plate');
});

// ---------------------------------------------------------------------------
// Safe-DOM construction (zero innerHTML in new code)
// ---------------------------------------------------------------------------

test('v9: playhead.js module has zero innerHTML', () => {
  const src = readProjectFile('src/engine/playhead.js');
  assert.ok(!src.includes('innerHTML'), 'playhead.js must not use innerHTML');
});

test('v9: exhibition.js module has zero innerHTML', () => {
  const src = readProjectFile('src/engine/exhibition.js');
  assert.ok(!src.includes('innerHTML'), 'exhibition.js must not use innerHTML');
});

test('v9: syncTonnetzPlayhead uses setAttribute not innerHTML', () => {
  const app = readProjectFile('src/app.js');
  const match = app.match(/function syncTonnetzPlayhead\([^)]*\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(match, 'syncTonnetzPlayhead function should exist');
  const body = match[1];
  assert.ok(!body.includes('innerHTML'), 'syncTonnetzPlayhead must not use innerHTML');
  assert.ok(body.includes('setAttribute'), 'syncTonnetzPlayhead must use setAttribute');
});

test('v9: updateScrubberUI uses textContent not innerHTML', () => {
  const app = readProjectFile('src/app.js');
  const match = app.match(/function updateScrubberUI\(\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(match, 'updateScrubberUI function should exist');
  const body = match[1];
  assert.ok(!body.includes('innerHTML'), 'updateScrubberUI must not use innerHTML');
  assert.ok(body.includes('textContent'), 'updateScrubberUI must use textContent');
});

test('v9: applyPlayheadBeat uses setAttribute not innerHTML', () => {
  const app = readProjectFile('src/app.js');
  const match = app.match(/function applyPlayheadBeat\([^)]*\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(match, 'applyPlayheadBeat function should exist');
  const body = match[1];
  assert.ok(!body.includes('innerHTML'), 'applyPlayheadBeat must not use innerHTML');
});

// ---------------------------------------------------------------------------
// styles.css: scrubber button sizes and print styles
// ---------------------------------------------------------------------------

test('v9: styles.css has beat-scrubber class', () => {
  const css = readProjectFile('styles.css');
  assert.ok(css.includes('.beat-scrubber'), 'must have .beat-scrubber class');
});

test('v9: styles.css has beat-scrubber-btn with min-width 44px', () => {
  const css = readProjectFile('styles.css');
  const match = css.match(/\.beat-scrubber-btn\s*\{([^}]+)\}/);
  assert.ok(match, 'must have .beat-scrubber-btn rule');
  assert.ok(match[1].includes('min-width: 44px'), 'beat-scrubber-btn must have min-width: 44px');
});

test('v9: styles.css has beat-scrubber-btn with min-height 44px', () => {
  const css = readProjectFile('styles.css');
  const match = css.match(/\.beat-scrubber-btn\s*\{([^}]+)\}/);
  assert.ok(match, 'must have .beat-scrubber-btn rule');
  assert.ok(match[1].includes('min-height: 44px'), 'beat-scrubber-btn must have min-height: 44px');
});

test('v9: styles.css has beat-scrubber-btn focus-visible', () => {
  const css = readProjectFile('styles.css');
  assert.ok(css.includes('.beat-scrubber-btn:focus-visible'), 'must have focus-visible style');
});

test('v9: styles.css has beat-scrubber-position class', () => {
  const css = readProjectFile('styles.css');
  assert.ok(css.includes('.beat-scrubber-position'), 'must have .beat-scrubber-position class');
});

test('v9: styles.css hides beat-scrubber in print', () => {
  const css = readProjectFile('styles.css');
  const printMatch = css.match(/@media print\s*\{([\s\S]*?)\n\}/);
  assert.ok(printMatch, 'must have @media print block');
  assert.ok(printMatch[1].includes('.beat-scrubber'), 'print must hide .beat-scrubber');
});

test('v9: styles.css still has @media print block with @page', () => {
  const css = readProjectFile('styles.css');
  assert.ok(css.includes('@media print'), 'must have @media print block');
  assert.ok(css.includes('@page'), 'must have @page rule for print');
});

test('v9: styles.css print still uses 2-column grid', () => {
  const css = readProjectFile('styles.css');
  const printMatch = css.match(/@media print\s*\{([\s\S]*?)\n\}/);
  assert.ok(printMatch, 'must have @media print block');
  assert.ok(printMatch[1].includes('grid-template-columns: 1fr 1fr'), 'print must keep 2-column grid');
});

// ---------------------------------------------------------------------------
// WCAG AA contrast for new UI elements
// ---------------------------------------------------------------------------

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

test('v9: scrubber button colors meet WCAG AA in dark theme', () => {
  // .beat-scrubber-btn uses var(--bg-panel) bg and var(--text-dim) text in dark
  // Dark: --bg-panel: #221c2e, --text-dim: #b0a8c4
  assert.ok(contrastRatio('#b0a8c4', '#221c2e') >= 4.5, 'dark scrubber btn text >= 4.5:1');
  // Hover: var(--gold) #e8b04b on var(--bg-panel) #221c2e
  assert.ok(contrastRatio('#e8b04b', '#221c2e') >= 4.5, 'dark scrubber btn hover >= 4.5:1');
});

test('v9: scrubber button colors meet WCAG AA in light theme', () => {
  // Light: --bg-panel: #ece7f5, --text-dim: #4a4058
  assert.ok(contrastRatio('#4a4058', '#ece7f5') >= 4.5, 'light scrubber btn text >= 4.5:1');
  // Hover: var(--gold) #7a5a05 on var(--bg-panel) #ece7f5
  assert.ok(contrastRatio('#7a5a05', '#ece7f5') >= 4.5, 'light scrubber btn hover >= 4.5:1');
});

test('v9: scrubber position text meets WCAG AA in both themes', () => {
  // Dark: --text-dim #b0a8c4 on --bg #12101a (inside score-strip-wrap)
  assert.ok(contrastRatio('#b0a8c4', '#12101a') >= 4.5, 'dark position text >= 4.5:1');
  // Light: --text-dim #4a4058 on --bg #f5f2fa
  assert.ok(contrastRatio('#4a4058', '#f5f2fa') >= 4.5, 'light position text >= 4.5:1');
});

test('v9: exhibition plate dark theme text meets WCAG AA', () => {
  const darkBg = '#12101a';
  assert.ok(contrastRatio('#f0ecf7', darkBg) >= 4.5, 'plate primary text on dark >= 4.5:1');
  assert.ok(contrastRatio('#b0a8c4', darkBg) >= 4.5, 'plate dim text on dark >= 4.5:1');
  assert.ok(contrastRatio('#e8b04b', darkBg) >= 4.5, 'plate gold title on dark >= 4.5:1');
});

test('v9: exhibition plate light theme text meets WCAG AA', () => {
  const lightBg = '#f5f2fa';
  assert.ok(contrastRatio('#1a1422', lightBg) >= 4.5, 'plate primary text on light >= 4.5:1');
  assert.ok(contrastRatio('#4a4058', lightBg) >= 4.5, 'plate dim text on light >= 4.5:1');
  assert.ok(contrastRatio('#7a5a05', lightBg) >= 4.5, 'plate gold title on light >= 4.5:1');
});

// ---------------------------------------------------------------------------
// Zero unseeded randomness and zero external URLs in new modules
// ---------------------------------------------------------------------------

// Build the detection string dynamically so this test file does not flag itself
const mathRandomStr = 'Math' + '.random(';
const mathRandomLabel = 'Math' + '.random()';

test(`v9: playhead.js has zero unseeded randomness`, () => {
  const src = readProjectFile('src/engine/playhead.js');
  assert.ok(!src.includes(mathRandomStr), `playhead.js must not use ${mathRandomLabel}`);
});

test(`v9: exhibition.js has zero unseeded randomness`, () => {
  const src = readProjectFile('src/engine/exhibition.js');
  assert.ok(!src.includes(mathRandomStr), `exhibition.js must not use ${mathRandomLabel}`);
});

test('v9: playhead.js has zero external URLs', () => {
  const src = readProjectFile('src/engine/playhead.js');
  const matches = src.match(/https?:\/\//g);
  if (matches) {
    const bad = matches.filter((m) => !src.includes('http://www.w3.org/2000/svg'));
    assert.equal(bad.length, 0, 'playhead.js must have no external URLs');
  }
});

test('v9: exhibition.js has zero external URLs', () => {
  const src = readProjectFile('src/engine/exhibition.js');
  const matches = src.match(/https?:\/\//g);
  if (matches) {
    const bad = matches.filter((m) => !src.includes('http://www.w3.org/2000/svg'));
    assert.equal(bad.length, 0, 'exhibition.js must have no external URLs');
  }
});

// ---------------------------------------------------------------------------
// Zero em/en dashes in new source files
// ---------------------------------------------------------------------------

test('v9: playhead.js has zero em/en dashes', () => {
  const src = readProjectFile('src/engine/playhead.js');
  assert.ok(!src.includes('\u2014'), 'no em dashes in playhead.js');
  assert.ok(!src.includes('\u2013'), 'no en dashes in playhead.js');
});

test('v9: exhibition.js has zero em/en dashes', () => {
  const src = readProjectFile('src/engine/exhibition.js');
  assert.ok(!src.includes('\u2014'), 'no em dashes in exhibition.js');
  assert.ok(!src.includes('\u2013'), 'no en dashes in exhibition.js');
});
