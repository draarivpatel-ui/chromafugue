/**
 * ChromaFugue v13 tests.
 * Verifies the 4-Voice Choir Solo/Mute Strip + Live Stained-Glass
 * Voice Spotlight upgrade:
 * - Choir voice descriptors (SATB order, pigment colors, keyboard shortcuts)
 * - Choir state machine (solo/mute pill activation, Shift+click inversion,
 *   All-voices restore, mode toggle, input immutability)
 * - Keyboard shortcut mapping (1-4 toggle voice, 0 restore all, unmapped
 *   keys and non-string input return null)
 * - Live interval/consonance classifier (P1/m3/M3/P4/P5/m6/M6 consonant
 *   vs m2/M2/TT/m7/M7 dissonant, octave compound folding)
 * - Live sonority classifier from real active note pitches at the playhead
 *   (mixer-aware: muted/soloed-out voices excluded)
 * - Stained-glass spotlight model (bloom/dim per voice, intensity, anySolo)
 * - Format readout (pure ASCII, zero em/en dashes)
 * - SW chromafugue-v19-static parity and choir.js precache
 * - app.js wiring (choir imports, keyboard handler, gain ramp constant,
 *   per-voice gain routing in playNote)
 * - index.html choir strip structure and styles.css 44px tap targets
 * - PRESET INVARIANCE: all 6 FNV-1a fingerprints and MIDI byte counts
 *   remain byte-identical (choir solo/mute never alters the canonical
 *   score, MIDI export, or fingerprint)
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PRESETS } from '../src/engine/presets.js';
import { generateArtwork } from '../src/engine/generators.js';
import { sonify } from '../src/engine/sonifier.js';
import { computeTelemetry } from '../src/engine/harmony.js';
import { buildMidi } from '../src/engine/export.js';
import { createMixerState, toggleMute, toggleSolo, resetMixer } from '../src/engine/mixer.js';
import {
  CHOIR_VOICES,
  CHOIR_VOICE_IDS,
  CHOIR_SHORTCUTS,
  CHOIR_GAIN_RAMP_SECONDS,
  INTERVAL_NAMES,
  CONSONANT_INTERVAL_CLASSES,
  DISSONANT_INTERVAL_CLASSES,
  classifyLiveInterval,
  classifyLiveSonority,
  createChoirState,
  activateChoirPill,
  toggleChoirMode,
  resolveChoirShortcut,
  computeSpotlightModel,
  formatChoirIntervalReadout,
} from '../src/engine/choir.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function readProjectFile(rel) {
  return readFileSync(join(ROOT, rel), 'utf-8');
}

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

// ---------------------------------------------------------------------------
// Choir voice descriptors
// ---------------------------------------------------------------------------

test('v13: CHOIR_VOICES has exactly 4 voices in SATB order', () => {
  assert.equal(CHOIR_VOICES.length, 4);
  assert.deepEqual(
    CHOIR_VOICES.map((v) => v.satb),
    ['Soprano', 'Alto', 'Tenor', 'Bass']
  );
});

test('v13: CHOIR_VOICES ids map to internal voice ids', () => {
  assert.deepEqual(CHOIR_VOICE_IDS, ['bell', 'melody', 'pad', 'bass']);
});

test('v13: each choir voice has a distinct pigment color', () => {
  const pigments = CHOIR_VOICES.map((v) => v.pigment);
  assert.equal(new Set(pigments).size, 4, 'all 4 pigments must be distinct');
  for (const p of pigments) {
    assert.match(p, /^#[0-9a-f]{6}$/i, `pigment ${p} must be a hex color`);
  }
});

test('v13: each choir voice has a keyboard shortcut 1-4', () => {
  assert.deepEqual(
    CHOIR_VOICES.map((v) => v.shortcut),
    ['1', '2', '3', '4']
  );
});

test('v13: CHOIR_SHORTCUTS maps 1-4 to voices and 0 to all', () => {
  assert.equal(CHOIR_SHORTCUTS['1'], 'bell');
  assert.equal(CHOIR_SHORTCUTS['2'], 'melody');
  assert.equal(CHOIR_SHORTCUTS['3'], 'pad');
  assert.equal(CHOIR_SHORTCUTS['4'], 'bass');
  assert.equal(CHOIR_SHORTCUTS['0'], 'all');
});

test('v13: CHOIR_GAIN_RAMP_SECONDS is 0.015 (15ms click-free ramp)', () => {
  assert.equal(CHOIR_GAIN_RAMP_SECONDS, 0.015);
});

// ---------------------------------------------------------------------------
// Keyboard shortcut resolution
// ---------------------------------------------------------------------------

test('v13: resolveChoirShortcut maps keys 1-4 to voice ids', () => {
  assert.equal(resolveChoirShortcut('1'), 'bell');
  assert.equal(resolveChoirShortcut('2'), 'melody');
  assert.equal(resolveChoirShortcut('3'), 'pad');
  assert.equal(resolveChoirShortcut('4'), 'bass');
});

test('v13: resolveChoirShortcut maps key 0 to all', () => {
  assert.equal(resolveChoirShortcut('0'), 'all');
});

test('v13: resolveChoirShortcut returns null for unmapped keys', () => {
  assert.equal(resolveChoirShortcut('5'), null);
  assert.equal(resolveChoirShortcut('a'), null);
  assert.equal(resolveChoirShortcut('Enter'), null);
  assert.equal(resolveChoirShortcut(' '), null);
  assert.equal(resolveChoirShortcut(''), null);
});

test('v13: resolveChoirShortcut returns null for non-string input', () => {
  assert.equal(resolveChoirShortcut(null), null);
  assert.equal(resolveChoirShortcut(undefined), null);
  assert.equal(resolveChoirShortcut(1), null);
  assert.equal(resolveChoirShortcut({}), null);
});

// ---------------------------------------------------------------------------
// Interval classifier
// ---------------------------------------------------------------------------

test('v13: INTERVAL_NAMES has 12 entries in chromatic order', () => {
  assert.equal(INTERVAL_NAMES.length, 12);
  assert.deepEqual(INTERVAL_NAMES, [
    'P1', 'm2', 'M2', 'm3', 'M3', 'P4', 'TT', 'P5', 'm6', 'M6', 'm7', 'M7',
  ]);
});

test('v13: consonant interval classes are P1/m3/M3/P4/P5/m6/M6', () => {
  assert.deepEqual([...CONSONANT_INTERVAL_CLASSES].sort((a, b) => a - b), [0, 3, 4, 5, 7, 8, 9]);
});

test('v13: dissonant interval classes are m2/M2/TT/m7/M7', () => {
  assert.deepEqual([...DISSONANT_INTERVAL_CLASSES].sort((a, b) => a - b), [1, 2, 6, 10, 11]);
});

test('v13: classifyLiveInterval classifies all 12 semitone classes correctly', () => {
  const expected = [
    { s: 0,  name: 'P1', consonant: true  },
    { s: 1,  name: 'm2', consonant: false },
    { s: 2,  name: 'M2', consonant: false },
    { s: 3,  name: 'm3', consonant: true  },
    { s: 4,  name: 'M3', consonant: true  },
    { s: 5,  name: 'P4', consonant: true  },
    { s: 6,  name: 'TT', consonant: false },
    { s: 7,  name: 'P5', consonant: true  },
    { s: 8,  name: 'm6', consonant: true  },
    { s: 9,  name: 'M6', consonant: true  },
    { s: 10, name: 'm7', consonant: false },
    { s: 11, name: 'M7', consonant: false },
  ];
  for (const { s, name, consonant } of expected) {
    const r = classifyLiveInterval(s);
    assert.equal(r.name, name, `semitones=${s} name`);
    assert.equal(r.consonant, consonant, `semitones=${s} consonant`);
    assert.equal(r.semitonesMod12, s, `semitones=${s} mod12`);
  }
});

test('v13: classifyLiveInterval folds octave compound intervals', () => {
  // 12 semitones = octave = P8 (P2-3: distinct from true unison P1)
  assert.equal(classifyLiveInterval(12).name, 'P8');
  assert.equal(classifyLiveInterval(12).consonant, true);
  // 19 semitones = octave + P5 = P5
  assert.equal(classifyLiveInterval(19).name, 'P5');
  assert.equal(classifyLiveInterval(19).consonant, true);
  // 24 semitones = 2 octaves = P8
  assert.equal(classifyLiveInterval(24).name, 'P8');
  // 13 semitones = octave + m2 = m2
  assert.equal(classifyLiveInterval(13).name, 'm2');
  assert.equal(classifyLiveInterval(13).consonant, false);
});

test('v13: classifyLiveInterval handles negative and float input', () => {
  assert.equal(classifyLiveInterval(-7).name, 'P5');
  assert.equal(classifyLiveInterval(-12).name, 'P8');
  assert.equal(classifyLiveInterval(7.0).name, 'P5');
  assert.equal(classifyLiveInterval(7.4).name, 'P5');
});

test('v13: classifyLiveInterval label strings have no em/en dashes', () => {
  for (let s = 0; s < 12; s++) {
    const r = classifyLiveInterval(s);
    assert.ok(!r.label.includes('\u2014'), `label for ${s} must not contain em-dash (U+2014)`);
    assert.ok(!r.label.includes('\u2013'), `label for ${s} must not contain en-dash (U+2013)`);
  }
});

test('v13: classifyLiveInterval consonant label says Consonant, dissonant says Tension', () => {
  assert.ok(classifyLiveInterval(7).label.includes('Consonant'));
  assert.ok(classifyLiveInterval(0).label.includes('Consonant'));
  assert.ok(classifyLiveInterval(6).label.includes('Tension'));
  assert.ok(classifyLiveInterval(1).label.includes('Tension'));
  assert.ok(classifyLiveInterval(11).label.includes('Tension'));
});

// ---------------------------------------------------------------------------
// Live sonority classifier (from real note pitches at the playhead)
// ---------------------------------------------------------------------------

test('v13: classifyLiveSonority returns null for empty notes', () => {
  const mixer = createMixerState();
  assert.equal(classifyLiveSonority([], 0, mixer), null);
  assert.equal(classifyLiveSonority(null, 0, mixer), null);
});

test('v13: classifyLiveSonority returns null when no voices sound', () => {
  const mixer = createMixerState();
  assert.equal(classifyLiveSonority([], 0, mixer), null);
});

test('v13: classifyLiveSonority returns singleVoice descriptor when 1 voice sounds', () => {
  const mixer = createMixerState();
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
  ];
  const r = classifyLiveSonority(notes, 0, mixer);
  assert.ok(r, 'must return a descriptor');
  assert.equal(r.singleVoice, 'bass');
  assert.equal(r.name, null);
});

test('v13: classifyLiveSonority classifies a perfect fifth between outer voices', () => {
  const mixer = createMixerState();
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
    { voice: 'bell', midi: 55, startBeat: 0, durationBeats: 2 }, // 48+7=55, P5
  ];
  const r = classifyLiveSonority(notes, 0, mixer);
  assert.ok(r, 'must return a sonority');
  assert.equal(r.name, 'P5');
  assert.equal(r.consonant, true);
  assert.deepEqual(r.pairVoices, ['bass', 'bell']);
  assert.equal(r.midiLow, 48);
  assert.equal(r.midiHigh, 55);
});

test('v13: classifyLiveSonority classifies a minor third', () => {
  const mixer = createMixerState();
  const notes = [
    { voice: 'pad', midi: 60, startBeat: 0, durationBeats: 2 },
    { voice: 'melody', midi: 63, startBeat: 0, durationBeats: 2 }, // +3 = m3
  ];
  const r = classifyLiveSonority(notes, 0, mixer);
  assert.equal(r.name, 'm3');
  assert.equal(r.consonant, true);
});

test('v13: classifyLiveSonority classifies a major third', () => {
  const mixer = createMixerState();
  const notes = [
    { voice: 'pad', midi: 60, startBeat: 0, durationBeats: 2 },
    { voice: 'melody', midi: 64, startBeat: 0, durationBeats: 2 }, // +4 = M3
  ];
  const r = classifyLiveSonority(notes, 0, mixer);
  assert.equal(r.name, 'M3');
  assert.equal(r.consonant, true);
});

test('v13: classifyLiveSonority classifies a tritone as dissonant', () => {
  const mixer = createMixerState();
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
    { voice: 'bell', midi: 54, startBeat: 0, durationBeats: 2 }, // +6 = TT
  ];
  const r = classifyLiveSonority(notes, 0, mixer);
  assert.equal(r.name, 'TT');
  assert.equal(r.consonant, false);
});

test('v13: classifyLiveSonority classifies a minor seventh as dissonant', () => {
  const mixer = createMixerState();
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
    { voice: 'bell', midi: 58, startBeat: 0, durationBeats: 2 }, // +10 = m7
  ];
  const r = classifyLiveSonority(notes, 0, mixer);
  assert.equal(r.name, 'm7');
  assert.equal(r.consonant, false);
});

test('v13: classifyLiveSonority respects mute (muted voice excluded)', () => {
  let mixer = createMixerState();
  mixer = toggleMute(mixer, 'bell');
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
    { voice: 'bell', midi: 55, startBeat: 0, durationBeats: 2 },
  ];
  // With bell muted, only bass sounds -> singleVoice descriptor
  const r = classifyLiveSonority(notes, 0, mixer);
  assert.ok(r);
  assert.equal(r.singleVoice, 'bass');
});

test('v13: classifyLiveSonority respects solo (non-soloed voices excluded)', () => {
  let mixer = createMixerState();
  mixer = toggleSolo(mixer, 'bass');
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
    { voice: 'pad', midi: 60, startBeat: 0, durationBeats: 2 },
    { voice: 'bell', midi: 55, startBeat: 0, durationBeats: 2 },
  ];
  // Only bass is soloed -> singleVoice descriptor
  const r = classifyLiveSonority(notes, 0, mixer);
  assert.ok(r);
  assert.equal(r.singleVoice, 'bass');
});

test('v13: classifyLiveSonority uses outer-voice span when 3+ voices sound', () => {
  const mixer = createMixerState();
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
    { voice: 'pad', midi: 55, startBeat: 0, durationBeats: 2 },
    { voice: 'bell', midi: 60, startBeat: 0, durationBeats: 2 }, // 48 to 60 = 12 = P8 (octave)
  ];
  const r = classifyLiveSonority(notes, 0, mixer);
  assert.equal(r.name, 'P8'); // outer span 48->60 = 12 semitones = octave = P8
  assert.equal(r.consonant, true);
  assert.deepEqual(r.pairVoices, ['bass', 'bell']);
});

test('v13: classifyLiveSonority only counts notes sounding at the given beat', () => {
  const mixer = createMixerState();
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 1 },  // ends at beat 1
    { voice: 'bell', midi: 55, startBeat: 2, durationBeats: 1 },   // starts at beat 2
  ];
  // At beat 0: only bass sounds -> singleVoice
  const r0 = classifyLiveSonority(notes, 0, mixer);
  assert.ok(r0);
  assert.equal(r0.singleVoice, 'bass');
  // At beat 1: neither sounds (bass ended, bell not started)
  assert.equal(classifyLiveSonority(notes, 1, mixer), null);
  // At beat 2: only bell sounds -> singleVoice
  const r2 = classifyLiveSonority(notes, 2, mixer);
  assert.ok(r2);
  assert.equal(r2.singleVoice, 'bell');
});

test('v13: classifyLiveSonority is deterministic', () => {
  const mixer = createMixerState();
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 4 },
    { voice: 'pad', midi: 55, startBeat: 0, durationBeats: 4 },
    { voice: 'melody', midi: 64, startBeat: 0, durationBeats: 4 },
    { voice: 'bell', midi: 67, startBeat: 0, durationBeats: 4 },
  ];
  const a = classifyLiveSonority(notes, 1, mixer);
  const b = classifyLiveSonority(notes, 1, mixer);
  assert.deepEqual(a, b);
});

// ---------------------------------------------------------------------------
// Choir state machine
// ---------------------------------------------------------------------------

test('v13: createChoirState defaults to solo mode with clean mixer', () => {
  const s = createChoirState();
  assert.equal(s.mode, 'solo');
  for (const id of CHOIR_VOICE_IDS) {
    assert.equal(s.mixer.muted[id], false);
    assert.equal(s.mixer.soloed[id], false);
  }
});

test('v13: createChoirState accepts mute mode', () => {
  const s = createChoirState('mute');
  assert.equal(s.mode, 'mute');
});

test('v13: createChoirState sanitizes invalid mode to solo', () => {
  const s = createChoirState('invalid');
  assert.equal(s.mode, 'solo');
});

test('v13: activateChoirPill solos a voice in solo mode (plain click)', () => {
  let s = createChoirState('solo');
  s = activateChoirPill(s, 'bell', false);
  assert.equal(s.mixer.soloed.bell, true);
  assert.equal(s.mixer.muted.bell, false);
});

test('v13: activateChoirPill mutes a voice in mute mode (plain click)', () => {
  let s = createChoirState('mute');
  s = activateChoirPill(s, 'bell', false);
  assert.equal(s.mixer.muted.bell, true);
  assert.equal(s.mixer.soloed.bell, false);
});

test('v13: activateChoirPill Shift+click inverts the mode action', () => {
  // Solo mode + Shift = mute
  let s = createChoirState('solo');
  s = activateChoirPill(s, 'bell', true);
  assert.equal(s.mixer.muted.bell, true);
  assert.equal(s.mixer.soloed.bell, false);

  // Mute mode + Shift = solo
  let s2 = createChoirState('mute');
  s2 = activateChoirPill(s2, 'bell', true);
  assert.equal(s2.mixer.soloed.bell, true);
  assert.equal(s2.mixer.muted.bell, false);
});

test('v13: activateChoirPill with target all restores every voice', () => {
  let s = createChoirState('solo');
  s = activateChoirPill(s, 'bell', false);
  s = activateChoirPill(s, 'bass', false);
  assert.equal(s.mixer.soloed.bell, true);
  assert.equal(s.mixer.soloed.bass, true);

  s = activateChoirPill(s, 'all', false);
  for (const id of CHOIR_VOICE_IDS) {
    assert.equal(s.mixer.muted[id], false, `${id} muted after restore`);
    assert.equal(s.mixer.soloed[id], false, `${id} soloed after restore`);
  }
});

test('v13: activateChoirPill with target all works regardless of shift', () => {
  let s = createChoirState('solo');
  s = activateChoirPill(s, 'pad', false);
  s = activateChoirPill(s, 'all', true); // shift held
  for (const id of CHOIR_VOICE_IDS) {
    assert.equal(s.mixer.muted[id], false);
    assert.equal(s.mixer.soloed[id], false);
  }
});

test('v13: activateChoirPill ignores unknown voice ids', () => {
  const s = createChoirState('solo');
  const s2 = activateChoirPill(s, 'unknown-voice', false);
  assert.equal(s2, s, 'unknown voice must return the same state');
});

test('v13: activateChoirPill toggles solo off on second activation', () => {
  let s = createChoirState('solo');
  s = activateChoirPill(s, 'melody', false);
  assert.equal(s.mixer.soloed.melody, true);
  s = activateChoirPill(s, 'melody', false);
  assert.equal(s.mixer.soloed.melody, false);
});

test('v13: activateChoirPill is pure (does not mutate input)', () => {
  const s = createChoirState('solo');
  const frozen = JSON.parse(JSON.stringify(s));
  activateChoirPill(s, 'bell', false);
  assert.deepEqual(s, frozen, 'input state must not be mutated');
});

test('v13: toggleChoirMode flips between solo and mute', () => {
  let s = createChoirState('solo');
  assert.equal(s.mode, 'solo');
  s = toggleChoirMode(s);
  assert.equal(s.mode, 'mute');
  s = toggleChoirMode(s);
  assert.equal(s.mode, 'solo');
});

test('v13: toggleChoirMode preserves mixer state', () => {
  let s = createChoirState('solo');
  s = activateChoirPill(s, 'bell', false);
  const mixerBefore = JSON.parse(JSON.stringify(s.mixer));
  s = toggleChoirMode(s);
  assert.deepEqual(s.mixer, mixerBefore, 'mode toggle must not alter mixer');
});

test('v13: soloing a muted voice unmutes it (mixer rule)', () => {
  let s = createChoirState('mute');
  s = activateChoirPill(s, 'pad', false); // mute pad
  assert.equal(s.mixer.muted.pad, true);
  // Switch to solo mode and solo pad
  s = toggleChoirMode(s);
  s = activateChoirPill(s, 'pad', false); // solo pad (unmutes)
  assert.equal(s.mixer.soloed.pad, true);
  assert.equal(s.mixer.muted.pad, false);
});

test('v13: muting a soloed voice clears the solo (mixer rule)', () => {
  let s = createChoirState('solo');
  s = activateChoirPill(s, 'bass', false); // solo bass
  assert.equal(s.mixer.soloed.bass, true);
  // Switch to mute mode and mute bass
  s = toggleChoirMode(s);
  s = activateChoirPill(s, 'bass', false); // mute bass (clears solo)
  assert.equal(s.mixer.muted.bass, true);
  assert.equal(s.mixer.soloed.bass, false);
});

// ---------------------------------------------------------------------------
// Stained-glass spotlight model
// ---------------------------------------------------------------------------

test('v13: computeSpotlightModel all voices audible by default', () => {
  const mixer = createMixerState();
  const spot = computeSpotlightModel(mixer);
  assert.equal(spot.activeCount, 4);
  assert.equal(spot.anySolo, false);
  assert.equal(spot.spotlightIntensity, 1.0);
  for (const id of CHOIR_VOICE_IDS) {
    assert.equal(spot.voices[id].state, 'bloom');
    assert.equal(spot.voices[id].intensity, 1.0);
  }
});

test('v13: computeSpotlightModel dims a muted voice', () => {
  let mixer = createMixerState();
  mixer = toggleMute(mixer, 'bell');
  const spot = computeSpotlightModel(mixer);
  assert.equal(spot.voices.bell.state, 'dim');
  assert.equal(spot.voices.bell.intensity, 0.15);
  assert.equal(spot.activeCount, 3);
  assert.equal(spot.spotlightIntensity, 0.75);
});

test('v13: computeSpotlightModel dims non-soloed voices when solo is active', () => {
  let mixer = createMixerState();
  mixer = toggleSolo(mixer, 'melody');
  const spot = computeSpotlightModel(mixer);
  assert.equal(spot.anySolo, true);
  assert.equal(spot.voices.melody.state, 'bloom');
  assert.equal(spot.voices.bell.state, 'dim');
  assert.equal(spot.voices.pad.state, 'dim');
  assert.equal(spot.voices.bass.state, 'dim');
  assert.equal(spot.activeCount, 1);
  assert.equal(spot.spotlightIntensity, 0.25);
});

test('v13: computeSpotlightModel reports anySolo correctly', () => {
  let mixer = createMixerState();
  assert.equal(computeSpotlightModel(mixer).anySolo, false);
  mixer = toggleSolo(mixer, 'bass');
  assert.equal(computeSpotlightModel(mixer).anySolo, true);
  mixer = toggleSolo(mixer, 'bass'); // toggle off
  assert.equal(computeSpotlightModel(mixer).anySolo, false);
});

test('v13: computeSpotlightModel spotlight intensity scales with active count', () => {
  let mixer = createMixerState();
  assert.equal(computeSpotlightModel(mixer).spotlightIntensity, 1.0);
  mixer = toggleMute(mixer, 'bell');
  assert.equal(computeSpotlightModel(mixer).spotlightIntensity, 0.75);
  mixer = toggleMute(mixer, 'melody');
  assert.equal(computeSpotlightModel(mixer).spotlightIntensity, 0.5);
  mixer = toggleMute(mixer, 'pad');
  assert.equal(computeSpotlightModel(mixer).spotlightIntensity, 0.25);
  mixer = toggleMute(mixer, 'bass');
  assert.equal(computeSpotlightModel(mixer).spotlightIntensity, 0);
});

test('v13: computeSpotlightModel is deterministic', () => {
  const mixer = createMixerState();
  const a = computeSpotlightModel(mixer);
  const b = computeSpotlightModel(mixer);
  assert.deepEqual(a, b);
});

// ---------------------------------------------------------------------------
// Format readout
// ---------------------------------------------------------------------------

test('v13: formatChoirIntervalReadout returns placeholder for null sonority', () => {
  const s = formatChoirIntervalReadout(null);
  assert.ok(s.length > 0);
  assert.ok(!s.includes('\u2014'));
  assert.ok(!s.includes('\u2013'));
});

test('v13: formatChoirIntervalReadout formats a consonant sonority', () => {
  const sonority = {
    name: 'P5',
    consonant: true,
    label: 'P5 · Consonant',
    pairVoices: ['bass', 'bell'],
    midiLow: 48,
    midiHigh: 55,
  };
  const s = formatChoirIntervalReadout(sonority);
  assert.ok(s.includes('P5'));
  assert.ok(s.includes('Consonant'));
  assert.ok(s.includes('Bass'));
  assert.ok(s.includes('Soprano'));
  assert.ok(!s.includes('-> Resolving'), 'consonant must not show resolving');
});

test('v13: formatChoirIntervalReadout formats a dissonant sonority as Tension (no blind Resolving)', () => {
  const sonority = {
    name: 'm7',
    consonant: false,
    label: 'm7 · Tension',
    pairVoices: ['bass', 'melody'],
    midiLow: 48,
    midiHigh: 58,
  };
  const s = formatChoirIntervalReadout(sonority);
  assert.ok(s.includes('m7'));
  assert.ok(s.includes('Tension'));
  assert.ok(!s.includes('-> Resolving'), 'P2-1: must not blindly append -> Resolving');
});

test('v13: formatChoirIntervalReadout output has no em/en dashes', () => {
  const inputs = [
    null,
    { name: 'P1', consonant: true, label: 'P1 · Consonant', pairVoices: ['bass', 'bell'], midiLow: 48, midiHigh: 60 },
    { name: 'TT', consonant: false, label: 'TT · Tension', pairVoices: ['pad', 'melody'], midiLow: 60, midiHigh: 66 },
    { name: 'M7', consonant: false, label: 'M7 · Tension', pairVoices: ['bass', 'pad'], midiLow: 48, midiHigh: 59 },
  ];
  for (const input of inputs) {
    const s = formatChoirIntervalReadout(input);
    assert.ok(!s.includes('\u2014'), 'must not contain em-dash (U+2014)');
    assert.ok(!s.includes('\u2013'), 'must not contain en-dash (U+2013)');
  }
});

// ---------------------------------------------------------------------------
// SW chromafugue-v19-static parity
// ---------------------------------------------------------------------------

test('v13: sw.js cache name is chromafugue-v19-static', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes("'chromafugue-v19-static'"), 'sw.js must use the v19 cache name');
});

test('v13: sw.js does not reference the old v15 cache name', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(!sw.includes('chromafugue-v16-static'), 'sw.js must not reference v15');
});

test('v13: sw.js precaches choir.js', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes('src/engine/choir.js'), 'sw.js must precache choir.js');
});

test('v13: sw.js precache list has 22 entries (21 + choir.js)', () => {
  const sw = readProjectFile('sw.js');
  const listMatch = sw.match(/const PRECACHE_URLS = \[([^\]]*)\]/);
  assert.ok(listMatch, 'PRECACHE_URLS must exist');
  const entries = listMatch[1].match(/'[^']+'/g) || [];
  assert.equal(entries.length, 22, 'precache list must have 22 entries');
});

test('v13: check.mjs asserts the chromafugue-v19 cache prefix', () => {
  const check = readProjectFile('scripts/check.mjs');
  assert.ok(check.includes('chromafugue-v19'), 'check.mjs must validate the v19 prefix');
});

// ---------------------------------------------------------------------------
// app.js wiring
// ---------------------------------------------------------------------------

test('v13: app.js imports from choir.js', () => {
  const src = readProjectFile('src/app.js');
  assert.ok(src.includes("from './engine/choir.js'"), 'app.js must import from choir.js');
});

test('v13: app.js imports the required choir API functions', () => {
  const src = readProjectFile('src/app.js');
  for (const fn of [
    'createChoirState',
    'activateChoirPill',
    'toggleChoirMode',
    'resolveChoirShortcut',
    'classifyLiveSonority',
    'computeSpotlightModel',
    'formatChoirIntervalReadout',
    'CHOIR_GAIN_RAMP_SECONDS',
    'CHOIR_VOICES',
    'CHOIR_VOICE_IDS',
  ]) {
    assert.ok(src.includes(fn), `app.js must reference ${fn}`);
  }
});

test('v13: app.js registers a keydown handler for choir shortcuts', () => {
  const src = readProjectFile('src/app.js');
  assert.ok(
    src.includes("addEventListener('keydown', handleChoirKeydown)"),
    'app.js must bind handleChoirKeydown on keydown'
  );
});

test('v13: app.js playNote routes through per-voice choir gain nodes', () => {
  const src = readProjectFile('src/app.js');
  assert.ok(
    src.includes('state.choirVoiceGains'),
    'app.js must reference state.choirVoiceGains'
  );
  assert.ok(
    src.includes('choirVoiceGains[note.voice]'),
    'playNote must look up the per-voice choir gain'
  );
});

test('v13: app.js applyChoirGainRouting uses the 15ms ramp constant', () => {
  const src = readProjectFile('src/app.js');
  assert.ok(
    src.includes('CHOIR_GAIN_RAMP_SECONDS'),
    'applyChoirGainRouting must use CHOIR_GAIN_RAMP_SECONDS'
  );
  assert.ok(
    src.includes('linearRampToValueAtTime'),
    'applyChoirGainRouting must use linearRampToValueAtTime for click-free ramps'
  );
});

test('v13: app.js handleChoirKeydown ignores events from input/select/textarea', () => {
  const src = readProjectFile('src/app.js');
  const fnStart = src.indexOf('function handleChoirKeydown(');
  assert.notEqual(fnStart, -1, 'handleChoirKeydown must exist');
  const fnBody = src.slice(fnStart, fnStart + 600);
  assert.ok(fnBody.includes('INPUT'), 'must guard against INPUT targets');
  assert.ok(fnBody.includes('SELECT'), 'must guard against SELECT targets');
  assert.ok(fnBody.includes('TEXTAREA'), 'must guard against TEXTAREA targets');
});

test('v13: app.js buildChoirUI creates pills with safe DOM APIs', () => {
  const src = readProjectFile('src/app.js');
  const fnStart = src.indexOf('function buildChoirUI(');
  assert.notEqual(fnStart, -1, 'buildChoirUI must exist');
  const fnBody = src.slice(fnStart, fnStart + 1200);
  assert.ok(fnBody.includes('createElement'), 'must use createElement');
  assert.ok(fnBody.includes('textContent'), 'must use textContent');
  assert.ok(!fnBody.includes('innerHTML'), 'must not use innerHTML');
});

// ---------------------------------------------------------------------------
// index.html structure
// ---------------------------------------------------------------------------

test('v13: index.html has the choir panel with required elements', () => {
  const html = readProjectFile('index.html');
  assert.ok(html.includes('choir-panel'), 'must have choir-panel');
  assert.ok(html.includes('id="choir-strip"'), 'must have choir-strip container');
  assert.ok(html.includes('id="choir-mode-toggle"'), 'must have choir-mode-toggle button');
  assert.ok(html.includes('id="choir-interval-readout"'), 'must have choir-interval-readout');
});

test('v13: index.html choir strip mentions keyboard shortcuts 1-4 and 0', () => {
  const html = readProjectFile('index.html');
  assert.ok(
    html.includes('Keys 1 to 4') || html.includes('keys 1') || html.includes('1 to 4'),
    'choir strip aria-label must mention keyboard shortcuts'
  );
});

// ---------------------------------------------------------------------------
// styles.css checks
// ---------------------------------------------------------------------------

test('v13: styles.css defines choir pill with 44px minimum tap target', () => {
  const css = readProjectFile('styles.css');
  assert.ok(css.includes('.choir-pill'), 'must define .choir-pill');
  // Find the .choir-pill rule block and check min-width/min-height
  const pillMatch = css.match(/\.choir-pill\s*\{[^}]*\}/);
  assert.ok(pillMatch, '.choir-pill rule must exist');
  assert.ok(pillMatch[0].includes('min-height: 44px'), '.choir-pill must have min-height: 44px');
  assert.ok(pillMatch[0].includes('min-width: 44px'), '.choir-pill must have min-width: 44px');
});

test('v13: styles.css defines choir mode toggle with 44px minimum tap target', () => {
  const css = readProjectFile('styles.css');
  const match = css.match(/\.choir-mode-toggle\s*\{[^}]*\}/);
  assert.ok(match, '.choir-mode-toggle rule must exist');
  assert.ok(match[0].includes('min-height: 44px'), 'must have min-height: 44px');
  assert.ok(match[0].includes('min-width: 44px'), 'must have min-width: 44px');
});

test('v13: styles.css defines choir spotlight canvas classes', () => {
  const css = readProjectFile('styles.css');
  assert.ok(css.includes('choir-spotlight-dimmed'), 'must define choir-spotlight-dimmed');
  assert.ok(css.includes('choir-spotlight-bloom'), 'must define choir-spotlight-bloom');
});

test('v13: styles.css hides choir panel in print', () => {
  const css = readProjectFile('styles.css');
  const printMatch = css.match(/@media print\s*\{[\s\S]*?\n\}/);
  assert.ok(printMatch, 'print media query must exist');
  assert.ok(css.includes('.choir-panel'), 'choir-panel must be referenced');
  // Check it appears in a display:none context within print
  const printSection = css.slice(css.indexOf('@media print'));
  assert.ok(
    printSection.includes('.choir-panel'),
    'choir-panel must be hidden in print styles'
  );
});

test('v13: styles.css has no em/en dashes', () => {
  const css = readProjectFile('styles.css');
  assert.ok(!css.includes('\u2014'), 'styles.css must not contain em-dashes');
  assert.ok(!css.includes('\u2013'), 'styles.css must not contain en-dashes');
});

test('v13: choir.js has no em/en dashes', () => {
  const src = readProjectFile('src/engine/choir.js');
  assert.ok(!src.includes('\u2014'), 'choir.js must not contain em-dashes');
  assert.ok(!src.includes('\u2013'), 'choir.js must not contain en-dashes');
});

test('v13: index.html has no em/en dashes', () => {
  const html = readProjectFile('index.html');
  assert.ok(!html.includes('\u2014'), 'index.html must not contain em-dashes');
  assert.ok(!html.includes('\u2013'), 'index.html must not contain en-dashes');
});

// ---------------------------------------------------------------------------
// Choir module purity (no DOM, no unseeded randomness, no external URLs)
// ---------------------------------------------------------------------------

test('v13: choir.js has zero DOM access', () => {
  const src = readProjectFile('src/engine/choir.js');
  assert.ok(!src.includes('document.'), 'choir.js must not reference document');
  assert.ok(!src.includes('window.'), 'choir.js must not reference window');
});

test('v13: choir.js has zero unseeded randomness', () => {
  const src = readProjectFile('src/engine/choir.js');
  // Built dynamically so this test file does not flag itself.
  const mathRandomStr = 'Math' + String.fromCharCode(46) + 'random(';
  assert.ok(!src.includes(mathRandomStr), 'choir.js must not use unseeded randomness');
});

test('v13: choir.js has zero external URLs', () => {
  const src = readProjectFile('src/engine/choir.js');
  assert.ok(!/https?:\/\//.test(src), 'choir.js must not contain external URLs');
});

// ---------------------------------------------------------------------------
// PRESET INVARIANCE (CRITICAL: byte-identical after choir upgrade)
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

for (const preset of PRESETS) {
  test(`v13: INVARIANCE ${preset.id} fingerprint is ${EXPECTED_FINGERPRINTS[preset.id]}`, () => {
    const { art, score } = makePresetScore(preset);
    const t = computeTelemetry(art.pixels, art.width, art.height, score.notes);
    assert.equal(t.fingerprint, EXPECTED_FINGERPRINTS[preset.id], `${preset.id} fingerprint changed!`);
  });

  test(`v13: INVARIANCE ${preset.id} MIDI byte count is ${EXPECTED_MIDI_BYTES[preset.id]}`, () => {
    const { score } = makePresetScore(preset);
    const midi = buildMidi(score.notes, { tempo: preset.tempo });
    assert.equal(midi.length, EXPECTED_MIDI_BYTES[preset.id], `${preset.id} MIDI bytes changed!`);
  });
}

// ---------------------------------------------------------------------------
// Choir solo/mute does NOT alter the canonical score (invariance proof)
// ---------------------------------------------------------------------------

test('v13: choir solo/mute state transitions never alter the canonical score', () => {
  for (const preset of PRESETS) {
    const { score } = makePresetScore(preset);
    const originalNotes = JSON.parse(JSON.stringify(score.notes));

    // Simulate every possible choir interaction.
    let choir = createChoirState('solo');
    for (const target of [...CHOIR_VOICE_IDS, 'all']) {
      for (const shift of [false, true]) {
        choir = activateChoirPill(choir, target, shift);
        // The canonical score must be untouched.
        assert.deepEqual(
          score.notes,
          originalNotes,
          `${preset.id} score altered after choir ${target} shift=${shift}`
        );
      }
    }

    // Toggle mode and repeat.
    choir = toggleChoirMode(choir);
    for (const target of [...CHOIR_VOICE_IDS, 'all']) {
      choir = activateChoirPill(choir, target, false);
      assert.deepEqual(
        score.notes,
        originalNotes,
        `${preset.id} score altered after mode toggle + ${target}`
      );
    }
  }
});

test('v13: MIDI export is invariant under all choir solo/mute states', () => {
  for (const preset of PRESETS) {
    const { score } = makePresetScore(preset);
    const baselineMidi = buildMidi(score.notes, { tempo: preset.tempo });

    // Build every combination of mute/solo and verify MIDI is unchanged.
    let choir = createChoirState('solo');
    const states = [choir];
    for (const target of CHOIR_VOICE_IDS) {
      choir = activateChoirPill(choir, target, false);
      states.push(choir);
    }
    choir = createChoirState('mute');
    states.push(choir);
    for (const target of CHOIR_VOICE_IDS) {
      choir = activateChoirPill(choir, target, false);
      states.push(choir);
    }

    for (const s of states) {
      // MIDI export always uses the full canonical score, never the mixer.
      const midi = buildMidi(score.notes, { tempo: preset.tempo });
      assert.equal(
        midi.length,
        baselineMidi.length,
        `${preset.id} MIDI length changed under choir state ${JSON.stringify(s.mixer)}`
      );
      assert.deepEqual(
        [...midi],
        [...baselineMidi],
        `${preset.id} MIDI bytes changed under choir state`
      );
    }
  }
});

test('v13: fingerprint is invariant under all choir solo/mute states', () => {
  for (const preset of PRESETS) {
    const { art, score } = makePresetScore(preset);
    const baseline = computeTelemetry(art.pixels, art.width, art.height, score.notes);

    let choir = createChoirState('solo');
    for (const target of [...CHOIR_VOICE_IDS, 'all']) {
      choir = activateChoirPill(choir, target, false);
      // Fingerprint is computed from artwork pixels + full score, never mixer.
      const t = computeTelemetry(art.pixels, art.width, art.height, score.notes);
      assert.equal(
        t.fingerprint,
        baseline.fingerprint,
        `${preset.id} fingerprint changed under choir ${target}`
      );
    }
  }
});

// ---------------------------------------------------------------------------
// Live sonority on real preset scores (integration)
// ---------------------------------------------------------------------------

test('v13: classifyLiveSonority produces valid output on all 6 preset scores', () => {
  const mixer = createMixerState();
  const validNames = new Set([...INTERVAL_NAMES, 'P8']);
  for (const preset of PRESETS) {
    const { score } = makePresetScore(preset);
    const totalBeats = Math.max(...score.notes.map((n) => n.startBeat + n.durationBeats), 1);
    for (let beat = 0; beat < Math.ceil(totalBeats); beat++) {
      const r = classifyLiveSonority(score.notes, beat, mixer);
      if (r === null) continue; // no voices sounding is valid
      if (r.singleVoice) {
        assert.ok(r.singleVoice, `${preset.id} beat ${beat}: singleVoice must be set`);
        continue;
      }
      assert.ok(validNames.has(r.name), `${preset.id} beat ${beat}: invalid interval name ${r.name}`);
      assert.equal(typeof r.consonant, 'boolean');
      assert.ok(r.midiLow <= r.midiHigh, `${preset.id} beat ${beat}: midiLow must be <= midiHigh`);
      assert.equal(r.pairVoices.length, 2);
    }
  }
});

test('v13: classifyLiveSonority on real presets returns only valid interval names', () => {
  const mixer = createMixerState();
  const validNames = new Set([...INTERVAL_NAMES, 'P8']);
  for (const preset of PRESETS) {
    const { score } = makePresetScore(preset);
    for (let beat = 0; beat < 16; beat++) {
      const r = classifyLiveSonority(score.notes, beat, mixer);
      if (r && !r.singleVoice) {
        assert.ok(validNames.has(r.name), `${preset.id} beat ${beat}: ${r.name} not in valid names`);
      }
    }
  }
});

test('v13: choir spotlight model works on real preset mixer states', () => {
  for (const preset of PRESETS) {
    const { score } = makePresetScore(preset);
    // Default state: all bloom
    let mixer = createMixerState();
    let spot = computeSpotlightModel(mixer);
    assert.equal(spot.activeCount, 4);

    // Solo each voice in turn
    for (const id of CHOIR_VOICE_IDS) {
      mixer = toggleSolo(createMixerState(), id);
      spot = computeSpotlightModel(mixer);
      assert.equal(spot.activeCount, 1, `${preset.id} solo ${id} must have 1 active`);
      assert.equal(spot.voices[id].state, 'bloom');
      assert.equal(spot.anySolo, true);
    }

    // Mute each voice in turn
    for (const id of CHOIR_VOICE_IDS) {
      mixer = toggleMute(createMixerState(), id);
      spot = computeSpotlightModel(mixer);
      assert.equal(spot.activeCount, 3, `${preset.id} mute ${id} must have 3 active`);
      assert.equal(spot.voices[id].state, 'dim');
      assert.equal(spot.anySolo, false);
    }
  }
});
