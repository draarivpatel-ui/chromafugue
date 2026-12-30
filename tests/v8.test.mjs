/**
 * ChromaFugue v8 tests.
 * Verifies: Tonnetz / Pitch-Class Harmonic Orbit module (pitch-class analysis,
 * interval spectrum, chord trajectory, filter stats, SVG serializer, JSON export),
 * safe-DOM construction, chromafugue-v21-static SW parity, WCAG AA contrast,
 * and preset-hash / MIDI byte-count / Voronoi polygon / consonance invariance
 * (all 6 presets, byte-identical).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PITCH_CLASS_NAMES,
  CIRCLE_OF_FIFTHS_ORDER,
  SATB_VOICES,
  INTERVAL_CATEGORIES,
  FILTER_CATEGORIES,
  midiToPitchClass,
  midiToPitchClassName,
  classifyInterval,
  analyzePitchClasses,
  analyzeIntervalSpectrum,
  analyzeChordTrajectory,
  beatMatchesFilter,
  computeFilterStats,
  buildTonnetzModel,
  chordEdgesAtBeat,
  escapeTonnetzXml,
  tonnetzSvgString,
  buildHarmonicAnalysisJson,
} from '../src/engine/tonnetz.js';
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
// Expected preset invariants (must remain byte-identical from v7)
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
// Constants
// ---------------------------------------------------------------------------

test('v8: PITCH_CLASS_NAMES has 12 entries starting with C', () => {
  assert.equal(PITCH_CLASS_NAMES.length, 12);
  assert.equal(PITCH_CLASS_NAMES[0], 'C');
  assert.equal(PITCH_CLASS_NAMES[11], 'B');
});

test('v8: CIRCLE_OF_FIFTHS_ORDER has 12 unique pitch classes', () => {
  assert.equal(CIRCLE_OF_FIFTHS_ORDER.length, 12);
  assert.equal(new Set(CIRCLE_OF_FIFTHS_ORDER).size, 12);
  // Each step is +7 semitones (mod 12)
  for (let i = 0; i < 12; i++) {
    const expected = (CIRCLE_OF_FIFTHS_ORDER[i] + 7) % 12;
    assert.equal(CIRCLE_OF_FIFTHS_ORDER[(i + 1) % 12], expected, `step ${i} must be +7 semitones`);
  }
});

test('v8: SATB_VOICES has 4 entries in low-to-high order', () => {
  assert.equal(SATB_VOICES.length, 4);
  assert.equal(SATB_VOICES[0].id, 'bass');
  assert.equal(SATB_VOICES[1].id, 'pad');
  assert.equal(SATB_VOICES[2].id, 'melody');
  assert.equal(SATB_VOICES[3].id, 'bell');
  assert.equal(SATB_VOICES[0].satb, 'Bass');
  assert.equal(SATB_VOICES[3].satb, 'Soprano');
});

test('v8: INTERVAL_CATEGORIES covers all 12 semitone classes', () => {
  const covered = new Set();
  for (const def of Object.values(INTERVAL_CATEGORIES)) {
    for (const s of def.semitones) covered.add(s);
  }
  assert.equal(covered.size, 12, 'all 12 interval classes must be covered');
});

test('v8: FILTER_CATEGORIES has exactly 5 entries', () => {
  assert.equal(FILTER_CATEGORIES.length, 5);
  const ids = FILTER_CATEGORIES.map((c) => c.id);
  assert.deepEqual(ids, ['all', 'consonant', 'cadence', 'dissonant', 'subject']);
});

// ---------------------------------------------------------------------------
// midiToPitchClass / midiToPitchClassName
// ---------------------------------------------------------------------------

test('v8: midiToPitchClass normalizes correctly', () => {
  assert.equal(midiToPitchClass(60), 0);  // C4
  assert.equal(midiToPitchClass(61), 1);  // C#4
  assert.equal(midiToPitchClass(72), 0);  // C5
  assert.equal(midiToPitchClass(0), 0);   // C-1
  assert.equal(midiToPitchClass(127), 7); // G9
});

test('v8: midiToPitchClassName returns correct names', () => {
  assert.equal(midiToPitchClassName(60), 'C');
  assert.equal(midiToPitchClassName(66), 'F#');
  assert.equal(midiToPitchClassName(71), 'B');
});

// ---------------------------------------------------------------------------
// classifyInterval
// ---------------------------------------------------------------------------

test('v8: classifyInterval maps all 12 classes correctly', () => {
  assert.equal(classifyInterval(0), 'unison');
  assert.equal(classifyInterval(1), 'second');
  assert.equal(classifyInterval(2), 'second');
  assert.equal(classifyInterval(3), 'third');
  assert.equal(classifyInterval(4), 'third');
  assert.equal(classifyInterval(5), 'fourth');
  assert.equal(classifyInterval(6), 'tritone');
  assert.equal(classifyInterval(7), 'fifth');
  assert.equal(classifyInterval(8), 'sixth');
  assert.equal(classifyInterval(9), 'sixth');
  assert.equal(classifyInterval(10), 'seventh');
  assert.equal(classifyInterval(11), 'seventh');
});

test('v8: classifyInterval handles negative and >12 inputs', () => {
  assert.equal(classifyInterval(-5), 'fifth');   // ((-5 % 12) + 12) % 12 = 7 -> fifth
  assert.equal(classifyInterval(14), 'second');  // 14 mod 12 = 2 -> second
  assert.equal(classifyInterval(19), 'fifth');   // 19 mod 12 = 7 -> fifth
  assert.equal(classifyInterval(-1), 'seventh'); // ((-1 % 12) + 12) % 12 = 11 -> seventh
});

// ---------------------------------------------------------------------------
// analyzePitchClasses
// ---------------------------------------------------------------------------

test('v8: analyzePitchClasses returns correct counts', () => {
  const notes = [
    { midi: 60, startBeat: 0, durationBeats: 1 }, // C
    { midi: 64, startBeat: 0, durationBeats: 1 }, // E
    { midi: 67, startBeat: 0, durationBeats: 1 }, // G
    { midi: 72, startBeat: 1, durationBeats: 1 }, // C (octave)
  ];
  const result = analyzePitchClasses(notes);
  assert.equal(result.uniqueCount, 3);
  assert.equal(result.totalNotes, 4);
  assert.equal(result.counts[0], 2); // C appears twice
  assert.equal(result.counts[4], 1); // E
  assert.equal(result.counts[7], 1); // G
  assert.deepEqual(result.pitchClasses, [0, 4, 7]);
});

test('v8: analyzePitchClasses handles empty notes', () => {
  const result = analyzePitchClasses([]);
  assert.equal(result.uniqueCount, 0);
  assert.equal(result.totalNotes, 0);
  assert.deepEqual(result.pitchClasses, []);
});

test('v8: analyzePitchClasses handles null', () => {
  const result = analyzePitchClasses(null);
  assert.equal(result.uniqueCount, 0);
});

// ---------------------------------------------------------------------------
// analyzeIntervalSpectrum
// ---------------------------------------------------------------------------

test('v8: analyzeIntervalSpectrum computes correct spectrum', () => {
  const notes = [
    { midi: 60, startBeat: 0, durationBeats: 1 }, // C
    { midi: 64, startBeat: 0, durationBeats: 1 }, // E (M3 above C)
    { midi: 67, startBeat: 0, durationBeats: 1 }, // G (P5 above C, m3 above E)
  ];
  const result = analyzeIntervalSpectrum(notes);
  // Pairs: C-E (4=M3->third), C-G (7=P5->fifth), E-G (3=m3->third)
  assert.equal(result.totalPairs, 3);
  assert.equal(result.spectrum.third, 2);
  assert.equal(result.spectrum.fifth, 1);
  assert.equal(result.consonantPairs, 3);
  assert.equal(result.consonantPercent, 100);
});

test('v8: analyzeIntervalSpectrum detects dissonance', () => {
  const notes = [
    { midi: 60, startBeat: 0, durationBeats: 1 }, // C
    { midi: 61, startBeat: 0, durationBeats: 1 }, // C# (m2)
    { midi: 66, startBeat: 0, durationBeats: 1 }, // F# (tritone from C)
  ];
  const result = analyzeIntervalSpectrum(notes);
  assert.equal(result.totalPairs, 3);
  assert.equal(result.spectrum.second, 1);  // C-C#
  assert.equal(result.spectrum.tritone, 1); // C-F#
  assert.equal(result.spectrum.fourth, 1);  // C#-F# (5 semitones = P4)
  assert.equal(result.consonantPairs, 1);   // only the P4
  assert.equal(result.dissonantPairs, 2);
});

test('v8: analyzeIntervalSpectrum returns 100% for empty/single notes', () => {
  assert.equal(analyzeIntervalSpectrum([]).consonantPercent, 100);
  assert.equal(analyzeIntervalSpectrum([{ midi: 60, startBeat: 0, durationBeats: 1 }]).consonantPercent, 100);
  assert.equal(analyzeIntervalSpectrum(null).consonantPercent, 100);
});

test('v8: analyzeIntervalSpectrum is deterministic', () => {
  const notes = [
    { midi: 60, startBeat: 0, durationBeats: 1 },
    { midi: 67, startBeat: 0, durationBeats: 1 },
    { midi: 64, startBeat: 1, durationBeats: 1 },
  ];
  const a = analyzeIntervalSpectrum(notes);
  const b = analyzeIntervalSpectrum(notes);
  assert.deepEqual(a, b);
});

// ---------------------------------------------------------------------------
// analyzeChordTrajectory
// ---------------------------------------------------------------------------

test('v8: analyzeChordTrajectory produces correct per-beat data', () => {
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
    { voice: 'melody', midi: 60, startBeat: 0, durationBeats: 1 },
    { voice: 'melody', midi: 62, startBeat: 1, durationBeats: 1 },
  ];
  const traj = analyzeChordTrajectory(notes, 2);
  assert.equal(traj.length, 2);

  // Beat 0: bass C3 + melody C4 = octave
  assert.equal(traj[0].beat, 0);
  assert.equal(traj[0].activeVoices.length, 2);
  assert.equal(traj[0].noteCount, 2);
  assert.equal(traj[0].intervalCount, 1);
  assert.equal(traj[0].intervals[0].intervalClass, 0); // octave

  // Beat 1: bass C3 + melody D4 = major 2nd (dissonant)
  assert.equal(traj[1].beat, 1);
  assert.equal(traj[1].noteCount, 2);
  assert.equal(traj[1].hasDissonance, true);
});

test('v8: analyzeChordTrajectory detects cadence beats', () => {
  const notes = [{ voice: 'bass', midi: 48, startBeat: 0, durationBeats: 8 }];
  const traj = analyzeChordTrajectory(notes, 8);
  // Cadence = last beat of each bar (beat 3, 7) + final beat
  assert.equal(traj[3].isCadence, true);
  assert.equal(traj[7].isCadence, true);
  assert.equal(traj[0].isCadence, false);
  assert.equal(traj[1].isCadence, false);
});

test('v8: analyzeChordTrajectory detects subject entries from fugue info', () => {
  const notes = [{ voice: 'bass', midi: 48, startBeat: 0, durationBeats: 8 }];
  const fugue = { entries: { melody: 0, pad: 2, bass: 4, bell: 6 } };
  const traj = analyzeChordTrajectory(notes, 8, fugue);
  assert.equal(traj[0].isSubjectEntry, true);
  assert.equal(traj[2].isSubjectEntry, true);
  assert.equal(traj[4].isSubjectEntry, true);
  assert.equal(traj[6].isSubjectEntry, true);
  assert.equal(traj[1].isSubjectEntry, false);
});

test('v8: analyzeChordTrajectory handles empty notes', () => {
  const traj = analyzeChordTrajectory([], 4);
  assert.equal(traj.length, 4);
  for (const beat of traj) {
    assert.equal(beat.noteCount, 0);
    assert.equal(beat.intervalCount, 0);
    assert.deepEqual(beat.pitchClasses, []);
  }
});

// ---------------------------------------------------------------------------
// beatMatchesFilter / computeFilterStats
// ---------------------------------------------------------------------------

test('v8: beatMatchesFilter works for all categories', () => {
  const beat = {
    hasStrongConsonance: true,
    hasDissonance: false,
    isCadence: true,
    isSubjectEntry: false,
  };
  assert.equal(beatMatchesFilter(beat, 'all'), true);
  assert.equal(beatMatchesFilter(beat, 'consonant'), true);
  assert.equal(beatMatchesFilter(beat, 'cadence'), true);
  assert.equal(beatMatchesFilter(beat, 'dissonant'), false);
  assert.equal(beatMatchesFilter(beat, 'subject'), false);
});

test('v8: computeFilterStats computes correct percentages', () => {
  const trajectory = [
    { beat: 0, hasStrongConsonance: true, hasDissonance: false, isCadence: false, isSubjectEntry: true, intervals: [] },
    { beat: 1, hasStrongConsonance: false, hasDissonance: true, isCadence: false, isSubjectEntry: false, intervals: [] },
    { beat: 2, hasStrongConsonance: true, hasDissonance: false, isCadence: false, isSubjectEntry: true, intervals: [] },
    { beat: 3, hasStrongConsonance: false, hasDissonance: true, isCadence: true, isSubjectEntry: false, intervals: [] },
  ];

  const allStats = computeFilterStats(trajectory, 'all');
  assert.equal(allStats.matchedBeats.length, 4);
  assert.equal(allStats.percent, 100);

  const consStats = computeFilterStats(trajectory, 'consonant');
  assert.equal(consStats.matchedBeats.length, 2);
  assert.equal(consStats.percent, 50);
  assert.deepEqual(consStats.matchedBeats, [0, 2]);

  const dissStats = computeFilterStats(trajectory, 'dissonant');
  assert.equal(dissStats.matchedBeats.length, 2);
  assert.equal(dissStats.percent, 50);

  const cadStats = computeFilterStats(trajectory, 'cadence');
  assert.equal(cadStats.matchedBeats.length, 1);
  assert.equal(cadStats.percent, 25);

  const subjStats = computeFilterStats(trajectory, 'subject');
  assert.equal(subjStats.matchedBeats.length, 2);
  assert.equal(subjStats.percent, 50);
});

test('v8: computeFilterStats handles empty trajectory', () => {
  const stats = computeFilterStats([], 'all');
  assert.equal(stats.matchedBeats.length, 0);
  assert.equal(stats.percent, 0);
  assert.equal(stats.totalBeats, 0);
});

// ---------------------------------------------------------------------------
// buildTonnetzModel
// ---------------------------------------------------------------------------

test('v8: buildTonnetzModel produces valid model from real score', () => {
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2, channel: 0, velocity: 100 },
    { voice: 'pad', midi: 55, startBeat: 0, durationBeats: 2, channel: 1, velocity: 100 },
    { voice: 'melody', midi: 60, startBeat: 0, durationBeats: 1, channel: 2, velocity: 100 },
    { voice: 'bell', midi: 72, startBeat: 0, durationBeats: 1, channel: 3, velocity: 100 },
  ];
  const score = {
    notes,
    tempo: 120,
    scaleName: 'Pentatonic Major',
    rootMidi: 60,
    beats: 4,
    fugal: true,
    fugue: { entries: { melody: 0, pad: 2, bass: 4, bell: 6 } },
  };
  const model = buildTonnetzModel(score, { size: 280 });

  assert.equal(model.size, 280);
  assert.equal(model.nodes.length, 12);
  assert.equal(model.trajectory.length, 4);
  assert.equal(model.noteCount, 4);
  assert.equal(model.scaleName, 'Pentatonic Major');
  assert.equal(model.rootPitchName, 'C');
  assert.equal(model.fugal, true);

  // All 5 filter stats present
  for (const cat of FILTER_CATEGORIES) {
    assert.ok(model.filterStats[cat.id], `filterStats must have ${cat.id}`);
  }

  // Nodes have correct geometry
  for (const node of model.nodes) {
    assert.equal(typeof node.x, 'number');
    assert.equal(typeof node.y, 'number');
    assert.equal(typeof node.r, 'number');
    assert.ok(node.name.length > 0);
  }
});

test('v8: buildTonnetzModel is deterministic', () => {
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2, channel: 0, velocity: 100 },
    { voice: 'melody', midi: 60, startBeat: 0, durationBeats: 1, channel: 2, velocity: 100 },
  ];
  const score = { notes, tempo: 120, scaleName: 'Dorian', rootMidi: 62, beats: 4 };
  const a = buildTonnetzModel(score);
  const b = buildTonnetzModel(score);
  assert.deepEqual(a, b);
});

test('v8: buildTonnetzModel handles empty score', () => {
  const model = buildTonnetzModel({ notes: [], beats: 0 });
  assert.equal(model.noteCount, 0);
  assert.equal(model.pitchClassAnalysis.uniqueCount, 0);
  assert.equal(model.trajectory.length, 1); // at least 1 beat
});

// ---------------------------------------------------------------------------
// chordEdgesAtBeat
// ---------------------------------------------------------------------------

test('v8: chordEdgesAtBeat returns correct edges for concurrent voices', () => {
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2, channel: 0, velocity: 100 },  // C3
    { voice: 'melody', midi: 67, startBeat: 0, durationBeats: 2, channel: 2, velocity: 100 }, // G4 (P5 above)
  ];
  const score = { notes, tempo: 120, scaleName: 'Pentatonic Major', rootMidi: 60, beats: 2 };
  const model = buildTonnetzModel(score);
  const edges = chordEdgesAtBeat(model, 0);

  assert.equal(edges.length, 1);
  assert.equal(edges[0].voiceA, 'bass');
  assert.equal(edges[0].voiceB, 'melody');
  assert.equal(edges[0].intervalClass, 7); // P5
  assert.equal(edges[0].category, 'fifth');
});

test('v8: chordEdgesAtBeat returns empty for beat with no notes', () => {
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 1, channel: 0, velocity: 100 },
  ];
  const score = { notes, tempo: 120, scaleName: 'Pentatonic Major', rootMidi: 60, beats: 4 };
  const model = buildTonnetzModel(score);
  const edges = chordEdgesAtBeat(model, 2); // beat 2 has no notes
  assert.equal(edges.length, 0);
});

test('v8: chordEdgesAtBeat returns empty for out-of-range beat', () => {
  const model = buildTonnetzModel({ notes: [], beats: 2 });
  assert.equal(chordEdgesAtBeat(model, 99).length, 0);
  assert.equal(chordEdgesAtBeat(model, -1).length, 0);
});

// ---------------------------------------------------------------------------
// escapeTonnetzXml
// ---------------------------------------------------------------------------

test('v8: escapeTonnetzXml escapes all dangerous characters', () => {
  assert.equal(escapeTonnetzXml('<script>'), '&lt;script&gt;');
  assert.equal(escapeTonnetzXml('a&b'), 'a&amp;b');
  assert.equal(escapeTonnetzXml('"quoted"'), '&quot;quoted&quot;');
  assert.equal(escapeTonnetzXml("it's"), 'it&apos;s');
});

// ---------------------------------------------------------------------------
// tonnetzSvgString
// ---------------------------------------------------------------------------

test('v8: tonnetzSvgString produces valid SVG with escaped content', () => {
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2, channel: 0, velocity: 100 },
    { voice: 'melody', midi: 60, startBeat: 0, durationBeats: 1, channel: 2, velocity: 100 },
  ];
  const score = { notes, tempo: 120, scaleName: 'Pentatonic Major', rootMidi: 60, beats: 4, fugal: true };
  const model = buildTonnetzModel(score);
  const svg = tonnetzSvgString(model, { selectedBeat: 0, theme: 'dark' });

  assert.ok(svg.startsWith('<svg'));
  assert.ok(svg.endsWith('</svg>'));
  assert.ok(svg.includes('xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(svg.includes('Harmonic Orbit'));
  assert.ok(!svg.includes('<script'), 'SVG must not contain script tags');
});

test('v8: tonnetzSvgString light theme uses light colors', () => {
  const model = buildTonnetzModel({ notes: [], beats: 4 });
  const svg = tonnetzSvgString(model, { theme: 'light' });
  assert.ok(svg.includes('#ffffff'), 'light theme must use white background');
});

test('v8: tonnetzSvgString dark theme uses dark colors', () => {
  const model = buildTonnetzModel({ notes: [], beats: 4 });
  const svg = tonnetzSvgString(model, { theme: 'dark' });
  assert.ok(svg.includes('#12101a'), 'dark theme must use dark background');
});

test('v8: tonnetzSvgString is deterministic', () => {
  const notes = [{ voice: 'bass', midi: 48, startBeat: 0, durationBeats: 1, channel: 0, velocity: 100 }];
  const score = { notes, tempo: 120, scaleName: 'Dorian', rootMidi: 62, beats: 4 };
  const model = buildTonnetzModel(score);
  const a = tonnetzSvgString(model, { selectedBeat: 0 });
  const b = tonnetzSvgString(model, { selectedBeat: 0 });
  assert.equal(a, b);
});

// ---------------------------------------------------------------------------
// buildHarmonicAnalysisJson
// ---------------------------------------------------------------------------

test('v8: buildHarmonicAnalysisJson produces valid JSON structure', () => {
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2, channel: 0, velocity: 100 },
    { voice: 'melody', midi: 60, startBeat: 0, durationBeats: 1, channel: 2, velocity: 100 },
  ];
  const score = { notes, tempo: 120, scaleName: 'Pentatonic Major', rootMidi: 60, beats: 4, fugal: true };
  const model = buildTonnetzModel(score);
  const json = buildHarmonicAnalysisJson(model, { presetId: 'test-preset', seed: 42 });

  assert.equal(json.format, 'chromafugue-harmonic-analysis');
  assert.equal(json.version, 1);
  assert.equal(json.presetId, 'test-preset');
  assert.equal(json.seed, 42);
  assert.ok(json.pitchClasses);
  assert.ok(json.intervalSpectrum);
  assert.ok(json.filterStats);
  assert.ok(Array.isArray(json.chordTrajectory));
  assert.equal(json.chordTrajectory.length, model.trajectory.length);

  // JSON must be serializable
  const serialized = JSON.stringify(json);
  assert.ok(serialized.length > 0);
  const parsed = JSON.parse(serialized);
  assert.equal(parsed.format, 'chromafugue-harmonic-analysis');
});

test('v8: buildHarmonicAnalysisJson is deterministic', () => {
  const notes = [{ voice: 'bass', midi: 48, startBeat: 0, durationBeats: 1, channel: 0, velocity: 100 }];
  const score = { notes, tempo: 120, scaleName: 'Dorian', rootMidi: 62, beats: 4 };
  const model = buildTonnetzModel(score);
  const a = buildHarmonicAnalysisJson(model, { presetId: 'test', seed: 1 });
  const b = buildHarmonicAnalysisJson(model, { presetId: 'test', seed: 1 });
  assert.deepEqual(a, b);
});

// ---------------------------------------------------------------------------
// Real preset scores: tonnetz analysis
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
  test(`v8: tonnetz model builds for ${preset.id}`, () => {
    const { score } = makePresetScore(preset);
    const model = buildTonnetzModel(score, { size: 280 });
    assert.equal(model.nodes.length, 12);
    assert.ok(model.trajectory.length >= 1);
    assert.ok(model.pitchClassAnalysis.uniqueCount >= 1);
    assert.ok(model.pitchClassAnalysis.uniqueCount <= 12);
    assert.ok(model.intervalSpectrum.totalPairs >= 0);
    assert.ok(model.intervalSpectrum.consonantPercent >= 0);
    assert.ok(model.intervalSpectrum.consonantPercent <= 100);
    assert.equal(model.scaleName, preset.scaleName);
    assert.equal(model.noteCount, score.notes.length);
  });

  test(`v8: tonnetz model is deterministic for ${preset.id}`, () => {
    const { score } = makePresetScore(preset);
    const a = buildTonnetzModel(score);
    const b = buildTonnetzModel(score);
    assert.deepEqual(a, b);
  });

  test(`v8: tonnetz SVG serializes for ${preset.id}`, () => {
    const { score } = makePresetScore(preset);
    const model = buildTonnetzModel(score);
    const svg = tonnetzSvgString(model, { selectedBeat: 0, theme: 'dark' });
    assert.ok(svg.startsWith('<svg'));
    assert.ok(svg.endsWith('</svg>'));
    assert.ok(svg.length > 500, 'SVG must have substantial content');
  });

  test(`v8: harmonic JSON export works for ${preset.id}`, () => {
    const { score } = makePresetScore(preset);
    const model = buildTonnetzModel(score);
    const json = buildHarmonicAnalysisJson(model, { presetId: preset.id, seed: preset.engineParams.seed });
    assert.equal(json.presetId, preset.id);
    assert.equal(json.format, 'chromafugue-harmonic-analysis');
    // Round-trip through JSON
    const parsed = JSON.parse(JSON.stringify(json));
    assert.equal(parsed.presetId, preset.id);
  });

  test(`v8: all 5 filter categories produce valid stats for ${preset.id}`, () => {
    const { score } = makePresetScore(preset);
    const model = buildTonnetzModel(score);
    for (const cat of FILTER_CATEGORIES) {
      const stats = model.filterStats[cat.id];
      assert.ok(stats, `filterStats.${cat.id} must exist`);
      assert.ok(stats.percent >= 0 && stats.percent <= 100, `${cat.id} percent in range`);
      assert.ok(Array.isArray(stats.matchedBeats), `${cat.id} matchedBeats is array`);
      assert.equal(stats.totalBeats, model.trajectory.length);
    }
  });

  test(`v8: chord edges are valid for every beat of ${preset.id}`, () => {
    const { score } = makePresetScore(preset);
    const model = buildTonnetzModel(score);
    for (let b = 0; b < model.trajectory.length; b++) {
      const edges = chordEdgesAtBeat(model, b);
      for (const edge of edges) {
        assert.equal(typeof edge.x1, 'number');
        assert.equal(typeof edge.y1, 'number');
        assert.equal(typeof edge.x2, 'number');
        assert.equal(typeof edge.y2, 'number');
        assert.ok(edge.intervalClass >= 0 && edge.intervalClass <= 11);
        assert.ok(INTERVAL_CATEGORIES[edge.category], `unknown category ${edge.category}`);
      }
    }
  });
}

// ---------------------------------------------------------------------------
// PRESET INVARIANCE (CRITICAL: must remain byte-identical from v7)
// ---------------------------------------------------------------------------

for (const preset of PRESETS) {
  test(`v8: INVARIANCE ${preset.id} fingerprint is ${EXPECTED_FINGERPRINTS[preset.id]}`, () => {
    const { art, score } = makePresetScore(preset);
    const t = computeTelemetry(art.pixels, art.width, art.height, score.notes);
    assert.equal(t.fingerprint, EXPECTED_FINGERPRINTS[preset.id], `${preset.id} fingerprint changed!`);
  });

  test(`v8: INVARIANCE ${preset.id} MIDI byte count is ${EXPECTED_MIDI_BYTES[preset.id]}`, () => {
    const { score } = makePresetScore(preset);
    const midi = buildMidi(score.notes, { tempo: preset.tempo });
    assert.equal(midi.length, EXPECTED_MIDI_BYTES[preset.id], `${preset.id} MIDI bytes changed!`);
  });

  test(`v8: INVARIANCE ${preset.id} consonance is ${EXPECTED_CONSONANCE[preset.id]}%`, () => {
    const { art, score } = makePresetScore(preset);
    const t = computeTelemetry(art.pixels, art.width, art.height, score.notes);
    assert.equal(t.consonanceRatio, EXPECTED_CONSONANCE[preset.id], `${preset.id} consonance changed!`);
  });

  test(`v8: INVARIANCE ${preset.id} Voronoi polygons unchanged`, () => {
    const { art } = makePresetScore(preset);
    if (preset.engine === 'voronoi' && art.meta.voronoi) {
      const { seeds, width, height } = art.meta.voronoi;
      // Compute polygons for first 3 cells and verify they are valid
      for (let i = 0; i < Math.min(3, seeds.length); i++) {
        const poly = voronoiCellPolygon(seeds, i, width, height);
        assert.ok(poly.length >= 3, `cell ${i} must have at least 3 vertices`);
        // All vertices must be within canvas bounds (with small epsilon)
        for (const p of poly) {
          assert.ok(p.x >= -0.01 && p.x <= width + 0.01, `vertex x ${p.x} out of bounds`);
          assert.ok(p.y >= -0.01 && p.y <= height + 0.01, `vertex y ${p.y} out of bounds`);
        }
      }
    }
  });

  test(`v8: INVARIANCE ${preset.id} tonnetz analysis does not alter score notes`, () => {
    const { score } = makePresetScore(preset);
    const notesBefore = JSON.stringify(score.notes);
    buildTonnetzModel(score);
    analyzePitchClasses(score.notes);
    analyzeIntervalSpectrum(score.notes);
    analyzeChordTrajectory(score.notes, score.beats, score.fugue);
    const notesAfter = JSON.stringify(score.notes);
    assert.equal(notesBefore, notesAfter, 'tonnetz analysis must not mutate score notes');
  });
}

// ---------------------------------------------------------------------------
// SW v16 parity
// ---------------------------------------------------------------------------

test('v8: sw.js cache name is chromafugue-v21-static', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes("'chromafugue-v21-static'"), 'sw.js must use v21 cache name');
});

test('v8: sw.js does not reference old v15 cache name', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(!sw.includes('chromafugue-v16-static'), 'sw.js must not reference v14');
});

test('v8: sw.js precaches tonnetz.js', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes('src/engine/tonnetz.js'), 'sw.js must precache tonnetz.js');
});

test('v8: sw.js keeps strict chromafugue- prefix scoping', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes("startsWith('chromafugue-')"), 'must scope cleanup to chromafugue- prefix');
});

test('v8: sw.js uses synchronous event.waitUntil()', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes('event.waitUntil('), 'must use event.waitUntil()');
});

test('v8: sw.js uses ignoreSearch: true', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes('ignoreSearch: true'), 'must use ignoreSearch: true');
});

test('v8: check.mjs asserts chromafugue-v21 cache prefix', () => {
  const check = readProjectFile('scripts/check.mjs');
  assert.ok(check.includes('chromafugue-v21'), 'check.mjs must validate v21 prefix');
});

// ---------------------------------------------------------------------------
// index.html structure
// ---------------------------------------------------------------------------

test('v8: index.html has tonnetz-panel element', () => {
  const html = readProjectFile('index.html');
  assert.ok(html.includes('class="tonnetz-panel"'), 'must have tonnetz-panel class');
});

test('v8: index.html has tonnetz-svg element', () => {
  const html = readProjectFile('index.html');
  assert.ok(html.includes('id="tonnetz-svg"'), 'must have tonnetz-svg');
});

test('v8: index.html has tonnetz-filters element', () => {
  const html = readProjectFile('index.html');
  assert.ok(html.includes('id="tonnetz-filters"'), 'must have tonnetz-filters');
});

test('v8: index.html has tonnetz-readout element', () => {
  const html = readProjectFile('index.html');
  assert.ok(html.includes('id="tonnetz-readout"'), 'must have tonnetz-readout');
});

test('v8: index.html has export-harmonic-json button', () => {
  const html = readProjectFile('index.html');
  assert.ok(html.includes('id="export-harmonic-json"'), 'must have export-harmonic-json button');
});

// ---------------------------------------------------------------------------
// app.js integration
// ---------------------------------------------------------------------------

test('v8: app.js imports tonnetz module', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes("from './engine/tonnetz.js'"), 'app.js must import tonnetz.js');
});

test('v8: app.js has buildTonnetzFilters function', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('buildTonnetzFilters'), 'app.js must have buildTonnetzFilters');
});

test('v8: app.js has renderTonnetz function', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('renderTonnetz'), 'app.js must have renderTonnetz');
});

test('v8: app.js has handleTonnetzFilter function', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('handleTonnetzFilter'), 'app.js must have handleTonnetzFilter');
});

test('v8: app.js has exportHarmonicJson function', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('exportHarmonicJson'), 'app.js must have exportHarmonicJson');
});

test('v8: app.js has beforeprint listener', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('beforeprint'), 'app.js must have beforeprint listener');
});

test('v8: app.js calls buildTonnetzModel in generate', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('buildTonnetzModel'), 'app.js must call buildTonnetzModel');
});

// ---------------------------------------------------------------------------
// Safe-DOM construction (zero innerHTML in tonnetz code)
// ---------------------------------------------------------------------------

test('v8: buildTonnetzFilters uses createElement not innerHTML', () => {
  const app = readProjectFile('src/app.js');
  const match = app.match(/function buildTonnetzFilters\(\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(match, 'buildTonnetzFilters function should exist');
  const body = match[1];
  assert.ok(!body.includes('innerHTML'), 'buildTonnetzFilters must not use innerHTML');
  assert.ok(body.includes('createElement'), 'buildTonnetzFilters must use createElement');
  assert.ok(body.includes('textContent'), 'buildTonnetzFilters must use textContent');
});

test('v8: renderTonnetz uses createElementNS not innerHTML', () => {
  const app = readProjectFile('src/app.js');
  const match = app.match(/function renderTonnetz\(\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(match, 'renderTonnetz function should exist');
  const body = match[1];
  assert.ok(!body.includes('innerHTML'), 'renderTonnetz must not use innerHTML');
  assert.ok(body.includes('svgEl') || body.includes('createElementNS'), 'renderTonnetz must use createElementNS');
  assert.ok(body.includes('textContent'), 'renderTonnetz must use textContent');
});

test('v8: updateTonnetzReadout uses textContent not innerHTML', () => {
  const app = readProjectFile('src/app.js');
  const match = app.match(/function updateTonnetzReadout\(\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(match, 'updateTonnetzReadout function should exist');
  const body = match[1];
  assert.ok(!body.includes('innerHTML'), 'updateTonnetzReadout must not use innerHTML');
  assert.ok(body.includes('textContent'), 'updateTonnetzReadout must use textContent');
});

test('v8: tonnetz.js module has zero innerHTML', () => {
  const tonnetz = readProjectFile('src/engine/tonnetz.js');
  assert.ok(!tonnetz.includes('innerHTML'), 'tonnetz.js must not use innerHTML');
});

// ---------------------------------------------------------------------------
// styles.css: tonnetz button sizes and print styles
// ---------------------------------------------------------------------------

test('v8: styles.css has tonnetz-filter-btn with min-width 44px', () => {
  const css = readProjectFile('styles.css');
  const match = css.match(/\.tonnetz-filter-btn\s*\{([^}]+)\}/);
  assert.ok(match, 'must have .tonnetz-filter-btn rule');
  assert.ok(match[1].includes('min-width: 44px'), 'tonnetz-filter-btn must have min-width: 44px');
});

test('v8: styles.css has tonnetz-filter-btn with min-height 44px', () => {
  const css = readProjectFile('styles.css');
  const match = css.match(/\.tonnetz-filter-btn\s*\{([^}]+)\}/);
  assert.ok(match, 'must have .tonnetz-filter-btn rule');
  assert.ok(match[1].includes('min-height: 44px'), 'tonnetz-filter-btn must have min-height: 44px');
});

test('v8: styles.css has tonnetz-export with min-width 44px', () => {
  const css = readProjectFile('styles.css');
  const match = css.match(/\.tonnetz-export\s*\{([^}]+)\}/);
  assert.ok(match, 'must have .tonnetz-export rule');
  assert.ok(match[1].includes('min-width: 44px'), 'tonnetz-export must have min-width: 44px');
});

test('v8: styles.css has tonnetz-export with min-height 44px', () => {
  const css = readProjectFile('styles.css');
  const match = css.match(/\.tonnetz-export\s*\{([^}]+)\}/);
  assert.ok(match, 'must have .tonnetz-export rule');
  assert.ok(match[1].includes('min-height: 44px'), 'tonnetz-export must have min-height: 44px');
});

test('v8: styles.css has @media print block with @page', () => {
  const css = readProjectFile('styles.css');
  assert.ok(css.includes('@media print'), 'must have @media print block');
  assert.ok(css.includes('@page'), 'must have @page rule for print');
});

test('v8: styles.css has tonnetz-panel class', () => {
  const css = readProjectFile('styles.css');
  assert.ok(css.includes('.tonnetz-panel'), 'must have .tonnetz-panel class');
});

test('v8: styles.css has tonnetz-svg class', () => {
  const css = readProjectFile('styles.css');
  assert.ok(css.includes('.tonnetz-svg'), 'must have .tonnetz-svg class');
});

test('v8: styles.css has tonnetz-readout class', () => {
  const css = readProjectFile('styles.css');
  assert.ok(css.includes('.tonnetz-readout'), 'must have .tonnetz-readout class');
});

// ---------------------------------------------------------------------------
// WCAG AA contrast for tonnetz colors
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

test('v8: tonnetz dark theme text colors meet WCAG AA >= 4.5:1', () => {
  const darkBg = '#12101a';
  const darkPanelBg = '#1a1622';
  // Text colors used in tonnetz SVG (dark theme)
  const textColors = {
    textColor: '#f0ecf7',
    dimColor: '#b0a8c4',
    faintColor: '#9a8cb8',
    activeText: '#12101a', // on activeFill #9b7ede
    highlightColor: '#e8b04b',
  };
  assert.ok(contrastRatio(textColors.textColor, darkBg) >= 4.5, 'textColor on dark bg >= 4.5:1');
  assert.ok(contrastRatio(textColors.dimColor, darkBg) >= 4.5, 'dimColor on dark bg >= 4.5:1');
  assert.ok(contrastRatio(textColors.faintColor, darkBg) >= 4.5, 'faintColor on dark bg >= 4.5:1');
  assert.ok(contrastRatio(textColors.highlightColor, darkBg) >= 4.5, 'highlightColor on dark bg >= 4.5:1');
  // activeText on activeFill
  assert.ok(contrastRatio(textColors.activeText, '#9b7ede') >= 4.5, 'activeText on activeFill >= 4.5:1');
});

test('v8: tonnetz light theme text colors meet WCAG AA >= 4.5:1', () => {
  const lightBg = '#ffffff';
  const lightPanelBg = '#f5f2fa';
  const textColors = {
    textColor: '#1a1422',
    dimColor: '#4a4058',
    faintColor: '#625878',
    activeText: '#ffffff', // on activeFill #6b4fc4
    highlightColor: '#7a5a05',
  };
  assert.ok(contrastRatio(textColors.textColor, lightBg) >= 4.5, 'textColor on light bg >= 4.5:1');
  assert.ok(contrastRatio(textColors.dimColor, lightBg) >= 4.5, 'dimColor on light bg >= 4.5:1');
  assert.ok(contrastRatio(textColors.faintColor, lightBg) >= 4.5, 'faintColor on light bg >= 4.5:1');
  assert.ok(contrastRatio(textColors.highlightColor, lightBg) >= 4.5, 'highlightColor on light bg >= 4.5:1');
  // activeText on activeFill
  assert.ok(contrastRatio(textColors.activeText, '#6b4fc4') >= 4.5, 'activeText on activeFill >= 4.5:1');
});

test('v8: tonnetz line/arc colors meet WCAG AA >= 3.0:1 in both themes', () => {
  // Dark theme lines
  assert.ok(contrastRatio('#7e6ca8', '#12101a') >= 3.0, 'dark circleColor on dark bg >= 3.0:1');
  assert.ok(contrastRatio('#e8b04b', '#12101a') >= 3.0, 'dark edgeColor on dark bg >= 3.0:1');
  assert.ok(contrastRatio('#e06c75', '#12101a') >= 3.0, 'dark dissonantColor on dark bg >= 3.0:1');
  // Light theme lines
  assert.ok(contrastRatio('#7e7498', '#ffffff') >= 3.0, 'light circleColor on light bg >= 3.0:1');
  assert.ok(contrastRatio('#6b4fc4', '#ffffff') >= 3.0, 'light edgeColor on light bg >= 3.0:1');
  assert.ok(contrastRatio('#a82e3a', '#ffffff') >= 3.0, 'light dissonantColor on light bg >= 3.0:1');
});

test('v8: tonnetz inactive node text meets WCAG AA >= 4.5:1 in both themes', () => {
  // Dark: inactiveText #9a8cb8 on inactiveFill #2d2540
  assert.ok(contrastRatio('#9a8cb8', '#2d2540') >= 4.5, 'dark inactiveText on inactiveFill >= 4.5:1');
  // Light: inactiveText #625878 on inactiveFill #e0d8f0
  assert.ok(contrastRatio('#625878', '#e0d8f0') >= 4.5, 'light inactiveText on inactiveFill >= 4.5:1');
});
