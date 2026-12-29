/**
 * ChromaFugue v16 review-fix tests (P1-1..P1-3, P2-1..P2-5).
 * Verifies the fixes from the v16 review of ChromaFugue v16:
 *
 * P1-1: Clicking a choir pill during playback does NOT restart playback.
 *       startPlayback schedules ALL 4 voices through persistent per-voice
 *       GainNodes; pill toggles ramp the existing GainNode over 15ms.
 * P1-2: Dark-theme Tenor and Bass pill text is #1a1622 (WCAG AA >= 4.5:1
 *       on all 4 voice pills in both dark and light themes).
 * P1-3: handleChoirKeydown returns immediately when ctrlKey/metaKey/altKey
 *       is held (never preventDefault, never toggle voices).
 * P2-1: formatChoirIntervalReadout never blindly appends "-> Resolving".
 * P2-2: Single audible voice shows "Solo: <VoiceName> (single voice)".
 * P2-3: classifyLiveInterval distinguishes P8 (octave) from P1 (unison).
 * P2-4: classifyLiveSonority checks ALL audible voice pairs; any
 *       dissonant inner-voice pair yields an honest Tension verdict.
 * P2-5: updateChoirUI sets distinct aria-labels for soloed/muted/active.
 *
 * Plus PRESET INVARIANCE: all 6 FNV-1a fingerprints and MIDI byte counts
 * remain byte-identical after every fix.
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
import { createMixerState, toggleMute, toggleSolo } from '../src/engine/mixer.js';
import {
  CHOIR_VOICES,
  CHOIR_VOICE_IDS,
  classifyLiveInterval,
  classifyLiveSonority,
  formatChoirIntervalReadout,
  computeSpotlightModel,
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
// WCAG contrast helpers
// ---------------------------------------------------------------------------

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function relativeLuminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hex1, hex2) {
  const l1 = relativeLuminance(hex1);
  const l2 = relativeLuminance(hex2);
  const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

// ---------------------------------------------------------------------------
// P1-2: WCAG AA contrast on all 4 voice pills in both themes
// ---------------------------------------------------------------------------

test('v14: P1-2 dark theme pill text is #1a1622 for all 4 voices', () => {
  for (const v of CHOIR_VOICES) {
    assert.equal(v.pillTextDark, '#1a1622', `${v.id} pillTextDark must be #1a1622`);
  }
});

test('v14: P1-2 dark theme contrast >= 4.5:1 on all 4 voice pills', () => {
  const ratios = {};
  for (const v of CHOIR_VOICES) {
    const ratio = contrastRatio(v.pigment, v.pillTextDark);
    ratios[v.id] = ratio.toFixed(2);
    assert.ok(ratio >= 4.5, `${v.id} dark contrast ${ratio.toFixed(2)}:1 must be >= 4.5:1`);
  }
  // Log exact ratios for the commit report.
  console.log('  dark ratios:', JSON.stringify(ratios));
});

test('v14: P1-2 light theme contrast >= 4.5:1 on all 4 voice pills', () => {
  const ratios = {};
  for (const v of CHOIR_VOICES) {
    const ratio = contrastRatio(v.pigmentLight, v.pillTextLight);
    ratios[v.id] = ratio.toFixed(2);
    assert.ok(ratio >= 4.5, `${v.id} light contrast ${ratio.toFixed(2)}:1 must be >= 4.5:1`);
  }
  console.log('  light ratios:', JSON.stringify(ratios));
});

test('v14: P1-2 styles.css dark pad/bass pills use #1a1622 text', () => {
  const css = readProjectFile('styles.css');
  const padMatch = css.match(/\.choir-pill\[data-voice="pad"\]\s*\{[^}]*\}/);
  const bassMatch = css.match(/\.choir-pill\[data-voice="bass"\]\s*\{[^}]*\}/);
  assert.ok(padMatch, 'pad pill rule must exist');
  assert.ok(bassMatch, 'bass pill rule must exist');
  assert.ok(padMatch[0].includes('color: #1a1622'), 'pad pill must use #1a1622 text');
  assert.ok(bassMatch[0].includes('color: #1a1622'), 'bass pill must use #1a1622 text');
});

// ---------------------------------------------------------------------------
// P1-3: Modifier keys are ignored by handleChoirKeydown
// ---------------------------------------------------------------------------

function extractFnBody(src, fnName) {
  const fnStart = src.indexOf(`function ${fnName}(`);
  if (fnStart === -1) return null;
  const rest = src.slice(fnStart);
  const nextFn = rest.slice(1).search(/\nfunction |\n\/\/ ---/);
  let body = nextFn === -1 ? rest : rest.slice(0, nextFn + 1);
  // Strip line comments so test matching sees only code.
  body = body.replace(/\/\/[^\n]*/g, '');
  return body;
}

test('v14: P1-3 handleChoirKeydown returns early on ctrlKey/metaKey/altKey', () => {
  const src = readProjectFile('src/app.js');
  const fnBody = extractFnBody(src, 'handleChoirKeydown');
  assert.ok(fnBody, 'handleChoirKeydown must exist');
  assert.ok(fnBody.includes('e.ctrlKey'), 'must check ctrlKey');
  assert.ok(fnBody.includes('e.metaKey'), 'must check metaKey');
  assert.ok(fnBody.includes('e.altKey'), 'must check altKey');
  // The guard must appear BEFORE resolveChoirShortcut / preventDefault in code.
  const guardIdx = fnBody.indexOf('e.ctrlKey');
  const preventIdx = fnBody.indexOf('e.preventDefault()');
  const resolveIdx = fnBody.indexOf('resolveChoirShortcut');
  assert.ok(guardIdx !== -1, 'guard must exist');
  assert.ok(guardIdx < preventIdx, 'modifier guard must precede preventDefault call');
  assert.ok(guardIdx < resolveIdx, 'modifier guard must precede resolveChoirShortcut call');
});

// ---------------------------------------------------------------------------
// P1-1: No startPlayback() call from pill/mixer handlers
// ---------------------------------------------------------------------------

test('v14: P1-1 handleChoirPill does not call startPlayback', () => {
  const src = readProjectFile('src/app.js');
  const fnBody = extractFnBody(src, 'handleChoirPill');
  assert.ok(fnBody, 'handleChoirPill must exist');
  assert.ok(!fnBody.includes('startPlayback()'), 'handleChoirPill must not call startPlayback()');
});

test('v14: P1-1 handleMixerToggle does not call startPlayback', () => {
  const src = readProjectFile('src/app.js');
  const fnBody = extractFnBody(src, 'handleMixerToggle');
  assert.ok(fnBody, 'handleMixerToggle must exist');
  assert.ok(!fnBody.includes('startPlayback()'), 'handleMixerToggle must not call startPlayback()');
});

test('v14: P1-1 handleMixerReset does not call startPlayback', () => {
  const src = readProjectFile('src/app.js');
  const fnBody = extractFnBody(src, 'handleMixerReset');
  assert.ok(fnBody, 'handleMixerReset must exist');
  assert.ok(!fnBody.includes('startPlayback()'), 'handleMixerReset must not call startPlayback()');
});

test('v14: P1-1 startPlayback schedules ALL score notes (not just audible)', () => {
  const src = readProjectFile('src/app.js');
  const fnBody = extractFnBody(src, 'startPlayback');
  assert.ok(fnBody, 'startPlayback must exist');
  assert.ok(fnBody.includes('state.score.notes'), 'must iterate all score notes');
  assert.ok(!fnBody.includes('filterAudibleNotes'), 'must not filter to audible-only notes');
});

test('v14: P1-1 applyChoirGainRouting sets initial gain instantly on first creation', () => {
  const src = readProjectFile('src/app.js');
  const fnBody = extractFnBody(src, 'applyChoirGainRouting');
  assert.ok(fnBody, 'applyChoirGainRouting must exist');
  assert.ok(fnBody.includes('g.gain.value = initial'), 'new nodes must start at target gain');
  assert.ok(fnBody.includes('return;'), 'must return early after first-time creation');
});

// ---------------------------------------------------------------------------
// P2-3: P8 vs P1 distinction
// ---------------------------------------------------------------------------

test('v14: P2-3 classifyLiveInterval(0) is P1 (true unison)', () => {
  const r = classifyLiveInterval(0);
  assert.equal(r.name, 'P1');
  assert.equal(r.consonant, true);
});

test('v14: P2-3 classifyLiveInterval(12) is P8 (octave, not unison)', () => {
  const r = classifyLiveInterval(12);
  assert.equal(r.name, 'P8');
  assert.equal(r.consonant, true);
});

test('v14: P2-3 classifyLiveInterval(24) is P8 (double octave)', () => {
  const r = classifyLiveInterval(24);
  assert.equal(r.name, 'P8');
  assert.equal(r.consonant, true);
});

test('v14: P2-3 classifyLiveInterval(19) is P5 (octave + fifth folds)', () => {
  const r = classifyLiveInterval(19);
  assert.equal(r.name, 'P5');
  assert.equal(r.consonant, true);
});

// ---------------------------------------------------------------------------
// P2-4: All-pairs consonance classification
// ---------------------------------------------------------------------------

test('v14: P2-4 inner-voice tritone yields Tension and names the dissonant pair (never P5/P8 Tension)', () => {
  const mixer = createMixerState();
  // Outer: bass(48) to bell(55) = P5 (consonant)
  // Inner: bass(48) to pad(54) = TT (dissonant!)
  //        pad(54) to bell(55) = m2 (dissonant!)
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
    { voice: 'pad', midi: 54, startBeat: 0, durationBeats: 2 },
    { voice: 'bell', midi: 55, startBeat: 0, durationBeats: 2 },
  ];
  const r = classifyLiveSonority(notes, 0, mixer);
  assert.ok(r);
  assert.equal(r.consonant, false, 'inner-voice dissonance must yield Tension');
  assert.equal(r.name, 'TT', 'must name the dissonant pair, not consonant outer P5');
  assert.equal(r.label, 'TT · Tension', 'label must pair dissonant interval with Tension');
  assert.deepEqual(r.pairVoices, ['bass', 'pad'], 'pairVoices must name the dissonant voices');
  assert.equal(r.midiLow, 48);
  assert.equal(r.midiHigh, 54);
  assert.ok(r.allPairs.length >= 3, 'must classify all 3 pairs');
});

test('v14: P2-4 all-consonant pairs yield Consonant', () => {
  const mixer = createMixerState();
  // C major triad: C(48) E(52) G(55) C(60)
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
    { voice: 'pad', midi: 52, startBeat: 0, durationBeats: 2 },
    { voice: 'melody', midi: 55, startBeat: 0, durationBeats: 2 },
    { voice: 'bell', midi: 60, startBeat: 0, durationBeats: 2 },
  ];
  const r = classifyLiveSonority(notes, 0, mixer);
  assert.ok(r);
  assert.equal(r.consonant, true, 'all-consonant pairs must yield Consonant');
  assert.equal(r.allPairs.length, 6, '4 voices = 6 pairs');
  for (const p of r.allPairs) {
    assert.equal(p.consonant, true, `pair ${p.pairVoices} must be consonant`);
  }
});

test('v14: P2-4 allPairs array has correct structure', () => {
  const mixer = createMixerState();
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
    { voice: 'bell', midi: 55, startBeat: 0, durationBeats: 2 },
  ];
  const r = classifyLiveSonority(notes, 0, mixer);
  assert.ok(r);
  assert.equal(r.allPairs.length, 1);
  assert.equal(r.allPairs[0].name, 'P5');
  assert.deepEqual(r.allPairs[0].pairVoices, ['bass', 'bell']);
  assert.equal(r.allPairs[0].midiLow, 48);
  assert.equal(r.allPairs[0].midiHigh, 55);
});

// ---------------------------------------------------------------------------
// P2-2: Single voice solo readout
// ---------------------------------------------------------------------------

test('v14: P2-2 single audible voice returns singleVoice descriptor', () => {
  const mixer = createMixerState();
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
  ];
  const r = classifyLiveSonority(notes, 0, mixer);
  assert.ok(r);
  assert.equal(r.singleVoice, 'bass');
  assert.equal(r.name, null);
  assert.deepEqual(r.allPairs, []);
});

test('v14: P2-2 formatChoirIntervalReadout shows Solo: <Voice> (single voice)', () => {
  const sonority = {
    name: null,
    consonant: true,
    label: null,
    pairVoices: ['pad'],
    midiLow: 60,
    midiHigh: 60,
    singleVoice: 'pad',
    allPairs: [],
  };
  const s = formatChoirIntervalReadout(sonority);
  assert.equal(s, 'Solo: Tenor (single voice)');
});

test('v14: P2-2 soloed single voice during playback shows solo readout', () => {
  let mixer = createMixerState();
  mixer = toggleSolo(mixer, 'melody');
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 4 },
    { voice: 'pad', midi: 55, startBeat: 0, durationBeats: 4 },
    { voice: 'melody', midi: 64, startBeat: 0, durationBeats: 4 },
    { voice: 'bell', midi: 67, startBeat: 0, durationBeats: 4 },
  ];
  const r = classifyLiveSonority(notes, 0, mixer);
  assert.ok(r);
  assert.equal(r.singleVoice, 'melody');
  const s = formatChoirIntervalReadout(r);
  assert.equal(s, 'Solo: Alto (single voice)');
});

// ---------------------------------------------------------------------------
// P2-1: No blind "-> Resolving"
// ---------------------------------------------------------------------------

test('v14: P2-1 formatChoirIntervalReadout never appends -> Resolving', () => {
  const dissonant = {
    name: 'TT',
    consonant: false,
    label: 'TT · Tension',
    pairVoices: ['bass', 'bell'],
    midiLow: 48,
    midiHigh: 54,
    singleVoice: null,
    allPairs: [],
  };
  const s = formatChoirIntervalReadout(dissonant);
  assert.ok(!s.includes('-> Resolving'), 'must not contain -> Resolving');
  assert.ok(s.includes('Tension'), 'must say Tension');
  assert.ok(s.includes('TT'), 'must include interval name');
});

test('v14: P2-1 dissonant output is honest Tension label', () => {
  const mixer = createMixerState();
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 2 },
    { voice: 'bell', midi: 54, startBeat: 0, durationBeats: 2 }, // TT
  ];
  const r = classifyLiveSonority(notes, 0, mixer);
  const s = formatChoirIntervalReadout(r);
  assert.ok(s.includes('Tension'));
  assert.ok(!s.includes('Resolving'));
  assert.ok(!s.includes('\u2014'), 'no em-dash');
  assert.ok(!s.includes('\u2013'), 'no en-dash');
});

// ---------------------------------------------------------------------------
// P2-5: Distinct aria-labels in updateChoirUI
// ---------------------------------------------------------------------------

test('v14: P2-5 updateChoirUI sets distinct aria-labels for solo/mute/active', () => {
  const src = readProjectFile('src/app.js');
  const fnBody = extractFnBody(src, 'updateChoirUI');
  assert.ok(fnBody, 'updateChoirUI must exist');
  assert.ok(fnBody.includes('soloed'), 'must have soloed label');
  assert.ok(fnBody.includes('muted'), 'must have muted label');
  assert.ok(fnBody.includes('active'), 'must have active label');
  assert.ok(fnBody.includes('aria-label'), 'must set aria-label');
});

// ---------------------------------------------------------------------------
// PRESET INVARIANCE (CRITICAL: byte-identical after all fixes)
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

for (const preset of PRESETS) {
  test(`v14: INVARIANCE ${preset.id} fingerprint is ${EXPECTED_FINGERPRINTS[preset.id]}`, () => {
    const { art, score } = makePresetScore(preset);
    const t = computeTelemetry(art.pixels, art.width, art.height, score.notes);
    assert.equal(t.fingerprint, EXPECTED_FINGERPRINTS[preset.id], `${preset.id} fingerprint changed!`);
  });

  test(`v14: INVARIANCE ${preset.id} MIDI byte count is ${EXPECTED_MIDI_BYTES[preset.id]}`, () => {
    const { score } = makePresetScore(preset);
    const midi = buildMidi(score.notes, { tempo: preset.tempo });
    assert.equal(midi.length, EXPECTED_MIDI_BYTES[preset.id], `${preset.id} MIDI bytes changed!`);
  });
}

// ---------------------------------------------------------------------------
// No em/en dashes in changed files
// ---------------------------------------------------------------------------

test('v14: choir.js has no em/en dashes', () => {
  const src = readProjectFile('src/engine/choir.js');
  assert.ok(!src.includes('\u2014'), 'choir.js must not contain em-dashes');
  assert.ok(!src.includes('\u2013'), 'choir.js must not contain en-dashes');
});

test('v14: app.js has no em/en dashes', () => {
  const src = readProjectFile('src/app.js');
  assert.ok(!src.includes('\u2014'), 'app.js must not contain em-dashes');
  assert.ok(!src.includes('\u2013'), 'app.js must not contain en-dashes');
});

test('v14: styles.css has no em/en dashes', () => {
  const css = readProjectFile('styles.css');
  assert.ok(!css.includes('\u2014'), 'styles.css must not contain em-dashes');
  assert.ok(!css.includes('\u2013'), 'styles.css must not contain en-dashes');
});

// ---------------------------------------------------------------------------
// P1-1: Playhead continuity proof (simulated)
// ---------------------------------------------------------------------------

test('v14: P1-1 toggling solo/mute preserves mixer state without score mutation', () => {
  // Simulates the playhead-continuity guarantee: the canonical score is
  // never altered by pill toggles, and the mixer state transitions are
  // pure functions that app.js applies via GainNode ramps (not restarts).
  for (const preset of PRESETS) {
    const { score } = makePresetScore(preset);
    const originalNotes = JSON.parse(JSON.stringify(score.notes));

    let mixer = createMixerState();
    // Toggle every voice solo then mute then reset.
    for (const id of CHOIR_VOICE_IDS) {
      mixer = toggleSolo(mixer, id);
      assert.deepEqual(score.notes, originalNotes, `${preset.id} score altered after solo ${id}`);
      mixer = toggleSolo(mixer, id); // toggle off
      mixer = toggleMute(mixer, id);
      assert.deepEqual(score.notes, originalNotes, `${preset.id} score altered after mute ${id}`);
      mixer = toggleMute(mixer, id); // toggle off
    }

    // Spotlight model must reflect the state for gain routing.
    const spot = computeSpotlightModel(mixer);
    assert.equal(spot.activeCount, 4, `${preset.id} all voices audible after toggles`);
  }
});
