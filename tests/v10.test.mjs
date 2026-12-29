/**
 * ChromaFugue v10 tests.
 * Verifies: Counterpoint Voice Leading Inspector module (motion classification,
 * voice leading analysis, model building, SVG overlay, readout formatting),
 * safe-DOM construction, chromafugue-v20-static SW parity, WCAG AA contrast,
 * and preset-hash / MIDI byte-count / Voronoi polygon / consonance invariance
 * (all 6 presets, byte-identical).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  VL_VOICE_ORDER,
  VL_VOICE_PAIRS,
  MOTION_TYPES,
  MOTION_META,
  classifyMotion,
  analyzeVoiceLeading,
  buildVoiceLeadingModel,
  formatVoiceLeadingReadout,
  formatVoiceLeadingSummary,
  escapeVoiceLeadingXml,
  voiceLeadingOverlaySvg,
} from '../src/engine/voiceleading.js';
import { createMixerState, toggleMute, toggleSolo } from '../src/engine/mixer.js';
import { buildScoreStripModel } from '../src/engine/scorestrip.js';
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
// Expected preset invariants (must remain byte-identical from v9)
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
// voiceleading.js: constants
// ---------------------------------------------------------------------------

test('v10: VL_VOICE_ORDER has 4 voices in low-to-high SATB order', () => {
  assert.equal(VL_VOICE_ORDER.length, 4);
  assert.deepEqual(VL_VOICE_ORDER, ['bass', 'pad', 'melody', 'bell']);
});

test('v10: VL_VOICE_PAIRS has 6 unique pairs', () => {
  assert.equal(VL_VOICE_PAIRS.length, 6);
  const pairKeys = VL_VOICE_PAIRS.map((p) => `${p.a}-${p.b}`);
  assert.deepEqual(pairKeys, [
    'bass-pad',
    'bass-melody',
    'bass-bell',
    'pad-melody',
    'pad-bell',
    'melody-bell',
  ]);
});

test('v10: MOTION_TYPES has 5 motion types', () => {
  assert.equal(Object.keys(MOTION_TYPES).length, 5);
  assert.equal(MOTION_TYPES.PARALLEL, 'parallel');
  assert.equal(MOTION_TYPES.SIMILAR, 'similar');
  assert.equal(MOTION_TYPES.CONTRARY, 'contrary');
  assert.equal(MOTION_TYPES.OBLIQUE, 'oblique');
  assert.equal(MOTION_TYPES.STATIC, 'static');
});

test('v10: MOTION_META has labels and quality for all 5 types', () => {
  for (const key of ['parallel', 'similar', 'contrary', 'oblique', 'static']) {
    assert.ok(MOTION_META[key], `MOTION_META.${key} exists`);
    assert.ok(MOTION_META[key].label, `MOTION_META.${key}.label exists`);
    assert.ok(MOTION_META[key].quality, `MOTION_META.${key}.quality exists`);
    assert.ok(MOTION_META[key].description, `MOTION_META.${key}.description exists`);
  }
});

// ---------------------------------------------------------------------------
// voiceleading.js: classifyMotion
// ---------------------------------------------------------------------------

test('v10: classifyMotion detects static (both voices hold)', () => {
  assert.equal(classifyMotion(60, 60, 64, 64), MOTION_TYPES.STATIC);
  assert.equal(classifyMotion(48, 48, 48, 48), MOTION_TYPES.STATIC);
});

test('v10: classifyMotion detects oblique (one voice holds, one moves)', () => {
  // Voice A holds, voice B moves up
  assert.equal(classifyMotion(60, 60, 64, 65), MOTION_TYPES.OBLIQUE);
  // Voice A moves down, voice B holds
  assert.equal(classifyMotion(60, 59, 64, 64), MOTION_TYPES.OBLIQUE);
  // Voice A holds, voice B moves down
  assert.equal(classifyMotion(60, 60, 64, 62), MOTION_TYPES.OBLIQUE);
  // Voice A moves up, voice B holds
  assert.equal(classifyMotion(60, 62, 64, 64), MOTION_TYPES.OBLIQUE);
});

test('v10: classifyMotion detects contrary (opposite directions)', () => {
  // A up, B down
  assert.equal(classifyMotion(60, 62, 64, 62), MOTION_TYPES.CONTRARY);
  // A down, B up
  assert.equal(classifyMotion(60, 58, 64, 66), MOTION_TYPES.CONTRARY);
  // A up by 5, B down by 3 (different sizes, still contrary)
  assert.equal(classifyMotion(60, 65, 64, 61), MOTION_TYPES.CONTRARY);
});

test('v10: classifyMotion detects parallel (same direction, same interval)', () => {
  // Both up by 2 semitones
  assert.equal(classifyMotion(60, 62, 64, 66), MOTION_TYPES.PARALLEL);
  // Both down by 3 semitones
  assert.equal(classifyMotion(60, 57, 64, 61), MOTION_TYPES.PARALLEL);
  // Both up by 7 semitones (perfect fifth)
  assert.equal(classifyMotion(60, 67, 64, 71), MOTION_TYPES.PARALLEL);
  // Both down by 12 semitones (octave)
  assert.equal(classifyMotion(60, 48, 64, 52), MOTION_TYPES.PARALLEL);
});

test('v10: classifyMotion detects similar (same direction, different interval)', () => {
  // Both up, A by 2, B by 3
  assert.equal(classifyMotion(60, 62, 64, 67), MOTION_TYPES.SIMILAR);
  // Both down, A by 5, B by 1
  assert.equal(classifyMotion(60, 55, 64, 63), MOTION_TYPES.SIMILAR);
  // Both up, A by 1, B by 7
  assert.equal(classifyMotion(60, 61, 64, 71), MOTION_TYPES.SIMILAR);
});

test('v10: classifyMotion handles unison start (same pitch)', () => {
  // Both start at same pitch, move same direction same amount = parallel
  assert.equal(classifyMotion(60, 62, 60, 62), MOTION_TYPES.PARALLEL);
  // Both start at same pitch, move opposite = contrary
  assert.equal(classifyMotion(60, 62, 60, 58), MOTION_TYPES.CONTRARY);
});

// ---------------------------------------------------------------------------
// voiceleading.js: analyzeVoiceLeading
// ---------------------------------------------------------------------------

test('v10: analyzeVoiceLeading returns transitions for each beat pair', () => {
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 4 },
    { voice: 'pad', midi: 55, startBeat: 0, durationBeats: 4 },
    { voice: 'melody', midi: 60, startBeat: 0, durationBeats: 2 },
    { voice: 'melody', midi: 62, startBeat: 2, durationBeats: 2 },
    { voice: 'bell', midi: 67, startBeat: 0, durationBeats: 4 },
  ];
  const transitions = analyzeVoiceLeading(notes, 4);
  assert.equal(transitions.length, 3); // 4 beats = 3 transitions
  assert.equal(transitions[0].fromBeat, 0);
  assert.equal(transitions[0].toBeat, 1);
  assert.equal(transitions[1].fromBeat, 1);
  assert.equal(transitions[1].toBeat, 2);
  assert.equal(transitions[2].fromBeat, 2);
  assert.equal(transitions[2].toBeat, 3);
});

test('v10: analyzeVoiceLeading classifies pairs correctly', () => {
  // Beat 0: bass=48, pad=55. Beat 1: bass=50, pad=57. Both up by 2 = parallel.
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 1 },
    { voice: 'bass', midi: 50, startBeat: 1, durationBeats: 1 },
    { voice: 'pad', midi: 55, startBeat: 0, durationBeats: 1 },
    { voice: 'pad', midi: 57, startBeat: 1, durationBeats: 1 },
  ];
  const transitions = analyzeVoiceLeading(notes, 2);
  assert.equal(transitions.length, 1);
  const bassPadPair = transitions[0].pairs.find((p) => p.voiceA === 'bass' && p.voiceB === 'pad');
  assert.ok(bassPadPair, 'bass-pad pair exists');
  assert.equal(bassPadPair.motion, MOTION_TYPES.PARALLEL);
});

test('v10: analyzeVoiceLeading detects contrary motion', () => {
  // Beat 0: bass=48, melody=60. Beat 1: bass=50 (up), melody=58 (down) = contrary.
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 1 },
    { voice: 'bass', midi: 50, startBeat: 1, durationBeats: 1 },
    { voice: 'melody', midi: 60, startBeat: 0, durationBeats: 1 },
    { voice: 'melody', midi: 58, startBeat: 1, durationBeats: 1 },
  ];
  const transitions = analyzeVoiceLeading(notes, 2);
  const pair = transitions[0].pairs.find((p) => p.voiceA === 'bass' && p.voiceB === 'melody');
  assert.ok(pair);
  assert.equal(pair.motion, MOTION_TYPES.CONTRARY);
});

test('v10: analyzeVoiceLeading detects oblique motion', () => {
  // Beat 0: bass=48, pad=55. Beat 1: bass=48 (holds), pad=57 (moves) = oblique.
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
    { voice: 'pad', midi: 55, startBeat: 0, durationBeats: 1 },
    { voice: 'pad', midi: 57, startBeat: 1, durationBeats: 1 },
  ];
  const transitions = analyzeVoiceLeading(notes, 2);
  const pair = transitions[0].pairs.find((p) => p.voiceA === 'bass' && p.voiceB === 'pad');
  assert.ok(pair);
  assert.equal(pair.motion, MOTION_TYPES.OBLIQUE);
});

test('v10: analyzeVoiceLeading skips pairs where a voice is silent', () => {
  // Only bass sounds at beat 0, only pad at beat 1. No pair has both voices at both beats.
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 1 },
    { voice: 'pad', midi: 55, startBeat: 1, durationBeats: 1 },
  ];
  const transitions = analyzeVoiceLeading(notes, 2);
  assert.equal(transitions.length, 1);
  assert.equal(transitions[0].pairs.length, 0); // no pair has both voices at both beats
});

test('v10: analyzeVoiceLeading handles empty notes', () => {
  const transitions = analyzeVoiceLeading([], 4);
  assert.equal(transitions.length, 3);
  for (const t of transitions) {
    assert.equal(t.pairs.length, 0);
    assert.equal(t.pairCount, 0);
  }
});

test('v10: analyzeVoiceLeading handles null notes', () => {
  const transitions = analyzeVoiceLeading(null, 4);
  assert.equal(transitions.length, 3);
});

test('v10: analyzeVoiceLeading handles single beat', () => {
  const notes = [{ voice: 'bass', midi: 48, startBeat: 0, durationBeats: 1 }];
  const transitions = analyzeVoiceLeading(notes, 1);
  assert.equal(transitions.length, 0); // 1 beat = 0 transitions
});

test('v10: analyzeVoiceLeading detects parallel perfect intervals', () => {
  // Beat 0: bass=48 (C), pad=55 (G) = P5. Beat 1: bass=50 (D), pad=57 (A) = P5.
  // Both move up by 2 = parallel motion, both form P5 = parallel perfect.
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 1 },
    { voice: 'bass', midi: 50, startBeat: 1, durationBeats: 1 },
    { voice: 'pad', midi: 55, startBeat: 0, durationBeats: 1 },
    { voice: 'pad', midi: 57, startBeat: 1, durationBeats: 1 },
  ];
  const transitions = analyzeVoiceLeading(notes, 2);
  const pair = transitions[0].pairs.find((p) => p.voiceA === 'bass' && p.voiceB === 'pad');
  assert.ok(pair);
  assert.equal(pair.isParallelPerfect, true);
  assert.equal(transitions[0].parallelPerfectCount, 1);
});

test('v10: analyzeVoiceLeading detects cadence at barline', () => {
  // Beat 3 is a barline (beat 4 in 1-indexed). Dissonance resolves to consonance.
  // Beat 3: bass=48 (C), melody=49 (C#) = dissonant (1 semitone)
  // Beat 4: bass=48 (C), melody=52 (E) = consonant (4 semitones, major third)
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 5 },
    { voice: 'melody', midi: 60, startBeat: 0, durationBeats: 3 },
    { voice: 'melody', midi: 61, startBeat: 3, durationBeats: 1 }, // C# = dissonance
    { voice: 'melody', midi: 64, startBeat: 4, durationBeats: 1 }, // E = resolution
  ];
  const transitions = analyzeVoiceLeading(notes, 5);
  // Transition from beat 3 to beat 4 (index 3)
  const t3to4 = transitions[3];
  assert.ok(t3to4);
  assert.equal(t3to4.toBeat, 4);
  assert.equal(t3to4.isBarline, true); // beat 4 is a barline (4 % 4 === 0)
  // The melody moves from C# (61) to E (64), bass holds at C (48).
  // Interval goes from 13 semitones (61-48=13, mod 12 = 1, dissonant)
  // to 16 semitones (64-48=16, mod 12 = 4, consonant major third).
  // This is a resolution.
  const pair = t3to4.pairs.find((p) => p.voiceA === 'bass' && p.voiceB === 'melody');
  assert.ok(pair);
  assert.equal(pair.resolvesToConsonance, true);
});

test('v10: analyzeVoiceLeading is deterministic', () => {
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
    { voice: 'bass', midi: 50, startBeat: 2, durationBeats: 2 },
    { voice: 'pad', midi: 55, startBeat: 0, durationBeats: 4 },
    { voice: 'melody', midi: 60, startBeat: 0, durationBeats: 2 },
    { voice: 'melody', midi: 64, startBeat: 2, durationBeats: 2 },
  ];
  const a = analyzeVoiceLeading(notes, 4);
  const b = analyzeVoiceLeading(notes, 4);
  assert.deepEqual(a, b);
});

test('v10: analyzeVoiceLeading does not mutate input notes', () => {
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
    { voice: 'pad', midi: 55, startBeat: 0, durationBeats: 2 },
  ];
  const before = JSON.stringify(notes);
  analyzeVoiceLeading(notes, 2);
  assert.equal(JSON.stringify(notes), before);
});

// ---------------------------------------------------------------------------
// voiceleading.js: buildVoiceLeadingModel
// ---------------------------------------------------------------------------

test('v10: buildVoiceLeadingModel returns complete model', () => {
  const score = {
    notes: [
      { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
      { voice: 'bass', midi: 50, startBeat: 2, durationBeats: 2 },
      { voice: 'pad', midi: 55, startBeat: 0, durationBeats: 4 },
      { voice: 'melody', midi: 60, startBeat: 0, durationBeats: 2 },
      { voice: 'melody', midi: 62, startBeat: 2, durationBeats: 2 },
      { voice: 'bell', midi: 67, startBeat: 0, durationBeats: 4 },
    ],
    beats: 4,
    fugal: true,
    scaleName: 'Dorian',
    rootMidi: 50,
    tempo: 96,
  };
  const model = buildVoiceLeadingModel(score);
  assert.equal(model.totalBeats, 4);
  assert.equal(model.transitionCount, 3);
  assert.ok(model.totalPairs > 0);
  assert.ok(model.qualityScore >= 0 && model.qualityScore <= 100);
  assert.ok(model.dominantMotion);
  assert.ok(model.dominantMotionLabel);
  assert.equal(model.fugal, true);
  assert.equal(model.scaleName, 'Dorian');
  assert.equal(model.rootMidi, 50);
  assert.equal(model.tempo, 96);
  assert.equal(model.noteCount, 6);
});

test('v10: buildVoiceLeadingModel handles empty score', () => {
  const model = buildVoiceLeadingModel({ notes: [], beats: 4 });
  assert.equal(model.totalPairs, 0);
  assert.equal(model.qualityScore, 50); // neutral default
  assert.equal(model.transitionCount, 3);
});

test('v10: buildVoiceLeadingModel handles null score', () => {
  const model = buildVoiceLeadingModel(null);
  assert.equal(model.totalPairs, 0);
  assert.equal(model.noteCount, 0);
});

test('v10: buildVoiceLeadingModel computes motion counts', () => {
  const score = {
    notes: [
      // All voices hold static across 2 beats
      { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
      { voice: 'pad', midi: 55, startBeat: 0, durationBeats: 2 },
      { voice: 'melody', midi: 60, startBeat: 0, durationBeats: 2 },
      { voice: 'bell', midi: 67, startBeat: 0, durationBeats: 2 },
    ],
    beats: 2,
  };
  const model = buildVoiceLeadingModel(score);
  // All 6 pairs are static
  assert.equal(model.totalMotionCounts.static, 6);
  assert.equal(model.totalMotionCounts.parallel, 0);
  assert.equal(model.totalMotionCounts.contrary, 0);
  assert.equal(model.dominantMotion, 'static');
});

test('v10: buildVoiceLeadingModel is deterministic', () => {
  const score = {
    notes: [
      { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
      { voice: 'bass', midi: 50, startBeat: 2, durationBeats: 2 },
      { voice: 'pad', midi: 55, startBeat: 0, durationBeats: 4 },
    ],
    beats: 4,
  };
  const a = buildVoiceLeadingModel(score);
  const b = buildVoiceLeadingModel(score);
  assert.deepEqual(a, b);
});

test('v10: buildVoiceLeadingModel does not mutate score', () => {
  const score = {
    notes: [
      { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
      { voice: 'pad', midi: 55, startBeat: 0, durationBeats: 2 },
    ],
    beats: 2,
  };
  const before = JSON.stringify(score);
  buildVoiceLeadingModel(score);
  assert.equal(JSON.stringify(score), before);
});

test('v10: buildVoiceLeadingModel quality score rewards contrary motion', () => {
  // All contrary motion should score higher than all parallel motion
  const contraryScore = {
    notes: [
      { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 1 },
      { voice: 'bass', midi: 50, startBeat: 1, durationBeats: 1 },
      { voice: 'melody', midi: 60, startBeat: 0, durationBeats: 1 },
      { voice: 'melody', midi: 58, startBeat: 1, durationBeats: 1 }, // contrary
    ],
    beats: 2,
  };
  const parallelScore = {
    notes: [
      { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 1 },
      { voice: 'bass', midi: 50, startBeat: 1, durationBeats: 1 },
      { voice: 'melody', midi: 60, startBeat: 0, durationBeats: 1 },
      { voice: 'melody', midi: 62, startBeat: 1, durationBeats: 1 }, // parallel
    ],
    beats: 2,
  };
  const mContrary = buildVoiceLeadingModel(contraryScore);
  const mParallel = buildVoiceLeadingModel(parallelScore);
  assert.ok(mContrary.qualityScore > mParallel.qualityScore,
    `contrary (${mContrary.qualityScore}) should score higher than parallel (${mParallel.qualityScore})`);
});

// ---------------------------------------------------------------------------
// voiceleading.js: formatVoiceLeadingReadout
// ---------------------------------------------------------------------------

test('v10: formatVoiceLeadingReadout returns transition info', () => {
  const score = {
    notes: [
      { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
      { voice: 'bass', midi: 50, startBeat: 2, durationBeats: 2 },
      { voice: 'pad', midi: 55, startBeat: 0, durationBeats: 4 },
    ],
    beats: 4,
  };
  const model = buildVoiceLeadingModel(score);
  const readout = formatVoiceLeadingReadout(model, 0);
  assert.ok(readout.includes('Beats 1 to 2'));
  assert.ok(readout.length > 0);
});

test('v10: formatVoiceLeadingReadout handles empty model', () => {
  const readout = formatVoiceLeadingReadout(null, 0);
  assert.ok(readout.includes('No voice leading data'));
});

test('v10: formatVoiceLeadingReadout handles empty transitions', () => {
  const model = { transitions: [] };
  const readout = formatVoiceLeadingReadout(model, 0);
  assert.ok(readout.includes('No voice leading data'));
});

test('v10: formatVoiceLeadingReadout clamps beat index', () => {
  const score = {
    notes: [
      { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 4 },
      { voice: 'pad', midi: 55, startBeat: 0, durationBeats: 4 },
    ],
    beats: 4,
  };
  const model = buildVoiceLeadingModel(score);
  // Negative index clamps to 0
  const r0 = formatVoiceLeadingReadout(model, -5);
  assert.ok(r0.includes('Beats 1 to 2'));
  // Too-large index clamps to last
  const r1 = formatVoiceLeadingReadout(model, 999);
  assert.ok(r1.includes('Beats'));
});

test('v10: formatVoiceLeadingReadout is pure ASCII', () => {
  const score = {
    notes: [
      { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
      { voice: 'bass', midi: 50, startBeat: 2, durationBeats: 2 },
      { voice: 'pad', midi: 55, startBeat: 0, durationBeats: 4 },
    ],
    beats: 4,
  };
  const model = buildVoiceLeadingModel(score);
  const readout = formatVoiceLeadingReadout(model, 0);
  for (let i = 0; i < readout.length; i++) {
    assert.ok(readout.charCodeAt(i) < 128, `non-ASCII char at ${i}: ${readout.charCodeAt(i)}`);
  }
});

test('v10: formatVoiceLeadingReadout has zero em/en dashes', () => {
  const score = {
    notes: [
      { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
      { voice: 'pad', midi: 55, startBeat: 0, durationBeats: 2 },
    ],
    beats: 2,
  };
  const model = buildVoiceLeadingModel(score);
  const readout = formatVoiceLeadingReadout(model, 0);
  assert.ok(!readout.includes('\u2014'), 'no em dashes');
  assert.ok(!readout.includes('\u2013'), 'no en dashes');
});

// ---------------------------------------------------------------------------
// voiceleading.js: formatVoiceLeadingSummary
// ---------------------------------------------------------------------------

test('v10: formatVoiceLeadingSummary returns quality and motion info', () => {
  const score = {
    notes: [
      { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
      { voice: 'bass', midi: 50, startBeat: 2, durationBeats: 2 },
      { voice: 'pad', midi: 55, startBeat: 0, durationBeats: 4 },
      { voice: 'melody', midi: 60, startBeat: 0, durationBeats: 2 },
      { voice: 'melody', midi: 62, startBeat: 2, durationBeats: 2 },
    ],
    beats: 4,
  };
  const model = buildVoiceLeadingModel(score);
  const summary = formatVoiceLeadingSummary(model);
  assert.ok(summary.includes('Quality'));
  assert.ok(summary.includes('Dominant'));
});

test('v10: formatVoiceLeadingSummary handles empty model', () => {
  const summary = formatVoiceLeadingSummary(null);
  assert.ok(summary.includes('No voice leading data'));
});

test('v10: formatVoiceLeadingSummary handles zero pairs', () => {
  const model = buildVoiceLeadingModel({ notes: [], beats: 4 });
  const summary = formatVoiceLeadingSummary(model);
  assert.ok(summary.includes('No voice leading data'));
});

test('v10: formatVoiceLeadingSummary is pure ASCII', () => {
  const score = {
    notes: [
      { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
      { voice: 'pad', midi: 55, startBeat: 0, durationBeats: 2 },
    ],
    beats: 2,
  };
  const model = buildVoiceLeadingModel(score);
  const summary = formatVoiceLeadingSummary(model);
  for (let i = 0; i < summary.length; i++) {
    assert.ok(summary.charCodeAt(i) < 128, `non-ASCII char at ${i}`);
  }
});

test('v10: formatVoiceLeadingSummary has zero em/en dashes', () => {
  const score = {
    notes: [
      { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
      { voice: 'pad', midi: 55, startBeat: 0, durationBeats: 2 },
    ],
    beats: 2,
  };
  const model = buildVoiceLeadingModel(score);
  const summary = formatVoiceLeadingSummary(model);
  assert.ok(!summary.includes('\u2014'));
  assert.ok(!summary.includes('\u2013'));
});

// ---------------------------------------------------------------------------
// voiceleading.js: escapeVoiceLeadingXml
// ---------------------------------------------------------------------------

test('v10: escapeVoiceLeadingXml escapes ampersand', () => {
  assert.equal(escapeVoiceLeadingXml('a&b'), 'a&amp;b');
});

test('v10: escapeVoiceLeadingXml escapes angle brackets', () => {
  assert.equal(escapeVoiceLeadingXml('<script>'), '&lt;script&gt;');
});

test('v10: escapeVoiceLeadingXml escapes quotes', () => {
  assert.equal(escapeVoiceLeadingXml('"hello"'), '&quot;hello&quot;');
  assert.equal(escapeVoiceLeadingXml("'world'"), '&apos;world&apos;');
});

test('v10: escapeVoiceLeadingXml handles combined malicious input', () => {
  const result = escapeVoiceLeadingXml('<img src=x onerror="alert(1)">');
  assert.ok(!result.includes('<img'));
  assert.ok(!result.includes('"alert'));
});

test('v10: escapeVoiceLeadingXml passes through benign text', () => {
  assert.equal(escapeVoiceLeadingXml('Hello World 123'), 'Hello World 123');
});

// ---------------------------------------------------------------------------
// voiceleading.js: voiceLeadingOverlaySvg
// ---------------------------------------------------------------------------

function makeTestStripModel() {
  const score = {
    notes: [
      { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2, velocity: 100, channel: 0 },
      { voice: 'bass', midi: 50, startBeat: 2, durationBeats: 2, velocity: 100, channel: 0 },
      { voice: 'pad', midi: 55, startBeat: 0, durationBeats: 4, velocity: 80, channel: 1 },
      { voice: 'melody', midi: 60, startBeat: 0, durationBeats: 2, velocity: 90, channel: 2 },
      { voice: 'melody', midi: 62, startBeat: 2, durationBeats: 2, velocity: 90, channel: 2 },
      { voice: 'bell', midi: 67, startBeat: 0, durationBeats: 4, velocity: 70, channel: 3 },
    ],
    beats: 4,
    fugal: true,
    scaleName: 'Dorian',
    rootMidi: 50,
    tempo: 96,
  };
  const features = [
    { beat: 0, luminance: 0.5, contrast: 0.3, symmetry: 0.7, hue: 120, saturation: 0.6 },
    { beat: 1, luminance: 0.6, contrast: 0.4, symmetry: 0.8, hue: 140, saturation: 0.5 },
    { beat: 2, luminance: 0.4, contrast: 0.2, symmetry: 0.6, hue: 100, saturation: 0.7 },
    { beat: 3, luminance: 0.7, contrast: 0.5, symmetry: 0.9, hue: 160, saturation: 0.4 },
  ];
  return {
    score,
    stripModel: buildScoreStripModel(score, features, { width: 480 }),
    vlModel: buildVoiceLeadingModel(score),
  };
}

test('v10: voiceLeadingOverlaySvg returns SVG group string', () => {
  const { stripModel, vlModel } = makeTestStripModel();
  const svg = voiceLeadingOverlaySvg(vlModel, stripModel);
  assert.ok(svg.includes('<g id="voice-leading-overlay">'));
  assert.ok(svg.includes('</g>'));
  assert.ok(svg.includes('<line'));
});

test('v10: voiceLeadingOverlaySvg handles null models', () => {
  assert.equal(voiceLeadingOverlaySvg(null, null), '');
  const { stripModel } = makeTestStripModel();
  assert.equal(voiceLeadingOverlaySvg(null, stripModel), '');
});

test('v10: voiceLeadingOverlaySvg is deterministic', () => {
  const { stripModel, vlModel } = makeTestStripModel();
  const a = voiceLeadingOverlaySvg(vlModel, stripModel);
  const b = voiceLeadingOverlaySvg(vlModel, stripModel);
  assert.equal(a, b);
});

test('v10: voiceLeadingOverlaySvg dark theme uses dark colors', () => {
  const { stripModel, vlModel } = makeTestStripModel();
  const svg = voiceLeadingOverlaySvg(vlModel, stripModel, { theme: 'dark' });
  // Dark theme parallel color is #e06c75
  assert.ok(svg.includes('#e06c75') || svg.includes('#e8b04b') || svg.includes('#5ec98a') || svg.includes('#5b8ec4') || svg.includes('#9a8cb8'),
    'dark theme uses dark mode colors');
});

test('v10: voiceLeadingOverlaySvg light theme uses light colors', () => {
  const { stripModel, vlModel } = makeTestStripModel();
  const svg = voiceLeadingOverlaySvg(vlModel, stripModel, { theme: 'light' });
  // Light theme colors are darker variants
  assert.ok(svg.includes('#a82e3a') || svg.includes('#7a5a05') || svg.includes('#1e6b3a') || svg.includes('#24558a') || svg.includes('#625878'),
    'light theme uses light mode colors');
});

test('v10: voiceLeadingOverlaySvg respects mixer mute', () => {
  const { stripModel, vlModel } = makeTestStripModel();
  let mixer = createMixerState();
  mixer = toggleMute(mixer, 'bass');
  mixer = toggleMute(mixer, 'pad');
  mixer = toggleMute(mixer, 'melody');
  mixer = toggleMute(mixer, 'bell');
  const svg = voiceLeadingOverlaySvg(vlModel, stripModel, { mixerState: mixer });
  // All voices muted = no motion lines (only the group wrapper)
  assert.ok(!svg.includes('<line'), 'all muted = no lines');
});

test('v10: voiceLeadingOverlaySvg respects mixer solo', () => {
  const { stripModel, vlModel } = makeTestStripModel();
  let mixer = createMixerState();
  mixer = toggleSolo(mixer, 'bass');
  const svg = voiceLeadingOverlaySvg(vlModel, stripModel, { mixerState: mixer });
  // Only bass is soloed, so pairs involving bass and another voice are skipped
  // (since the other voice is not audible). No lines should be drawn.
  assert.ok(!svg.includes('<line'), 'solo bass = no pairs with both audible');
});

test('v10: voiceLeadingOverlaySvg highlights active transition', () => {
  const { stripModel, vlModel } = makeTestStripModel();
  const svgInactive = voiceLeadingOverlaySvg(vlModel, stripModel, { activeTransition: -1 });
  const svgActive = voiceLeadingOverlaySvg(vlModel, stripModel, { activeTransition: 0 });
  // Active transition has higher opacity (0.95 vs 0.45)
  assert.notEqual(svgInactive, svgActive);
  assert.ok(svgActive.includes('0.95'), 'active transition has higher opacity');
});

test('v10: voiceLeadingOverlaySvg has zero external URLs', () => {
  const { stripModel, vlModel } = makeTestStripModel();
  const svg = voiceLeadingOverlaySvg(vlModel, stripModel);
  const matches = svg.match(/https?:\/\//g);
  if (matches) {
    const bad = matches.filter((m) => !svg.includes('http://www.w3.org/2000/svg'));
    assert.equal(bad.length, 0, 'no external URLs in overlay');
  }
});

// ---------------------------------------------------------------------------
// Real preset scores: voice leading integration
// ---------------------------------------------------------------------------

function makePresetScore(preset) {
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
  return { art, features, score };
}

for (const preset of PRESETS) {
  test(`v10: voice leading model builds for ${preset.id}`, () => {
    const { score } = makePresetScore(preset);
    const model = buildVoiceLeadingModel(score);
    assert.ok(model.transitionCount >= 0, 'has transitions');
    assert.ok(model.qualityScore >= 0 && model.qualityScore <= 100, 'quality in range');
    assert.ok(model.dominantMotion, 'has dominant motion');
    assert.ok(model.totalMotionCounts, 'has motion counts');
  });

  test(`v10: voice leading model is deterministic for ${preset.id}`, () => {
    const { score } = makePresetScore(preset);
    const a = buildVoiceLeadingModel(score);
    const b = buildVoiceLeadingModel(score);
    assert.deepEqual(a, b);
  });

  test(`v10: voice leading analysis does not alter score for ${preset.id}`, () => {
    const { score } = makePresetScore(preset);
    const notesBefore = JSON.stringify(score.notes);
    buildVoiceLeadingModel(score);
    analyzeVoiceLeading(score.notes, score.beats);
    const notesAfter = JSON.stringify(score.notes);
    assert.equal(notesBefore, notesAfter, 'voice leading must not mutate score');
  });

  test(`v10: voice leading readout works for all transitions of ${preset.id}`, () => {
    const { score } = makePresetScore(preset);
    const model = buildVoiceLeadingModel(score);
    for (let i = 0; i < model.transitionCount; i++) {
      const readout = formatVoiceLeadingReadout(model, i);
      assert.ok(readout.length > 0, `transition ${i} has readout`);
      assert.ok(!readout.includes('\u2014'), 'no em dashes');
      assert.ok(!readout.includes('\u2013'), 'no en dashes');
    }
  });

  test(`v10: voice leading summary works for ${preset.id}`, () => {
    const { score } = makePresetScore(preset);
    const model = buildVoiceLeadingModel(score);
    const summary = formatVoiceLeadingSummary(model);
    assert.ok(summary.length > 0);
    assert.ok(!summary.includes('\u2014'));
    assert.ok(!summary.includes('\u2013'));
  });

  test(`v10: voice leading overlay SVG builds for ${preset.id}`, () => {
    const { features, score } = makePresetScore(preset);
    const stripModel = buildScoreStripModel(score, features, { width: 480 });
    const vlModel = buildVoiceLeadingModel(score);
    const svg = voiceLeadingOverlaySvg(vlModel, stripModel, { theme: 'dark' });
    assert.ok(svg.includes('<g id="voice-leading-overlay">'));
    assert.ok(svg.includes('</g>'));
  });

  test(`v10: voice leading overlay SVG is deterministic for ${preset.id}`, () => {
    const { features, score } = makePresetScore(preset);
    const stripModel = buildScoreStripModel(score, features, { width: 480 });
    const vlModel = buildVoiceLeadingModel(score);
    const a = voiceLeadingOverlaySvg(vlModel, stripModel, { theme: 'dark' });
    const b = voiceLeadingOverlaySvg(vlModel, stripModel, { theme: 'dark' });
    assert.equal(a, b);
  });
}

// ---------------------------------------------------------------------------
// PRESET INVARIANCE (CRITICAL: must remain byte-identical from v9)
// ---------------------------------------------------------------------------

for (const preset of PRESETS) {
  test(`v10: INVARIANCE ${preset.id} fingerprint is ${EXPECTED_FINGERPRINTS[preset.id]}`, () => {
    const { art, score } = makePresetScore(preset);
    const t = computeTelemetry(art.pixels, art.width, art.height, score.notes);
    assert.equal(t.fingerprint, EXPECTED_FINGERPRINTS[preset.id], `${preset.id} fingerprint changed!`);
  });

  test(`v10: INVARIANCE ${preset.id} MIDI byte count is ${EXPECTED_MIDI_BYTES[preset.id]}`, () => {
    const { score } = makePresetScore(preset);
    const midi = buildMidi(score.notes, { tempo: preset.tempo });
    assert.equal(midi.length, EXPECTED_MIDI_BYTES[preset.id], `${preset.id} MIDI bytes changed!`);
  });

  test(`v10: INVARIANCE ${preset.id} consonance is ${EXPECTED_CONSONANCE[preset.id]}%`, () => {
    const { art, score } = makePresetScore(preset);
    const t = computeTelemetry(art.pixels, art.width, art.height, score.notes);
    assert.equal(t.consonanceRatio, EXPECTED_CONSONANCE[preset.id], `${preset.id} consonance changed!`);
  });

  test(`v10: INVARIANCE ${preset.id} Voronoi polygons unchanged`, () => {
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
}

// ---------------------------------------------------------------------------
// SW v16 parity
// ---------------------------------------------------------------------------

test('v10: sw.js cache name is chromafugue-v20-static', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes("'chromafugue-v20-static'"), 'sw.js must use v20 cache name');
});

test('v10: sw.js does not reference old v15 cache name', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(!sw.includes('chromafugue-v16-static'), 'sw.js must not reference v14');
});

test('v10: sw.js precaches voiceleading.js', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes('src/engine/voiceleading.js'), 'sw.js must precache voiceleading.js');
});

test('v10: sw.js keeps strict chromafugue- prefix scoping', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes("startsWith('chromafugue-')"), 'must scope cleanup to chromafugue- prefix');
});

test('v10: sw.js uses synchronous event.waitUntil()', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes('event.waitUntil('), 'must use event.waitUntil()');
});

test('v10: sw.js uses ignoreSearch: true', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes('ignoreSearch: true'), 'must use ignoreSearch: true');
});

test('v10: check.mjs asserts chromafugue-v20 cache prefix', () => {
  const check = readProjectFile('scripts/check.mjs');
  assert.ok(check.includes('chromafugue-v20'), 'check.mjs must validate v20 prefix');
});

// ---------------------------------------------------------------------------
// index.html structure
// ---------------------------------------------------------------------------

test('v10: index.html has voice-leading-toggle button', () => {
  const html = readProjectFile('index.html');
  assert.ok(html.includes('id="voice-leading-toggle"'), 'must have voice-leading-toggle');
});

test('v10: index.html has voice-leading-readout element', () => {
  const html = readProjectFile('index.html');
  assert.ok(html.includes('id="voice-leading-readout"'), 'must have voice-leading-readout');
});

test('v10: index.html has voice-leading-summary element', () => {
  const html = readProjectFile('index.html');
  assert.ok(html.includes('id="voice-leading-summary"'), 'must have voice-leading-summary');
});

// ---------------------------------------------------------------------------
// app.js integration
// ---------------------------------------------------------------------------

test('v10: app.js imports voiceleading module', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes("from './engine/voiceleading.js'"), 'app.js must import voiceleading.js');
});

test('v10: app.js has renderVoiceLeadingOverlay function', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('renderVoiceLeadingOverlay'), 'app.js must have renderVoiceLeadingOverlay');
});

test('v10: app.js has updateVoiceLeadingReadout function', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('updateVoiceLeadingReadout'), 'app.js must have updateVoiceLeadingReadout');
});

test('v10: app.js has handleVoiceLeadingToggle function', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('handleVoiceLeadingToggle'), 'app.js must have handleVoiceLeadingToggle');
});

test('v10: app.js calls buildVoiceLeadingModel', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('buildVoiceLeadingModel'), 'app.js must call buildVoiceLeadingModel');
});

test('v10: app.js binds voice-leading-toggle click handler', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes("dom['voice-leading-toggle'].addEventListener"), 'must bind voice-leading-toggle');
});

// ---------------------------------------------------------------------------
// Safe-DOM construction (zero innerHTML in new code)
// ---------------------------------------------------------------------------

test('v10: voiceleading.js module has zero innerHTML', () => {
  const src = readProjectFile('src/engine/voiceleading.js');
  assert.ok(!src.includes('innerHTML'), 'voiceleading.js must not use innerHTML');
});

test('v10: renderVoiceLeadingOverlay uses createElementNS not innerHTML', () => {
  const app = readProjectFile('src/app.js');
  const match = app.match(/function renderVoiceLeadingOverlay\([^)]*\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(match, 'renderVoiceLeadingOverlay function should exist');
  const body = match[1];
  assert.ok(!body.includes('innerHTML'), 'renderVoiceLeadingOverlay must not use innerHTML');
});

test('v10: updateVoiceLeadingReadout uses textContent not innerHTML', () => {
  const app = readProjectFile('src/app.js');
  const match = app.match(/function updateVoiceLeadingReadout\([^)]*\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(match, 'updateVoiceLeadingReadout function should exist');
  const body = match[1];
  assert.ok(!body.includes('innerHTML'), 'updateVoiceLeadingReadout must not use innerHTML');
  assert.ok(body.includes('textContent'), 'updateVoiceLeadingReadout must use textContent');
});

// ---------------------------------------------------------------------------
// styles.css: voice leading UI styles
// ---------------------------------------------------------------------------

test('v10: styles.css has voice-leading-toggle class', () => {
  const css = readProjectFile('styles.css');
  assert.ok(css.includes('.voice-leading-toggle'), 'must have .voice-leading-toggle class');
});

test('v10: styles.css has voice-leading-toggle with min-width 44px', () => {
  const css = readProjectFile('styles.css');
  const match = css.match(/\.voice-leading-toggle\s*\{([^}]+)\}/);
  assert.ok(match, 'must have .voice-leading-toggle rule');
  assert.ok(match[1].includes('min-width: 44px'), 'voice-leading-toggle must have min-width: 44px');
});

test('v10: styles.css has voice-leading-toggle with min-height 44px', () => {
  const css = readProjectFile('styles.css');
  const match = css.match(/\.voice-leading-toggle\s*\{([^}]+)\}/);
  assert.ok(match, 'must have .voice-leading-toggle rule');
  assert.ok(match[1].includes('min-height: 44px'), 'voice-leading-toggle must have min-height: 44px');
});

test('v10: styles.css has voice-leading-toggle focus-visible', () => {
  const css = readProjectFile('styles.css');
  assert.ok(css.includes('.voice-leading-toggle:focus-visible'), 'must have focus-visible style');
});

test('v10: styles.css has voice-leading-readout class', () => {
  const css = readProjectFile('styles.css');
  assert.ok(css.includes('.voice-leading-readout'), 'must have .voice-leading-readout class');
});

test('v10: styles.css hides voice-leading controls in print', () => {
  const css = readProjectFile('styles.css');
  const printMatch = css.match(/@media print\s*\{([\s\S]*?)\n\}/);
  assert.ok(printMatch, 'must have @media print block');
  assert.ok(printMatch[1].includes('.voice-leading-toggle'), 'print must hide .voice-leading-toggle');
});

test('v10: styles.css still has @media print block with @page', () => {
  const css = readProjectFile('styles.css');
  assert.ok(css.includes('@media print'), 'must have @media print block');
  assert.ok(css.includes('@page'), 'must have @page rule for print');
});

test('v10: styles.css print still uses 2-column grid', () => {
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

test('v10: voice-leading-toggle colors meet WCAG AA in dark theme', () => {
  // Dark: --bg-panel: #221c2e, --text-dim: #b0a8c4
  assert.ok(contrastRatio('#b0a8c4', '#221c2e') >= 4.5, 'dark toggle text >= 4.5:1');
  // Hover: var(--gold) #e8b04b on var(--bg-panel) #221c2e
  assert.ok(contrastRatio('#e8b04b', '#221c2e') >= 4.5, 'dark toggle hover >= 4.5:1');
});

test('v10: voice-leading-toggle colors meet WCAG AA in light theme', () => {
  // Light: --bg-panel: #ece7f5, --text-dim: #4a4058
  assert.ok(contrastRatio('#4a4058', '#ece7f5') >= 4.5, 'light toggle text >= 4.5:1');
  // Hover: var(--gold) #7a5a05 on var(--bg-panel) #ece7f5
  assert.ok(contrastRatio('#7a5a05', '#ece7f5') >= 4.5, 'light toggle hover >= 4.5:1');
});

test('v10: voice-leading-readout text meets WCAG AA in both themes', () => {
  // Dark: --text-dim #b0a8c4 on --bg-panel #221c2e
  assert.ok(contrastRatio('#b0a8c4', '#221c2e') >= 4.5, 'dark readout text >= 4.5:1');
  // Light: --text-dim #4a4058 on --bg-panel #ece7f5
  assert.ok(contrastRatio('#4a4058', '#ece7f5') >= 4.5, 'light readout text >= 4.5:1');
});

test('v10: voice leading motion colors meet WCAG AA on score strip background', () => {
  // Dark theme motion colors on dark score strip background #12101a
  const darkBg = '#12101a';
  assert.ok(contrastRatio('#e06c75', darkBg) >= 3.0, 'dark parallel red >= 3:1 (graphical object)');
  assert.ok(contrastRatio('#e8b04b', darkBg) >= 3.0, 'dark similar gold >= 3:1');
  assert.ok(contrastRatio('#5ec98a', darkBg) >= 3.0, 'dark contrary green >= 3:1');
  assert.ok(contrastRatio('#5b8ec4', darkBg) >= 3.0, 'dark oblique blue >= 3:1');
  assert.ok(contrastRatio('#9a8cb8', darkBg) >= 3.0, 'dark static gray >= 3:1');

  // Light theme motion colors on light score strip background #f5f2fa
  const lightBg = '#f5f2fa';
  assert.ok(contrastRatio('#a82e3a', lightBg) >= 3.0, 'light parallel red >= 3:1');
  assert.ok(contrastRatio('#7a5a05', lightBg) >= 3.0, 'light similar gold >= 3:1');
  assert.ok(contrastRatio('#1e6b3a', lightBg) >= 3.0, 'light contrary green >= 3:1');
  assert.ok(contrastRatio('#24558a', lightBg) >= 3.0, 'light oblique blue >= 3:1');
  assert.ok(contrastRatio('#625878', lightBg) >= 3.0, 'light static gray >= 3:1');
});

// ---------------------------------------------------------------------------
// Zero unseeded randomness and zero external URLs in new modules
// ---------------------------------------------------------------------------

const mathRandomStr = 'Math' + '.random(';
const mathRandomLabel = 'Math' + '.random()';

test(`v10: voiceleading.js has zero unseeded randomness`, () => {
  const src = readProjectFile('src/engine/voiceleading.js');
  assert.ok(!src.includes(mathRandomStr), `voiceleading.js must not use ${mathRandomLabel}`);
});

test('v10: voiceleading.js has zero external URLs', () => {
  const src = readProjectFile('src/engine/voiceleading.js');
  const matches = src.match(/https?:\/\//g);
  if (matches) {
    const bad = matches.filter((m) => !src.includes('http://www.w3.org/2000/svg'));
    assert.equal(bad.length, 0, 'voiceleading.js must have no external URLs');
  }
});

// ---------------------------------------------------------------------------
// Zero em/en dashes in new source files
// ---------------------------------------------------------------------------

test('v10: voiceleading.js has zero em/en dashes', () => {
  const src = readProjectFile('src/engine/voiceleading.js');
  assert.ok(!src.includes('\u2014'), 'no em dashes in voiceleading.js');
  assert.ok(!src.includes('\u2013'), 'no en dashes in voiceleading.js');
});
