/**
 * ChromaFugue v11 tests.
 * Verifies the v10 tough-judge fix list:
 * - P1-1: playhead (scrubberBeat/selectedBeat) preserved across mixer
 *   mute/solo/reset and voice leading toggles (clampPreservedBeat unit tests
 *   plus app.js wiring checks), while score regeneration still resets it.
 * - P1-2: dark-theme active mute button WCAG AA contrast (ratios computed
 *   from the actual styles.css values, asserted >= 4.5:1 and >= 5.5:1 in
 *   both themes).
 * - P1-3: submission pack deadline carries the 11:00 AM CST timezone.
 * - P2-1: Web Audio gain staging (per-voice peak gain 0.22) plus a
 *   DynamicsCompressorNode limiter wired before the destination; worst-case
 *   4-voice + delay peak verified to stay below 0 dBFS after limiting.
 * - P2-2: auditionBeat guarded against layering notes during active playback.
 * - SW chromafugue-v14-static parity and preset fingerprint / MIDI byte-count
 *   invariance (all 6 presets, byte-identical with v10).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { clampPreservedBeat } from '../src/engine/playhead.js';
import { generateArtwork } from '../src/engine/generators.js';
import { sonify } from '../src/engine/sonifier.js';
import { computeTelemetry } from '../src/engine/harmony.js';
import { buildMidi } from '../src/engine/export.js';
import { PRESETS } from '../src/engine/presets.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function readProjectFile(rel) {
  return readFileSync(join(ROOT, rel), 'utf-8');
}

/**
 * Extract a top-level function body from app.js source by brace matching.
 * Returns the source from "function name(" through its closing brace.
 */
function extractFunction(src, name) {
  const start = src.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `function ${name} must exist in app.js`);
  // Skip the parameter list first: it may itself contain braces
  // (e.g. a default value like `options = {}`).
  let i = src.indexOf('(', start);
  let parenDepth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '(') parenDepth++;
    else if (src[i] === ')') {
      parenDepth--;
      if (parenDepth === 0) break;
    }
  }
  const open = src.indexOf('{', i);
  let depth = 0;
  for (let j = open; j < src.length; j++) {
    const ch = src[j];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return src.slice(start, j + 1);
    }
  }
  throw new Error(`unbalanced braces in function ${name}`);
}

// ---------------------------------------------------------------------------
// P1-1: clampPreservedBeat unit tests (src/engine/playhead.js)
// ---------------------------------------------------------------------------

test('v11: clampPreservedBeat returns -1 when no beat was selected', () => {
  assert.equal(clampPreservedBeat(-1, 16), -1);
});

test('v11: clampPreservedBeat returns -1 for other negative beats', () => {
  assert.equal(clampPreservedBeat(-5, 16), -1);
});

test('v11: clampPreservedBeat returns -1 for non-finite beats', () => {
  assert.equal(clampPreservedBeat(NaN, 16), -1);
  assert.equal(clampPreservedBeat(Infinity, 16), -1);
  assert.equal(clampPreservedBeat(-Infinity, 16), -1);
});

test('v11: clampPreservedBeat returns -1 when the score has no beats', () => {
  assert.equal(clampPreservedBeat(3, 0), -1);
  assert.equal(clampPreservedBeat(3, -2), -1);
  assert.equal(clampPreservedBeat(3, NaN), -1);
});

test('v11: clampPreservedBeat preserves a valid in-range beat', () => {
  assert.equal(clampPreservedBeat(0, 16), 0);
  assert.equal(clampPreservedBeat(3, 16), 3);
  assert.equal(clampPreservedBeat(15, 16), 15);
});

test('v11: clampPreservedBeat clamps an out-of-range beat to the last beat', () => {
  assert.equal(clampPreservedBeat(16, 16), 15);
  assert.equal(clampPreservedBeat(99, 16), 15);
});

test('v11: clampPreservedBeat floors fractional beats', () => {
  assert.equal(clampPreservedBeat(3.7, 16), 3);
});

test('v11: clampPreservedBeat handles a single-beat score', () => {
  assert.equal(clampPreservedBeat(0, 1), 0);
  assert.equal(clampPreservedBeat(7, 1), 0);
});

// ---------------------------------------------------------------------------
// P1-1: app.js wiring (playhead preserved on toggles, reset on regeneration)
// ---------------------------------------------------------------------------

const appSrc = readProjectFile('src/app.js');

test('v11: app.js imports clampPreservedBeat from playhead.js', () => {
  assert.ok(
    appSrc.includes("from './engine/playhead.js'"),
    'app.js must import from playhead.js'
  );
  const importMatch = appSrc.match(
    /import\s*\{([^}]*)\}\s*from\s*'\.\/engine\/playhead\.js'/
  );
  assert.ok(importMatch, 'playhead.js import must exist');
  assert.ok(importMatch[1].includes('clampPreservedBeat'), 'must import clampPreservedBeat');
});

test('v11: renderScoreStrip accepts a preservePlayhead option', () => {
  const body = extractFunction(appSrc, 'renderScoreStrip');
  assert.ok(body.includes('options.preservePlayhead === true'), 'must read the option');
});

test('v11: renderScoreStrip clamps the preserved beat instead of resetting it', () => {
  const body = extractFunction(appSrc, 'renderScoreStrip');
  assert.ok(
    body.includes('clampPreservedBeat(state.selectedBeat, model.totalBeats)'),
    'selectedBeat must be clamped, not reset'
  );
  assert.ok(
    body.includes('clampPreservedBeat(state.scrubberBeat, model.totalBeats)'),
    'scrubberBeat must be clamped, not reset'
  );
  assert.ok(body.includes('if (preservePlayhead)'), 'must branch on preservePlayhead');
});

test('v11: renderScoreStrip re-applies the preserved playhead after rebuilding', () => {
  const body = extractFunction(appSrc, 'renderScoreStrip');
  assert.ok(
    body.includes('if (preservePlayhead && state.scrubberBeat >= 0)'),
    'must re-apply only when a beat is preserved'
  );
  assert.ok(
    body.includes('applyPlayheadBeat(state.scrubberBeat)'),
    'must re-apply the playhead visuals after the rebuild'
  );
});

test('v11: handleMixerToggle preserves the playhead across renderScoreStrip', () => {
  const body = extractFunction(appSrc, 'handleMixerToggle');
  assert.ok(
    body.includes('renderScoreStrip({ preservePlayhead: true })'),
    'mixer toggle must preserve the playhead'
  );
  // The re-sync check that was previously dead code must still be present
  // after the render call, and can now actually fire.
  const renderIdx = body.indexOf('renderScoreStrip({ preservePlayhead: true })');
  const resyncIdx = body.indexOf('if (state.scrubberBeat >= 0)');
  assert.ok(resyncIdx > renderIdx, 're-sync check must come after the render call');
});

test('v11: handleMixerReset preserves the playhead across renderScoreStrip', () => {
  const body = extractFunction(appSrc, 'handleMixerReset');
  assert.ok(
    body.includes('renderScoreStrip({ preservePlayhead: true })'),
    'mixer reset must preserve the playhead'
  );
  assert.ok(body.includes('if (state.scrubberBeat >= 0)'), 're-sync check must remain');
});

test('v11: handleVoiceLeadingToggle preserves the playhead across renderScoreStrip', () => {
  const body = extractFunction(appSrc, 'handleVoiceLeadingToggle');
  assert.ok(
    body.includes('renderScoreStrip({ preservePlayhead: true })'),
    'voice leading toggle must preserve the playhead'
  );
});

test('v11: generate() still resets the playhead on score regeneration', () => {
  const body = extractFunction(appSrc, 'generate');
  assert.ok(body.includes('renderScoreStrip()'), 'generate must render the strip');
  assert.ok(
    !body.includes('preservePlayhead'),
    'generate must not preserve the playhead (new score resets it)'
  );
});

// ---------------------------------------------------------------------------
// P1-2: WCAG AA contrast of the active mute button, computed from styles.css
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

/** Parse the declarations of a CSS block into a property map. */
function parseDeclarations(block) {
  const decls = {};
  for (const m of block.matchAll(/([\w-]+)\s*:\s*([^;]+);/g)) {
    decls[m[1].trim()] = m[2].trim();
  }
  return decls;
}

/** Parse CSS custom properties from a block into a map. */
function parseVars(block) {
  const vars = {};
  for (const m of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    vars[m[1]] = m[2].trim();
  }
  return vars;
}

/**
 * Resolve the active mute button colors for a theme straight from
 * styles.css: the .mixer-btn[aria-pressed="true"].mixer-btn-mute rule with
 * var() references resolved against the theme custom properties.
 */
function muteButtonColors(css, theme) {
  const rootMatch = css.match(/:root\s*\{([^}]*)\}/);
  const lightMatch = css.match(/\[data-theme="light"\]\s*\{([^}]*)\}/);
  assert.ok(rootMatch, 'styles.css must have a :root block');
  assert.ok(lightMatch, 'styles.css must have a light theme block');
  const vars = { ...parseVars(rootMatch[1]) };
  if (theme === 'light') Object.assign(vars, parseVars(lightMatch[1]));

  const ruleMatch = css.match(
    /\.mixer-btn\[aria-pressed="true"\]\.mixer-btn-mute\s*\{([^}]*)\}/
  );
  assert.ok(ruleMatch, 'active mute button rule must exist');
  const decls = parseDeclarations(ruleMatch[1]);

  const resolve = (value) => {
    const varMatch = value.match(/^var\((--[\w-]+)\)$/);
    if (varMatch) {
      assert.ok(vars[varMatch[1]], `var ${varMatch[1]} must be defined`);
      return vars[varMatch[1]];
    }
    return value;
  };

  return {
    color: resolve(decls['color']),
    background: resolve(decls['background']),
    ruleText: ruleMatch[1],
  };
}

const stylesSrc = readProjectFile('styles.css');

test('v11: dark theme active mute button contrast is at least 4.5:1 (WCAG AA)', () => {
  const { color, background } = muteButtonColors(stylesSrc, 'dark');
  const ratio = contrastRatio(color, background);
  assert.ok(ratio >= 4.5, `dark mute contrast ${ratio.toFixed(2)}:1 must be >= 4.5:1`);
});

test('v11: dark theme active mute button contrast is at least 5.5:1 (margin)', () => {
  const { color, background } = muteButtonColors(stylesSrc, 'dark');
  const ratio = contrastRatio(color, background);
  assert.ok(ratio >= 5.5, `dark mute contrast ${ratio.toFixed(2)}:1 must be >= 5.5:1`);
});

test('v11: light theme active mute button contrast is at least 4.5:1 (WCAG AA)', () => {
  const { color, background } = muteButtonColors(stylesSrc, 'light');
  const ratio = contrastRatio(color, background);
  assert.ok(ratio >= 4.5, `light mute contrast ${ratio.toFixed(2)}:1 must be >= 4.5:1`);
});

test('v11: light theme active mute button contrast is at least 5.5:1 (margin)', () => {
  const { color, background } = muteButtonColors(stylesSrc, 'light');
  const ratio = contrastRatio(color, background);
  assert.ok(ratio >= 5.5, `light mute contrast ${ratio.toFixed(2)}:1 must be >= 5.5:1`);
});

test('v11: active mute button no longer hardcodes white text (the v10 failure)', () => {
  const { ruleText } = muteButtonColors(stylesSrc, 'dark');
  assert.ok(
    !/color\s*:\s*#ffffff/i.test(ruleText),
    'mute rule must not hardcode #ffffff text (3.20:1 on dark --danger)'
  );
});

test('v11: old failing pair (white on dark #e06c75) is confirmed below 4.5:1', () => {
  // Documents the regression this fix removes: #ffffff on #e06c75 was 3.20:1.
  const ratio = contrastRatio('#ffffff', '#e06c75');
  assert.ok(ratio < 4.5, 'the old pair must be confirmed as the AA failure');
});

// ---------------------------------------------------------------------------
// P2-1: Web Audio gain staging and limiter wiring
// ---------------------------------------------------------------------------

test('v11: app.js defines the reduced per-voice peak gain of 0.22', () => {
  const m = appSrc.match(/const VOICE_PEAK_GAIN = ([\d.]+);/);
  assert.ok(m, 'VOICE_PEAK_GAIN constant must exist');
  assert.equal(Number(m[1]), 0.22);
});

test('v11: playNote uses VOICE_PEAK_GAIN and no velocity * 0.3 remains', () => {
  const body = extractFunction(appSrc, 'playNote');
  assert.ok(body.includes('velocity * VOICE_PEAK_GAIN'), 'envelope must use the constant');
  assert.ok(!body.includes('velocity * 0.3'), 'old 0.3 per-voice gain must be gone');
});

test('v11: ensureAudioCtx inserts a DynamicsCompressorNode limiter', () => {
  const body = extractFunction(appSrc, 'ensureAudioCtx');
  assert.ok(body.includes('createDynamicsCompressor()'), 'limiter node must be created');
  assert.ok(body.includes('state.limiter.connect(state.audioCtx.destination)'), 'limiter must feed the destination');
});

test('v11: masterGain and delay wet path route through the limiter, not direct to destination', () => {
  const body = extractFunction(appSrc, 'ensureAudioCtx');
  assert.ok(body.includes('state.masterGain.connect(state.limiter)'), 'dry path must hit the limiter');
  assert.ok(body.includes('wetGain.connect(state.limiter)'), 'wet path must hit the limiter');
  assert.ok(
    !body.includes('state.masterGain.connect(state.audioCtx.destination)'),
    'masterGain must not connect directly to the destination'
  );
  assert.ok(
    !body.includes('wetGain.connect(state.audioCtx.destination)'),
    'wetGain must not connect directly to the destination'
  );
});

test('v11: limiter settings are a gentle limiter (low threshold, high ratio, fast attack)', () => {
  const body = extractFunction(appSrc, 'ensureAudioCtx');
  const threshold = Number(body.match(/limiter\.threshold\.value = (-?[\d.]+);/)[1]);
  const ratio = Number(body.match(/limiter\.ratio\.value = ([\d.]+);/)[1]);
  const attack = Number(body.match(/limiter\.attack\.value = ([\d.]+);/)[1]);
  assert.ok(threshold <= -6, 'threshold must be at or below -6 dB');
  assert.ok(ratio >= 4, 'ratio must be at least 4:1 for peak catching');
  assert.ok(attack <= 0.01, 'attack must be fast (<= 10 ms) to catch transients');
});

test('v11: worst-case 4-voice + delay peak stays below 0 dBFS after limiting', () => {
  const body = extractFunction(appSrc, 'ensureAudioCtx');
  const peakGain = Number(appSrc.match(/const VOICE_PEAK_GAIN = ([\d.]+);/)[1]);
  const feedback = Number(body.match(/feedback\.gain\.value = ([\d.]+);/)[1]);
  const wet = Number(body.match(/wetGain\.gain\.value = ([\d.]+);/)[1]);
  const thresholdDb = Number(body.match(/limiter\.threshold\.value = (-?[\d.]+);/)[1]);
  const ratio = Number(body.match(/limiter\.ratio\.value = ([\d.]+);/)[1]);

  // Worst case: 4 simultaneous full-velocity voices, master volume at 1.0.
  const dryPeak = 4 * peakGain * 1.0;
  // Delay feedback loop stable multiplier: 1 / (1 - feedback).
  const wetPeak = dryPeak * wet * (1 / (1 - feedback));
  const totalPeak = dryPeak + wetPeak;

  // The old 0.3 per-voice gain really did clip (documents the defect):
  const oldPeak = 4 * 0.3 * 1.0 * (1 + wet * (1 / (1 - feedback)));
  assert.ok(oldPeak > 1.0, 'old gain staging must be confirmed as clipping');

  // Static compressor curve above the threshold (input is above the knee):
  // out_dB = threshold_dB + (in_dB - threshold_dB) / ratio.
  const inDb = 20 * Math.log10(totalPeak);
  const outDb = inDb > thresholdDb
    ? thresholdDb + (inDb - thresholdDb) / ratio
    : inDb;
  const outPeak = Math.pow(10, outDb / 20);
  assert.ok(
    outPeak < 1.0,
    `limited worst-case peak ${outPeak.toFixed(3)} must stay below 1.0 (0 dBFS)`
  );
});

test('v11: default volume (0.7) worst-case peak is below 1.0 even before limiting', () => {
  const body = extractFunction(appSrc, 'ensureAudioCtx');
  const peakGain = Number(appSrc.match(/const VOICE_PEAK_GAIN = ([\d.]+);/)[1]);
  const feedback = Number(body.match(/feedback\.gain\.value = ([\d.]+);/)[1]);
  const wet = Number(body.match(/wetGain\.gain\.value = ([\d.]+);/)[1]);
  const dryPeak = 4 * peakGain * 0.7;
  const totalPeak = dryPeak + dryPeak * wet * (1 / (1 - feedback));
  assert.ok(totalPeak < 1.0, `default-volume peak ${totalPeak.toFixed(3)} must be < 1.0`);
});

// ---------------------------------------------------------------------------
// P2-2: auditionBeat guarded during active playback
// ---------------------------------------------------------------------------

test('v11: auditionBeat no-ops while isPlaying is true', () => {
  const body = extractFunction(appSrc, 'auditionBeat');
  const guardIdx = body.indexOf('if (state.isPlaying) return;');
  assert.notEqual(guardIdx, -1, 'auditionBeat must guard on state.isPlaying');
  const playNoteIdx = body.indexOf('playNote(');
  assert.ok(guardIdx < playNoteIdx, 'the guard must run before any note is fired');
});

test('v11: auditionBeat isPlaying guard is the first statement (no partial work)', () => {
  const body = extractFunction(appSrc, 'auditionBeat');
  const firstStatement = body.slice(body.indexOf('{') + 1).trimStart();
  assert.ok(
    firstStatement.startsWith('if (state.isPlaying) return;'),
    'isPlaying guard must be the first statement in auditionBeat'
  );
});

test('v11: scrubbing still moves the playhead during playback (audio only is suppressed)', () => {
  const body = extractFunction(appSrc, 'handleScrubberStep');
  assert.ok(body.includes('applyPlayheadBeat(target)'), 'scrub must still apply the playhead');
  assert.ok(body.includes('auditionBeat(target)'), 'scrub still requests an audition (guarded)');
});

// ---------------------------------------------------------------------------
// P1-3: deadline timezone in the submission pack
// ---------------------------------------------------------------------------

test('v11: DEVPOST submission pack states the deadline with timezone', () => {
  const devpost = readProjectFile('DEVPOST_SUBMISSION_PACK.md');
  assert.ok(
    devpost.includes('January 2, 2027 at 11:00 AM CST'),
    'deadline must include 11:00 AM CST'
  );
});

// ---------------------------------------------------------------------------
// Service worker chromafugue-v14-static parity
// ---------------------------------------------------------------------------

test('v11: sw.js cache name is chromafugue-v14-static', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes("'chromafugue-v14-static'"), 'sw.js must use the v14 cache name');
});

test('v11: sw.js does not reference the old v13 cache name', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(!sw.includes('chromafugue-v13-static'), 'sw.js must not reference v13');
});

test('v11: check.mjs asserts the chromafugue-v14 cache prefix', () => {
  const check = readProjectFile('scripts/check.mjs');
  assert.ok(check.includes('chromafugue-v14'), 'check.mjs must validate the v14 prefix');
});

test('v11: sw.js still precaches all 21 shell and engine files', () => {
  const sw = readProjectFile('sw.js');
  const listMatch = sw.match(/const PRECACHE_URLS = \[([^\]]*)\]/);
  assert.ok(listMatch, 'PRECACHE_URLS must exist');
  const entries = listMatch[1].match(/'[^']+'/g) || [];
  assert.equal(entries.length, 21, 'precache list must keep all 21 entries');
});

test('v11: README and DEVPOST pack reference the v14 cache name', () => {
  const readme = readProjectFile('README.md');
  const devpost = readProjectFile('DEVPOST_SUBMISSION_PACK.md');
  assert.ok(readme.includes('chromafugue-v14-static'), 'README must reference v14 cache');
  assert.ok(devpost.includes('chromafugue-v14-static'), 'DEVPOST must reference v14 cache');
});

// ---------------------------------------------------------------------------
// PRESET INVARIANCE (CRITICAL: byte-identical with v10)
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
  test(`v11: INVARIANCE ${preset.id} fingerprint is ${EXPECTED_FINGERPRINTS[preset.id]}`, () => {
    const { art, score } = makePresetScore(preset);
    const t = computeTelemetry(art.pixels, art.width, art.height, score.notes);
    assert.equal(t.fingerprint, EXPECTED_FINGERPRINTS[preset.id], `${preset.id} fingerprint changed!`);
  });

  test(`v11: INVARIANCE ${preset.id} MIDI byte count is ${EXPECTED_MIDI_BYTES[preset.id]}`, () => {
    const { score } = makePresetScore(preset);
    const midi = buildMidi(score.notes, { tempo: preset.tempo });
    assert.equal(midi.length, EXPECTED_MIDI_BYTES[preset.id], `${preset.id} MIDI bytes changed!`);
  });
}
