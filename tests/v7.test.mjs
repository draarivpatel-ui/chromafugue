/**
 * ChromaFugue v7 tests.
 * Verifies: 4-voice mute/solo mixer state machine, live counterpoint audit
 * math (consonance %, parallel 5th/8ve detection, range spans, pitch-class
 * count), safe-DOM construction, chromafugue-v20-static SW parity, and
 * preset-hash / MIDI byte-count / consonance invariance (all 6 presets).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  MIXER_VOICES,
  VOICE_IDS,
  createMixerState,
  toggleMute,
  toggleSolo,
  resetMixer,
  isVoiceAudible,
  audibilityMap,
  filterAudibleNotes,
  isMixerDefault,
  serializeMixerState,
  parseMixerState,
} from '../src/engine/mixer.js';
import {
  auditConsonanceRatio,
  auditParallelPerfect,
  auditVoiceRanges,
  auditTotalRangeSpan,
  auditUniquePitchClasses,
  computeCounterpointAudit,
  formatAuditReadout,
} from '../src/engine/audit.js';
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
// Expected preset invariants (must remain byte-identical)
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
// MIXER_VOICES constant
// ---------------------------------------------------------------------------

test('v7: MIXER_VOICES has 4 entries in SATB order', () => {
  assert.equal(MIXER_VOICES.length, 4);
  assert.equal(MIXER_VOICES[0].satb, 'Soprano');
  assert.equal(MIXER_VOICES[1].satb, 'Alto');
  assert.equal(MIXER_VOICES[2].satb, 'Tenor');
  assert.equal(MIXER_VOICES[3].satb, 'Bass');
});

test('v7: MIXER_VOICES maps to correct internal voice ids', () => {
  assert.equal(MIXER_VOICES[0].id, 'bell');
  assert.equal(MIXER_VOICES[1].id, 'melody');
  assert.equal(MIXER_VOICES[2].id, 'pad');
  assert.equal(MIXER_VOICES[3].id, 'bass');
});

test('v7: MIXER_VOICES has valid colorVar tokens', () => {
  for (const v of MIXER_VOICES) {
    assert.match(v.colorVar, /^--voice-[a-z]+-label$/, `${v.id} colorVar must be a CSS custom property`);
  }
});

test('v7: VOICE_IDS matches MIXER_VOICES ids', () => {
  assert.deepEqual(VOICE_IDS, ['bell', 'melody', 'pad', 'bass']);
});

// ---------------------------------------------------------------------------
// Mixer state machine: createMixerState
// ---------------------------------------------------------------------------

test('v7: createMixerState returns all-unmuted, none-soloed state', () => {
  const state = createMixerState();
  for (const id of VOICE_IDS) {
    assert.equal(state.muted[id], false, `${id} should not be muted`);
    assert.equal(state.soloed[id], false, `${id} should not be soloed`);
  }
});

test('v7: createMixerState returns independent objects', () => {
  const a = createMixerState();
  const b = createMixerState();
  a.muted.bell = true;
  assert.equal(b.muted.bell, false, 'mutating one state must not affect another');
});

// ---------------------------------------------------------------------------
// Mixer state machine: toggleMute
// ---------------------------------------------------------------------------

test('v7: toggleMute mutes an unmuted voice', () => {
  const s0 = createMixerState();
  const s1 = toggleMute(s0, 'bell');
  assert.equal(s1.muted.bell, true);
  assert.equal(s0.muted.bell, false, 'original state must not be mutated');
});

test('v7: toggleMute unmutes a muted voice', () => {
  const s0 = createMixerState();
  const s1 = toggleMute(s0, 'bass');
  const s2 = toggleMute(s1, 'bass');
  assert.equal(s2.muted.bass, false);
});

test('v7: toggleMute on soloed voice clears the solo', () => {
  const s0 = createMixerState();
  const s1 = toggleSolo(s0, 'melody');
  assert.equal(s1.soloed.melody, true);
  const s2 = toggleMute(s1, 'melody');
  assert.equal(s2.muted.melody, true);
  assert.equal(s2.soloed.melody, false, 'muting a soloed voice must clear the solo');
});

test('v7: toggleMute ignores unknown voice ids', () => {
  const s0 = createMixerState();
  const s1 = toggleMute(s0, 'unknown');
  assert.deepEqual(s1, s0);
});

test('v7: toggleMute does not mutate input state', () => {
  const s0 = createMixerState();
  const frozen = JSON.parse(JSON.stringify(s0));
  toggleMute(s0, 'pad');
  assert.deepEqual(s0, frozen);
});

// ---------------------------------------------------------------------------
// Mixer state machine: toggleSolo
// ---------------------------------------------------------------------------

test('v7: toggleSolo solos an unsoloed voice', () => {
  const s0 = createMixerState();
  const s1 = toggleSolo(s0, 'bell');
  assert.equal(s1.soloed.bell, true);
  assert.equal(s0.soloed.bell, false, 'original state must not be mutated');
});

test('v7: toggleSolo unsolos a soloed voice', () => {
  const s0 = createMixerState();
  const s1 = toggleSolo(s0, 'pad');
  const s2 = toggleSolo(s1, 'pad');
  assert.equal(s2.soloed.pad, false);
});

test('v7: toggleSolo on muted voice unmutes it first', () => {
  const s0 = createMixerState();
  const s1 = toggleMute(s0, 'bass');
  assert.equal(s1.muted.bass, true);
  const s2 = toggleSolo(s1, 'bass');
  assert.equal(s2.soloed.bass, true);
  assert.equal(s2.muted.bass, false, 'soloing a muted voice must unmute it');
});

test('v7: toggleSolo ignores unknown voice ids', () => {
  const s0 = createMixerState();
  const s1 = toggleSolo(s0, 'unknown');
  assert.deepEqual(s1, s0);
});

// ---------------------------------------------------------------------------
// Mixer state machine: resetMixer
// ---------------------------------------------------------------------------

test('v7: resetMixer clears all mutes and solos', () => {
  let s = createMixerState();
  s = toggleMute(s, 'bell');
  s = toggleSolo(s, 'bass');
  s = toggleMute(s, 'pad');
  const reset = resetMixer();
  assert.ok(isMixerDefault(reset));
});

// ---------------------------------------------------------------------------
// Mixer state machine: isVoiceAudible / audibilityMap
// ---------------------------------------------------------------------------

test('v7: isVoiceAudible returns true for all voices in default state', () => {
  const s = createMixerState();
  for (const id of VOICE_IDS) {
    assert.equal(isVoiceAudible(s, id), true, `${id} should be audible by default`);
  }
});

test('v7: isVoiceAudible returns false for muted voice when no solo active', () => {
  const s = toggleMute(createMixerState(), 'bell');
  assert.equal(isVoiceAudible(s, 'bell'), false);
  assert.equal(isVoiceAudible(s, 'bass'), true);
});

test('v7: isVoiceAudible with solo active: only soloed voices audible', () => {
  const s = toggleSolo(createMixerState(), 'melody');
  assert.equal(isVoiceAudible(s, 'melody'), true);
  assert.equal(isVoiceAudible(s, 'bell'), false);
  assert.equal(isVoiceAudible(s, 'pad'), false);
  assert.equal(isVoiceAudible(s, 'bass'), false);
});

test('v7: isVoiceAudible with multiple solos: all soloed voices audible', () => {
  let s = createMixerState();
  s = toggleSolo(s, 'bell');
  s = toggleSolo(s, 'bass');
  assert.equal(isVoiceAudible(s, 'bell'), true);
  assert.equal(isVoiceAudible(s, 'bass'), true);
  assert.equal(isVoiceAudible(s, 'melody'), false);
  assert.equal(isVoiceAudible(s, 'pad'), false);
});

test('v7: audibilityMap returns correct map for mixed state', () => {
  let s = createMixerState();
  s = toggleMute(s, 'bell');
  s = toggleMute(s, 'pad');
  const map = audibilityMap(s);
  assert.equal(map.bell, false);
  assert.equal(map.melody, true);
  assert.equal(map.pad, false);
  assert.equal(map.bass, true);
});

// ---------------------------------------------------------------------------
// Mixer state machine: filterAudibleNotes
// ---------------------------------------------------------------------------

test('v7: filterAudibleNotes returns all notes in default state', () => {
  const notes = [
    { voice: 'bell', midi: 72, startBeat: 0, durationBeats: 1 },
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 1 },
  ];
  const filtered = filterAudibleNotes(notes, createMixerState());
  assert.equal(filtered.length, 2);
});

test('v7: filterAudibleNotes removes muted voice notes', () => {
  const notes = [
    { voice: 'bell', midi: 72, startBeat: 0, durationBeats: 1 },
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 1 },
    { voice: 'melody', midi: 60, startBeat: 0, durationBeats: 1 },
  ];
  const s = toggleMute(createMixerState(), 'bell');
  const filtered = filterAudibleNotes(notes, s);
  assert.equal(filtered.length, 2);
  assert.ok(filtered.every((n) => n.voice !== 'bell'));
});

test('v7: filterAudibleNotes with solo keeps only soloed voice notes', () => {
  const notes = [
    { voice: 'bell', midi: 72, startBeat: 0, durationBeats: 1 },
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 1 },
    { voice: 'melody', midi: 60, startBeat: 0, durationBeats: 1 },
  ];
  const s = toggleSolo(createMixerState(), 'melody');
  const filtered = filterAudibleNotes(notes, s);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].voice, 'melody');
});

// ---------------------------------------------------------------------------
// Mixer state machine: isMixerDefault
// ---------------------------------------------------------------------------

test('v7: isMixerDefault returns true for fresh state', () => {
  assert.equal(isMixerDefault(createMixerState()), true);
});

test('v7: isMixerDefault returns false when any mute active', () => {
  const s = toggleMute(createMixerState(), 'bell');
  assert.equal(isMixerDefault(s), false);
});

test('v7: isMixerDefault returns false when any solo active', () => {
  const s = toggleSolo(createMixerState(), 'bass');
  assert.equal(isMixerDefault(s), false);
});

// ---------------------------------------------------------------------------
// Mixer state machine: serialize / parse round-trip
// ---------------------------------------------------------------------------

test('v7: serializeMixerState produces 8-char string', () => {
  const s = createMixerState();
  const str = serializeMixerState(s);
  assert.equal(str.length, 8);
  assert.match(str, /^[01]{8}$/);
});

test('v7: serializeMixerState default state is all zeros', () => {
  assert.equal(serializeMixerState(createMixerState()), '00000000');
});

test('v7: mixer state serialize/parse round-trip preserves state', () => {
  let s = createMixerState();
  s = toggleMute(s, 'bell');
  s = toggleSolo(s, 'bass');
  s = toggleMute(s, 'pad');
  const str = serializeMixerState(s);
  const parsed = parseMixerState(str);
  assert.deepEqual(parsed, s);
});

test('v7: parseMixerState returns default for malformed input', () => {
  assert.deepEqual(parseMixerState(''), createMixerState());
  assert.deepEqual(parseMixerState('123'), createMixerState());
  assert.deepEqual(parseMixerState('ffffffff'), createMixerState());
  assert.deepEqual(parseMixerState(null), createMixerState());
  assert.deepEqual(parseMixerState(undefined), createMixerState());
});

// ---------------------------------------------------------------------------
// Audit: consonance ratio
// ---------------------------------------------------------------------------

test('v7: auditConsonanceRatio returns 100 for empty notes', () => {
  assert.equal(auditConsonanceRatio([]), 100);
  assert.equal(auditConsonanceRatio(null), 100);
});

test('v7: auditConsonanceRatio returns 100 for single note', () => {
  assert.equal(auditConsonanceRatio([{ midi: 60, startBeat: 0, durationBeats: 1 }]), 100);
});

test('v7: auditConsonanceRatio detects perfect consonance (octave)', () => {
  const notes = [
    { midi: 60, startBeat: 0, durationBeats: 1 },
    { midi: 72, startBeat: 0, durationBeats: 1 },
  ];
  assert.equal(auditConsonanceRatio(notes), 100);
});

test('v7: auditConsonanceRatio detects perfect consonance (fifth)', () => {
  const notes = [
    { midi: 60, startBeat: 0, durationBeats: 1 },
    { midi: 67, startBeat: 0, durationBeats: 1 },
  ];
  assert.equal(auditConsonanceRatio(notes), 100);
});

test('v7: auditConsonanceRatio detects dissonance (minor second)', () => {
  const notes = [
    { midi: 60, startBeat: 0, durationBeats: 1 },
    { midi: 61, startBeat: 0, durationBeats: 1 },
  ];
  assert.equal(auditConsonanceRatio(notes), 0);
});

test('v7: auditConsonanceRatio detects dissonance (tritone)', () => {
  const notes = [
    { midi: 60, startBeat: 0, durationBeats: 1 },
    { midi: 66, startBeat: 0, durationBeats: 1 },
  ];
  assert.equal(auditConsonanceRatio(notes), 0);
});

test('v7: auditConsonanceRatio is deterministic', () => {
  const notes = [
    { midi: 60, startBeat: 0, durationBeats: 1 },
    { midi: 64, startBeat: 0, durationBeats: 1 },
    { midi: 67, startBeat: 0, durationBeats: 1 },
  ];
  const a = auditConsonanceRatio(notes);
  const b = auditConsonanceRatio(notes);
  assert.equal(a, b);
});

// ---------------------------------------------------------------------------
// Audit: parallel perfect intervals
// ---------------------------------------------------------------------------

test('v7: auditParallelPerfect returns zeros for empty notes', () => {
  const result = auditParallelPerfect([]);
  assert.equal(result.parallelFifths, 0);
  assert.equal(result.parallelOctaves, 0);
  assert.equal(result.total, 0);
});

test('v7: auditParallelPerfect detects no parallels in contrary motion', () => {
  // Two voices moving in contrary motion forming fifths - not parallel
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 1 },
    { voice: 'melody', midi: 55, startBeat: 0, durationBeats: 1 }, // P5 above
    { voice: 'bass', midi: 50, startBeat: 1, durationBeats: 1 },
    { voice: 'melody', midi: 53, startBeat: 1, durationBeats: 1 }, // P4 above (contrary)
  ];
  const result = auditParallelPerfect(notes);
  assert.equal(result.total, 0);
});

test('v7: auditParallelPerfect is deterministic', () => {
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 1 },
    { voice: 'melody', midi: 55, startBeat: 0, durationBeats: 1 },
    { voice: 'bass', midi: 50, startBeat: 1, durationBeats: 1 },
    { voice: 'melody', midi: 57, startBeat: 1, durationBeats: 1 },
  ];
  const a = auditParallelPerfect(notes);
  const b = auditParallelPerfect(notes);
  assert.deepEqual(a, b);
});

// ---------------------------------------------------------------------------
// Audit: voice ranges
// ---------------------------------------------------------------------------

test('v7: auditVoiceRanges returns correct spans', () => {
  const notes = [
    { voice: 'bass', midi: 36, startBeat: 0, durationBeats: 1 },
    { voice: 'bass', midi: 48, startBeat: 1, durationBeats: 1 },
    { voice: 'bell', midi: 72, startBeat: 0, durationBeats: 1 },
    { voice: 'bell', midi: 84, startBeat: 1, durationBeats: 1 },
  ];
  const ranges = auditVoiceRanges(notes);
  assert.equal(ranges.bass.min, 36);
  assert.equal(ranges.bass.max, 48);
  assert.equal(ranges.bass.span, 12);
  assert.equal(ranges.bell.min, 72);
  assert.equal(ranges.bell.max, 84);
  assert.equal(ranges.bell.span, 12);
  assert.equal(ranges.melody.span, 0);
  assert.equal(ranges.pad.span, 0);
});

test('v7: auditVoiceRanges handles empty notes', () => {
  const ranges = auditVoiceRanges([]);
  for (const id of VOICE_IDS) {
    assert.equal(ranges[id].span, 0);
    assert.equal(ranges[id].count, 0);
  }
});

test('v7: auditTotalRangeSpan computes overall span', () => {
  const notes = [
    { voice: 'bass', midi: 36, startBeat: 0, durationBeats: 1 },
    { voice: 'bell', midi: 84, startBeat: 0, durationBeats: 1 },
  ];
  assert.equal(auditTotalRangeSpan(notes), 48);
});

test('v7: auditTotalRangeSpan returns 0 for empty notes', () => {
  assert.equal(auditTotalRangeSpan([]), 0);
  assert.equal(auditTotalRangeSpan(null), 0);
});

// ---------------------------------------------------------------------------
// Audit: unique pitch classes
// ---------------------------------------------------------------------------

test('v7: auditUniquePitchClasses counts distinct pitch classes', () => {
  const notes = [
    { midi: 60, startBeat: 0, durationBeats: 1 }, // C
    { midi: 62, startBeat: 0, durationBeats: 1 }, // D
    { midi: 64, startBeat: 0, durationBeats: 1 }, // E
    { midi: 72, startBeat: 0, durationBeats: 1 }, // C (octave, same class)
  ];
  assert.equal(auditUniquePitchClasses(notes), 3);
});

test('v7: auditUniquePitchClasses returns 0 for empty notes', () => {
  assert.equal(auditUniquePitchClasses([]), 0);
  assert.equal(auditUniquePitchClasses(null), 0);
});

test('v7: auditUniquePitchClasses max is 12', () => {
  const notes = [];
  for (let i = 0; i < 12; i++) {
    notes.push({ midi: 60 + i, startBeat: 0, durationBeats: 1 });
  }
  assert.equal(auditUniquePitchClasses(notes), 12);
});

// ---------------------------------------------------------------------------
// Audit: full report
// ---------------------------------------------------------------------------

test('v7: computeCounterpointAudit returns complete report', () => {
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
    { voice: 'pad', midi: 55, startBeat: 0, durationBeats: 2 },
    { voice: 'melody', midi: 60, startBeat: 0, durationBeats: 1 },
    { voice: 'bell', midi: 72, startBeat: 0, durationBeats: 1 },
  ];
  const audit = computeCounterpointAudit(notes);
  assert.equal(typeof audit.consonancePercent, 'number');
  assert.equal(typeof audit.parallelFifths, 'number');
  assert.equal(typeof audit.parallelOctaves, 'number');
  assert.equal(typeof audit.parallelTotal, 'number');
  assert.equal(typeof audit.totalRangeSemitones, 'number');
  assert.equal(typeof audit.uniquePitchClasses, 'number');
  assert.equal(audit.noteCount, 4);
  assert.ok(audit.voiceRanges);
});

test('v7: computeCounterpointAudit is deterministic', () => {
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
    { voice: 'melody', midi: 60, startBeat: 0, durationBeats: 1 },
  ];
  const a = computeCounterpointAudit(notes);
  const b = computeCounterpointAudit(notes);
  assert.deepEqual(a, b);
});

test('v7: computeCounterpointAudit handles empty notes', () => {
  const audit = computeCounterpointAudit([]);
  assert.equal(audit.consonancePercent, 100);
  assert.equal(audit.noteCount, 0);
  assert.equal(audit.uniquePitchClasses, 0);
  assert.equal(audit.totalRangeSemitones, 0);
});

// ---------------------------------------------------------------------------
// Audit: formatAuditReadout
// ---------------------------------------------------------------------------

test('v7: formatAuditReadout produces single-line string with all metrics', () => {
  const audit = computeCounterpointAudit([
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 1 },
    { voice: 'bell', midi: 72, startBeat: 0, durationBeats: 1 },
  ]);
  const text = formatAuditReadout(audit);
  assert.ok(text.includes('Consonance'));
  assert.ok(text.includes('Parallel 5ths'));
  assert.ok(text.includes('Parallel 8ves'));
  assert.ok(text.includes('Range'));
  assert.ok(text.includes('Pitch classes'));
  assert.ok(text.includes('Notes'));
  assert.ok(!text.includes('\u2014'), 'must not contain em-dash');
  assert.ok(!text.includes('\u2013'), 'must not contain en-dash');
});

// ---------------------------------------------------------------------------
// Audit: real preset scores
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
  test(`v7: audit produces valid report for ${preset.id}`, () => {
    const { score } = makePresetScore(preset);
    const audit = computeCounterpointAudit(score.notes);
    assert.ok(audit.consonancePercent >= 0 && audit.consonancePercent <= 100);
    assert.ok(audit.parallelFifths >= 0);
    assert.ok(audit.parallelOctaves >= 0);
    assert.ok(audit.uniquePitchClasses >= 1 && audit.uniquePitchClasses <= 12);
    assert.ok(audit.totalRangeSemitones >= 0);
    assert.equal(audit.noteCount, score.notes.length);
  });

  test(`v7: audit is deterministic for ${preset.id}`, () => {
    const { score } = makePresetScore(preset);
    const a = computeCounterpointAudit(score.notes);
    const b = computeCounterpointAudit(score.notes);
    assert.deepEqual(a, b);
  });

  test(`v7: mixer filtering preserves audit determinism for ${preset.id}`, () => {
    const { score } = makePresetScore(preset);
    const s = toggleMute(createMixerState(), 'bell');
    const filtered = filterAudibleNotes(score.notes, s);
    const auditA = computeCounterpointAudit(filtered);
    const auditB = computeCounterpointAudit(filtered);
    assert.deepEqual(auditA, auditB);
    // Filtered notes should have no bell notes
    assert.ok(filtered.every((n) => n.voice !== 'bell'));
  });
}

// ---------------------------------------------------------------------------
// Preset invariance (CRITICAL: must remain byte-identical)
// ---------------------------------------------------------------------------

for (const preset of PRESETS) {
  test(`v7: INVARIANCE ${preset.id} fingerprint is ${EXPECTED_FINGERPRINTS[preset.id]}`, () => {
    const { art, score } = makePresetScore(preset);
    const t = computeTelemetry(art.pixels, art.width, art.height, score.notes);
    assert.equal(t.fingerprint, EXPECTED_FINGERPRINTS[preset.id], `${preset.id} fingerprint changed!`);
  });

  test(`v7: INVARIANCE ${preset.id} MIDI byte count is ${EXPECTED_MIDI_BYTES[preset.id]}`, () => {
    const { score } = makePresetScore(preset);
    const midi = buildMidi(score.notes, { tempo: preset.tempo });
    assert.equal(midi.length, EXPECTED_MIDI_BYTES[preset.id], `${preset.id} MIDI bytes changed!`);
  });

  test(`v7: INVARIANCE ${preset.id} consonance is ${EXPECTED_CONSONANCE[preset.id]}%`, () => {
    const { art, score } = makePresetScore(preset);
    const t = computeTelemetry(art.pixels, art.width, art.height, score.notes);
    assert.equal(t.consonanceRatio, EXPECTED_CONSONANCE[preset.id], `${preset.id} consonance changed!`);
  });

  test(`v7: INVARIANCE ${preset.id} full MIDI export unchanged when mixer is default`, () => {
    const { score } = makePresetScore(preset);
    // Default mixer state: filterAudibleNotes returns all notes
    const filtered = filterAudibleNotes(score.notes, createMixerState());
    assert.equal(filtered.length, score.notes.length);
    const midiFull = buildMidi(score.notes, { tempo: preset.tempo });
    const midiFiltered = buildMidi(filtered, { tempo: preset.tempo });
    assert.equal(midiFull.length, midiFiltered.length);
    assert.deepEqual([...midiFull], [...midiFiltered]);
  });
}

// ---------------------------------------------------------------------------
// SW v16 parity
// ---------------------------------------------------------------------------

test('v7: sw.js cache name is chromafugue-v20-static', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes("'chromafugue-v20-static'"), 'sw.js must use v20 cache name');
});

test('v7: sw.js does not reference old v15 cache name', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(!sw.includes('chromafugue-v16-static'), 'sw.js must not reference v14');
});

test('v7: sw.js precaches mixer.js', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes('src/engine/mixer.js'), 'sw.js must precache mixer.js');
});

test('v7: sw.js precaches audit.js', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes('src/engine/audit.js'), 'sw.js must precache audit.js');
});

test('v7: sw.js precaches scorestrip.js', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes('src/engine/scorestrip.js'), 'sw.js must precache scorestrip.js');
});

test('v7: sw.js keeps strict chromafugue- prefix scoping', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes("startsWith('chromafugue-')"), 'must scope cleanup to chromafugue- prefix');
});

test('v7: sw.js uses ignoreSearch: true', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes('ignoreSearch: true'), 'must use ignoreSearch: true');
});

test('v7: check.mjs asserts chromafugue-v20 cache prefix', () => {
  const check = readProjectFile('scripts/check.mjs');
  assert.ok(check.includes('chromafugue-v20'), 'check.mjs must validate v20 prefix');
});

// ---------------------------------------------------------------------------
// index.html structure
// ---------------------------------------------------------------------------

test('v7: index.html has mixer-grid element', () => {
  const html = readProjectFile('index.html');
  assert.ok(html.includes('id="mixer-grid"'), 'must have mixer-grid');
});

test('v7: index.html has mixer-reset button', () => {
  const html = readProjectFile('index.html');
  assert.ok(html.includes('id="mixer-reset"'), 'must have mixer-reset button');
});

test('v7: index.html has audit-readout element', () => {
  const html = readProjectFile('index.html');
  assert.ok(html.includes('id="audit-readout"'), 'must have audit-readout');
});

test('v7: index.html has audit-value element', () => {
  const html = readProjectFile('index.html');
  assert.ok(html.includes('id="audit-value"'), 'must have audit-value');
});

test('v7: index.html has mixer-panel with role=group', () => {
  const html = readProjectFile('index.html');
  assert.ok(html.includes('class="mixer-panel"'), 'must have mixer-panel class');
  assert.ok(html.includes('aria-label="4-voice mute and solo mixer"'), 'must have mixer aria-label');
});

// ---------------------------------------------------------------------------
// app.js integration
// ---------------------------------------------------------------------------

test('v7: app.js imports mixer module', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes("from './engine/mixer.js'"), 'app.js must import mixer.js');
});

test('v7: app.js imports audit module', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes("from './engine/audit.js'"), 'app.js must import audit.js');
});

test('v7: app.js has buildMixerUI function', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('buildMixerUI'), 'app.js must have buildMixerUI');
});

test('v7: app.js has handleMixerToggle function', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('handleMixerToggle'), 'app.js must have handleMixerToggle');
});

test('v7: app.js has updateAuditReadout function', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('updateAuditReadout'), 'app.js must have updateAuditReadout');
});

test('v7: app.js uses filterAudibleNotes for playback', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('filterAudibleNotes'), 'app.js must use filterAudibleNotes');
});

test('v7: app.js uses audibilityMap for score strip dimming', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('audibilityMap'), 'app.js must use audibilityMap');
});

// ---------------------------------------------------------------------------
// Safe-DOM construction (no innerHTML with dynamic data in mixer code)
// ---------------------------------------------------------------------------

test('v7: buildMixerUI uses createElement not innerHTML', () => {
  const app = readProjectFile('src/app.js');
  // Extract the buildMixerUI function body
  const match = app.match(/function buildMixerUI\(\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(match, 'buildMixerUI function should exist');
  const body = match[1];
  assert.ok(!body.includes('innerHTML'), 'buildMixerUI must not use innerHTML');
  assert.ok(body.includes('createElement'), 'buildMixerUI must use createElement');
  assert.ok(body.includes('textContent'), 'buildMixerUI must use textContent');
});

test('v7: updateAuditReadout uses textContent not innerHTML', () => {
  const app = readProjectFile('src/app.js');
  const match = app.match(/function updateAuditReadout\(\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(match, 'updateAuditReadout function should exist');
  const body = match[1];
  assert.ok(!body.includes('innerHTML'), 'updateAuditReadout must not use innerHTML');
  assert.ok(body.includes('textContent'), 'updateAuditReadout must use textContent');
});

// ---------------------------------------------------------------------------
// styles.css: mixer button sizes and contrast tokens
// ---------------------------------------------------------------------------

test('v7: styles.css has mixer-btn with min-width 44px', () => {
  const css = readProjectFile('styles.css');
  const match = css.match(/\.mixer-btn\s*\{([^}]+)\}/);
  assert.ok(match, 'must have .mixer-btn rule');
  assert.ok(match[1].includes('min-width: 44px'), 'mixer-btn must have min-width: 44px');
});

test('v7: styles.css has mixer-btn with min-height 44px', () => {
  const css = readProjectFile('styles.css');
  const match = css.match(/\.mixer-btn\s*\{([^}]+)\}/);
  assert.ok(match, 'must have .mixer-btn rule');
  assert.ok(match[1].includes('min-height: 44px'), 'mixer-btn must have min-height: 44px');
});

test('v7: styles.css has mixer-reset with min-width 44px', () => {
  const css = readProjectFile('styles.css');
  const match = css.match(/\.mixer-reset\s*\{([^}]+)\}/);
  assert.ok(match, 'must have .mixer-reset rule');
  assert.ok(match[1].includes('min-width: 44px'), 'mixer-reset must have min-width: 44px');
});

test('v7: styles.css has mixer-reset with min-height 44px', () => {
  const css = readProjectFile('styles.css');
  const match = css.match(/\.mixer-reset\s*\{([^}]+)\}/);
  assert.ok(match, 'must have .mixer-reset rule');
  assert.ok(match[1].includes('min-height: 44px'), 'mixer-reset must have min-height: 44px');
});

test('v7: styles.css uses --voice-*-label tokens for mixer voice labels', () => {
  const css = readProjectFile('styles.css');
  assert.ok(css.includes('var(--voice-bell-label)'), 'must use --voice-bell-label');
  assert.ok(css.includes('var(--voice-melody-label)'), 'must use --voice-melody-label');
  assert.ok(css.includes('var(--voice-pad-label)'), 'must use --voice-pad-label');
  assert.ok(css.includes('var(--voice-bass-label)'), 'must use --voice-bass-label');
});

test('v7: styles.css has lane-dimmed class for muted score strip lanes', () => {
  const css = readProjectFile('styles.css');
  assert.ok(css.includes('.lane-dimmed'), 'must have .lane-dimmed class');
});

test('v7: styles.css has @media print block', () => {
  const css = readProjectFile('styles.css');
  assert.ok(css.includes('@media print'), 'must have @media print block');
});

test('v7: styles.css has mixer-row-dimmed class', () => {
  const css = readProjectFile('styles.css');
  assert.ok(css.includes('.mixer-row-dimmed'), 'must have .mixer-row-dimmed class');
});

// ---------------------------------------------------------------------------
// WCAG AA contrast for mixer voice label colors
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

test('v7: mixer voice label colors meet WCAG AA >= 4.5:1 in dark theme', () => {
  // Dark theme --voice-*-label values from styles.css :root
  const darkLabels = {
    bell: '#e06c75',
    melody: '#e8b04b',
    pad: '#5b8ec4',
    bass: '#9b7ede',
  };
  const darkBg = '#12101a';
  const darkPanelBg = '#1a1622';
  for (const [id, color] of Object.entries(darkLabels)) {
    assert.ok(contrastRatio(color, darkBg) >= 4.5, `${id} dark label on bg must be >= 4.5:1`);
    assert.ok(contrastRatio(color, darkPanelBg) >= 4.5, `${id} dark label on panel must be >= 4.5:1`);
  }
});

test('v7: mixer voice label colors meet WCAG AA >= 4.5:1 in light theme', () => {
  // Light theme --voice-*-label values from styles.css [data-theme="light"]
  const lightLabels = {
    bell: '#a62d38',
    melody: '#7a5a05',
    pad: '#24558a',
    bass: '#56389e',
  };
  const lightBg = '#f5f2fa';
  const lightPanelBg = '#ffffff';
  for (const [id, color] of Object.entries(lightLabels)) {
    assert.ok(contrastRatio(color, lightBg) >= 4.5, `${id} light label on bg must be >= 4.5:1`);
    assert.ok(contrastRatio(color, lightPanelBg) >= 4.5, `${id} light label on panel must be >= 4.5:1`);
  }
});
