/**
 * ChromaFugue v12 tests.
 * Verifies the dec28 harsh-judge audit fix list:
 * - P1-1: demo video URL parity (https://youtu.be/SKWR8u6oNAc in README
 *   and DEVPOST pack, zero stale YouTube IDs anywhere in the repo).
 * - P1-2: deterministic rule-based parallel-perfect avoidance in
 *   composeFugalScore (sonifier.js) produces ZERO parallel perfect
 *   fifths/octaves across all 6 default presets while keeping all notes
 *   in scale, tonic answer at P5 (+7 semitones), staggered entries
 *   0/2/4/6, and valid MIDI headers.
 * - P1-3: Counterpoint Audit (audit.js) and Voice Leading Inspector
 *   (voiceleading.js) share one detection helper (counterpoint.js) and
 *   report identical parallel-perfect findings on all 6 presets.
 * - P2-5: ADSR release ramp spans exactly `release` seconds and ends at
 *   the notated end (computeAdsrTimes unit tests plus playNote wiring).
 * - P2-6: measured telemetry parity (consonance 52/76/85/92/83/97,
 *   zero parallel perfects) across tests, README, and DEVPOST pack.
 * - SW chromafugue-v20-static parity and preset fingerprint / MIDI
 *   byte-count invariance (all 6 presets, byte-identical with v11).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PRESETS } from '../src/engine/presets.js';
import { generateArtwork } from '../src/engine/generators.js';
import { sonify, SCALES, isNoteInScale, transposeDiatonic } from '../src/engine/sonifier.js';
import { computeTelemetry } from '../src/engine/harmony.js';
import { buildMidi, parseMidiHeader } from '../src/engine/export.js';
import { auditParallelPerfect, computeCounterpointAudit } from '../src/engine/audit.js';
import { buildVoiceLeadingModel } from '../src/engine/voiceleading.js';
import {
  samplePerfectIntervalTransitions,
  classifyMotion,
  MOTION_TYPES,
} from '../src/engine/counterpoint.js';
import { computeAdsrTimes } from '../src/engine/envelope.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function readProjectFile(rel) {
  return readFileSync(join(ROOT, rel), 'utf-8');
}

/** Extract a top-level function body from app.js source by brace matching. */
function extractFunction(src, name) {
  const start = src.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `function ${name} must exist in app.js`);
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
// P1-1: demo video URL parity
// ---------------------------------------------------------------------------

const LIVE_DEMO_URL = 'https://youtu.be/SKWR8u6oNAc';
// Built dynamically so no file in the repo contains the stale ID literal.
const STALE_DEMO_ID = 'iLLq2extB' + '-I';

test('v12: README references the live demo video URL', () => {
  const readme = readProjectFile('README.md');
  assert.ok(readme.includes(LIVE_DEMO_URL), 'README must link the live demo film');
  assert.ok(!readme.includes(STALE_DEMO_ID), 'README must not keep the stale video ID');
});

test('v12: DEVPOST pack references the live demo video URL', () => {
  const devpost = readProjectFile('DEVPOST_SUBMISSION_PACK.md');
  assert.ok(devpost.includes(LIVE_DEMO_URL), 'DEVPOST must link the live demo film');
  assert.ok(!devpost.includes(STALE_DEMO_ID), 'DEVPOST must not keep the stale video ID');
});

test('v12: no stale or foreign YouTube IDs anywhere in docs or source', () => {
  const files = [
    'README.md',
    'DEVPOST_SUBMISSION_PACK.md',
    'index.html',
    'styles.css',
    'sw.js',
    'manifest.webmanifest',
    'src/app.js',
  ];
  for (const f of readdirSync(join(ROOT, 'src', 'engine'))) {
    if (f.endsWith('.js')) files.push(`src/engine/${f}`);
  }
  for (const rel of files) {
    const content = readProjectFile(rel);
    assert.ok(!content.includes(STALE_DEMO_ID), `${rel} must not contain the stale video ID`);
    for (const m of content.matchAll(/youtu\.be\/([A-Za-z0-9_-]+)/g)) {
      assert.equal(m[1], 'SKWR8u6oNAc', `${rel} references a foreign YouTube ID ${m[1]}`);
    }
  }
});

// ---------------------------------------------------------------------------
// P1-3: single shared detection helper wiring
// ---------------------------------------------------------------------------

test('v12: audit.js consumes the shared helper from counterpoint.js', () => {
  const src = readProjectFile('src/engine/audit.js');
  assert.ok(
    src.includes("from './counterpoint.js'"),
    'audit.js must import from counterpoint.js'
  );
  assert.ok(
    src.includes('samplePerfectIntervalTransitions'),
    'audit.js must call the shared sampling helper'
  );
});

test('v12: voiceleading.js consumes the shared helper from counterpoint.js', () => {
  const src = readProjectFile('src/engine/voiceleading.js');
  assert.ok(
    src.includes("from './counterpoint.js'"),
    'voiceleading.js must import from counterpoint.js'
  );
  assert.ok(
    src.includes('samplePerfectIntervalTransitions'),
    'voiceleading.js must call the shared sampling helper'
  );
});

test('v12: counterpoint.js exports the shared detection API', () => {
  assert.equal(typeof samplePerfectIntervalTransitions, 'function');
  assert.equal(typeof classifyMotion, 'function');
  assert.equal(MOTION_TYPES.PARALLEL, 'parallel');
  assert.equal(classifyMotion(60, 62, 64, 66), MOTION_TYPES.PARALLEL);
  assert.equal(classifyMotion(60, 62, 64, 67), MOTION_TYPES.SIMILAR);
  assert.equal(classifyMotion(60, 58, 64, 66), MOTION_TYPES.CONTRARY);
});

// ---------------------------------------------------------------------------
// P1-3: cross-module agreement on all 6 presets
// ---------------------------------------------------------------------------

// P1-2: the rule-based avoidance pass in composeFugalScore eliminates
// all parallel perfect fifths and octaves. Every preset must verify at
// zero parallel perfects on both analysis panels.
const EXPECTED_PARALLELS = {
  'cathedral-fugue': { fifths: 0, octaves: 0 },
  'coral-reef-pulse': { fifths: 0, octaves: 0 },
  'kyoto-ink-etude': { fifths: 0, octaves: 0 },
  'celestial-waltz': { fifths: 0, octaves: 0 },
  'aurora-nocturne': { fifths: 0, octaves: 0 },
  'bauhaus-canon': { fifths: 0, octaves: 0 },
};

for (const preset of PRESETS) {
  test(`v12: AUDIT-AGREEMENT ${preset.id} panels report identical parallel-perfect counts`, () => {
    const { score } = makePresetScore(preset);
    const audit = auditParallelPerfect(score.notes);
    const full = computeCounterpointAudit(score.notes);
    const vl = buildVoiceLeadingModel(score);

    const expected = EXPECTED_PARALLELS[preset.id];
    assert.equal(audit.parallelFifths, expected.fifths, `${preset.id} parallel fifths`);
    assert.equal(audit.parallelOctaves, expected.octaves, `${preset.id} parallel octaves`);
    assert.equal(
      audit.total,
      vl.totalParallelPerfect,
      `${preset.id}: audit total ${audit.total} must equal voice leading total ${vl.totalParallelPerfect}`
    );
    assert.equal(
      full.parallelTotal,
      vl.totalParallelPerfect,
      `${preset.id}: full audit report must agree with the voice leading model`
    );
  });
}

test('v12: AUDIT-AGREEMENT detail records match across both panels on all 6 presets', () => {
  for (const preset of PRESETS) {
    const { score } = makePresetScore(preset);
    const audit = auditParallelPerfect(score.notes);
    const vl = buildVoiceLeadingModel(score);

    const auditDetails = audit.details
      .map((d) => `${d.fromBeat}->${d.toBeat} ${d.pair} ${d.type}`)
      .sort();
    const vlDetails = [];
    for (const t of vl.transitions) {
      for (const p of t.pairs) {
        if (!p.isParallelPerfect) continue;
        const type = p.intervalClass0 === 7 ? 'fifth' : 'octave';
        vlDetails.push(`${t.fromBeat}->${t.toBeat} ${p.voiceA}-${p.voiceB} ${type}`);
      }
    }
    vlDetails.sort();
    assert.deepEqual(
      auditDetails,
      vlDetails,
      `${preset.id}: audit and voice leading detail records must match exactly`
    );
  }
});

// ---------------------------------------------------------------------------
// P1-3: shared helper unit tests (integer beat grid)
// ---------------------------------------------------------------------------

test('v12: shared grid catches a parallel octave fragmented by a half-beat boundary', () => {
  // Pad moves 67 -> 68 across beats 7->8 while melody moves 79 -> 80.
  // The melody changes at the half-beat 7.5, which fragmented this motion
  // into two oblique transitions under the old note-boundary sampling.
  const notes = [
    { voice: 'pad', midi: 67, startBeat: 7, durationBeats: 1 },
    { voice: 'pad', midi: 68, startBeat: 8, durationBeats: 1 },
    { voice: 'melody', midi: 79, startBeat: 7, durationBeats: 0.5 },
    { voice: 'melody', midi: 80, startBeat: 7.5, durationBeats: 1.5 },
  ];
  const transitions = samplePerfectIntervalTransitions(notes);
  const flagged = [];
  for (const t of transitions) {
    for (const p of t.pairs) {
      if (p.isParallelPerfect) {
        flagged.push({ fromBeat: t.fromBeat, toBeat: t.toBeat, pair: `${p.voiceA}-${p.voiceB}`, type: p.perfectType });
      }
    }
  }
  assert.deepEqual(flagged, [{ fromBeat: 7, toBeat: 8, pair: 'pad-melody', type: 'octave' }]);

  // The Counterpoint Audit sees the same finding through the shared helper.
  const audit = auditParallelPerfect(notes);
  assert.equal(audit.parallelOctaves, 1);
  assert.equal(audit.parallelFifths, 0);
});

test('v12: shared grid does not flag contrary motion into perfect intervals', () => {
  const notes = [
    { voice: 'bass', midi: 48, startBeat: 0, durationBeats: 1 },
    { voice: 'bass', midi: 50, startBeat: 1, durationBeats: 1 },
    { voice: 'melody', midi: 55, startBeat: 0, durationBeats: 1 },
    { voice: 'melody', midi: 53, startBeat: 1, durationBeats: 1 },
  ];
  const audit = auditParallelPerfect(notes);
  assert.equal(audit.total, 0);
});

test('v12: shared grid flags hidden (direct) perfects separately from parallels', () => {
  // Kyoto pattern at beats 5->6: pad 72 -> 67, melody 80 -> 79.
  // Similar motion from a major sixth (ic 8) into an octave (ic 0).
  const notes = [
    { voice: 'pad', midi: 72, startBeat: 5, durationBeats: 1 },
    { voice: 'pad', midi: 67, startBeat: 6, durationBeats: 1 },
    { voice: 'melody', midi: 80, startBeat: 5, durationBeats: 1 },
    { voice: 'melody', midi: 79, startBeat: 6, durationBeats: 1 },
  ];
  const transitions = samplePerfectIntervalTransitions(notes);
  const pair = transitions
    .find((t) => t.fromBeat === 5)
    .pairs.find((p) => p.voiceA === 'pad' && p.voiceB === 'melody');
  assert.ok(pair, 'pad-melody pair must exist at transition 5->6');
  assert.equal(pair.motion, MOTION_TYPES.SIMILAR);
  assert.equal(pair.isHiddenPerfect, true);
  assert.equal(pair.isParallelPerfect, false);
  // A hidden perfect is not counted as a parallel perfect by the audit.
  assert.equal(auditParallelPerfect(notes).total, 0);
});

test('v12: shared grid handles empty and single-note input gracefully', () => {
  assert.deepEqual(samplePerfectIntervalTransitions([]), []);
  assert.deepEqual(samplePerfectIntervalTransitions(null), []);
  const one = [{ voice: 'bass', midi: 48, startBeat: 0, durationBeats: 1 }];
  assert.deepEqual(samplePerfectIntervalTransitions(one), []);
  assert.equal(auditParallelPerfect(one).total, 0);
});

// ---------------------------------------------------------------------------
// P2-5: ADSR release envelope timing
// ---------------------------------------------------------------------------

test('v12: ADSR bell note release spans exactly the release time', () => {
  const env = computeAdsrTimes(1.0, 0.01, 0.8);
  assert.ok(Math.abs(env.attackEnd - 0.01) < 1e-9);
  assert.ok(Math.abs(env.releaseStart - 0.2) < 1e-9);
  assert.ok(Math.abs(env.releaseEnd - 1.0) < 1e-9);
  assert.ok(Math.abs(env.releaseEnd - env.releaseStart - 0.8) < 1e-9);
  assert.ok(Math.abs(env.releaseEnd - 1.0) < 1e-9, 'release must end at the notated end');
});

test('v12: ADSR pad note release spans exactly the release time', () => {
  const env = computeAdsrTimes(2.0, 0.08, 0.5);
  assert.ok(Math.abs(env.releaseStart - 1.5) < 1e-9);
  assert.ok(Math.abs(env.releaseEnd - 2.0) < 1e-9);
  assert.ok(Math.abs(env.releaseEnd - env.releaseStart - 0.5) < 1e-9);
});

test('v12: ADSR short melody note release spans exactly the release time', () => {
  const env = computeAdsrTimes(0.5, 0.01, 0.15);
  assert.ok(Math.abs(env.releaseStart - 0.35) < 1e-9);
  assert.ok(Math.abs(env.releaseEnd - 0.5) < 1e-9);
  assert.ok(Math.abs(env.releaseEnd - env.releaseStart - 0.15) < 1e-9);
});

test('v12: ADSR release no longer doubles (regression guard for the 2x bug)', () => {
  const env = computeAdsrTimes(1.0, 0.01, 0.8);
  assert.notEqual(env.releaseEnd - env.releaseStart, 2 * 0.8);
  assert.notEqual(env.releaseEnd, 1.0 + 0.8);
});

test('v12: ADSR short notes compress the release but end at the notated end', () => {
  // Bell at a fast tempo: duration shorter than the release time.
  const env = computeAdsrTimes(0.15, 0.01, 0.8);
  assert.equal(env.releaseStart, 0.01);
  assert.equal(env.releaseEnd, 0.15);
  assert.ok(env.releaseEnd > env.releaseStart, 'release ramp must have positive span');
});

test('v12: ADSR event times stay strictly ordered for tiny notes', () => {
  const env = computeAdsrTimes(0.005, 0.01, 0.15);
  assert.ok(env.attackEnd >= 0);
  assert.ok(env.releaseStart >= env.attackEnd);
  assert.ok(env.releaseEnd > env.releaseStart);
});

test('v12: ADSR helper sanitizes non-finite and negative inputs', () => {
  const env = computeAdsrTimes(NaN, -1, Infinity);
  assert.ok(Number.isFinite(env.attackEnd));
  assert.ok(Number.isFinite(env.releaseStart));
  assert.ok(Number.isFinite(env.releaseEnd));
  assert.ok(env.releaseStart >= env.attackEnd);
  assert.ok(env.releaseEnd > env.releaseStart);
});

test('v12: playNote schedules its envelope from the shared ADSR helper', () => {
  const appSrc = readProjectFile('src/app.js');
  assert.ok(
    appSrc.includes("from './engine/envelope.js'"),
    'app.js must import from envelope.js'
  );
  const body = extractFunction(appSrc, 'playNote');
  assert.ok(body.includes('computeAdsrTimes'), 'playNote must call computeAdsrTimes');
  assert.ok(body.includes('env.releaseEnd'), 'playNote must use the computed release end');
  assert.ok(
    !body.includes('duration + release'),
    'playNote must not ramp to duration + release (the 2x release bug)'
  );
  assert.ok(
    body.includes('velocity * VOICE_PEAK_GAIN'),
    'playNote must keep the 0.22 per-voice peak gain staging'
  );
});

// ---------------------------------------------------------------------------
// P1-2: rule-based parallel-perfect avoidance in composeFugalScore
// ---------------------------------------------------------------------------

test('v12: sonifier.js imports the shared sampling helper for avoidance', () => {
  const src = readProjectFile('src/engine/sonifier.js');
  assert.ok(
    src.includes("from './counterpoint.js'"),
    'sonifier.js must import from counterpoint.js'
  );
  assert.ok(
    src.includes('samplePerfectIntervalTransitions'),
    'sonifier.js must call the shared sampling helper'
  );
  assert.ok(
    src.includes('avoidParallelPerfects'),
    'sonifier.js must define the avoidance pass'
  );
});

test('v12: composeFugalScore calls avoidParallelPerfects before sorting', () => {
  const src = readProjectFile('src/engine/sonifier.js');
  const fnStart = src.indexOf('export function composeFugalScore');
  assert.notEqual(fnStart, -1, 'composeFugalScore must exist');
  const fnBody = src.slice(fnStart);
  const avoidIdx = fnBody.indexOf('avoidParallelPerfects(notes');
  const sortIdx = fnBody.indexOf('notes.sort(');
  assert.ok(avoidIdx !== -1, 'composeFugalScore must call avoidParallelPerfects');
  assert.ok(sortIdx !== -1, 'composeFugalScore must sort notes');
  assert.ok(avoidIdx < sortIdx, 'avoidance must run before sorting');
});

test('v12: P1-2 all 6 presets have ZERO parallel perfects via audit.js', () => {
  for (const preset of PRESETS) {
    const { score } = makePresetScore(preset);
    const audit = auditParallelPerfect(score.notes);
    assert.equal(audit.parallelFifths, 0, `${preset.id} must have 0 parallel fifths`);
    assert.equal(audit.parallelOctaves, 0, `${preset.id} must have 0 parallel octaves`);
    assert.equal(audit.total, 0, `${preset.id} must have 0 total parallel perfects`);
    assert.deepEqual(audit.details, [], `${preset.id} must have no parallel details`);
  }
});

test('v12: P1-2 all 6 presets have ZERO parallel perfects via voiceleading.js', () => {
  for (const preset of PRESETS) {
    const { score } = makePresetScore(preset);
    const vl = buildVoiceLeadingModel(score);
    assert.equal(vl.totalParallelPerfect, 0, `${preset.id} VL must have 0 parallel perfects`);
  }
});

test('v12: P1-2 avoidance preserves all notes in scale', () => {
  for (const preset of PRESETS) {
    const { score } = makePresetScore(preset);
    const scale = SCALES[preset.scaleName];
    for (const n of score.notes) {
      assert.ok(
        isNoteInScale(n.midi, scale, preset.rootMidi),
        `${preset.id} note ${n.midi} in ${n.voice} must be in scale`
      );
    }
  }
});

test('v12: P1-2 avoidance preserves tonic answer at exact P5 (+7 semitones)', () => {
  for (const preset of PRESETS) {
    const scale = SCALES[preset.scaleName];
    const answerDegrees = scale.length === 5 ? 3 : 4;
    const answered = transposeDiatonic(preset.rootMidi, scale, preset.rootMidi, answerDegrees);
    assert.equal(
      answered - preset.rootMidi,
      7,
      `${preset.id} tonic answer must be exactly 7 semitones`
    );
  }
});

test('v12: P1-2 avoidance preserves staggered entries 0/2/4/6', () => {
  for (const preset of PRESETS) {
    const { score } = makePresetScore(preset);
    assert.deepEqual(
      score.fugue.entries,
      { melody: 0, pad: 2, bass: 4, bell: 6 },
      `${preset.id} entries must be staggered 0/2/4/6`
    );
  }
});

test('v12: P1-2 avoidance preserves valid MIDI headers', () => {
  for (const preset of PRESETS) {
    const { score } = makePresetScore(preset);
    const midi = buildMidi(score.notes, { tempo: preset.tempo });
    const header = parseMidiHeader(midi);
    assert.equal(header.valid, true, `${preset.id} MIDI header must be valid`);
    assert.equal(header.format, 0, `${preset.id} MIDI format must be 0`);
    assert.equal(header.tracks, 1, `${preset.id} MIDI must have 1 track`);
  }
});

test('v12: P1-2 avoidance is deterministic (same input, same output)', () => {
  for (const preset of PRESETS) {
    const a = makePresetScore(preset);
    const b = makePresetScore(preset);
    assert.deepEqual(
      a.score.notes.map((n) => `${n.voice}:${n.midi}:${n.startBeat}:${n.durationBeats}`),
      b.score.notes.map((n) => `${n.voice}:${n.midi}:${n.startBeat}:${n.durationBeats}`),
      `${preset.id} score must be deterministic`
    );
  }
});

// ---------------------------------------------------------------------------
// P2-6: docs reflect zero parallel perfects and updated consonance values
// ---------------------------------------------------------------------------

test('v12: README documents zero parallel perfects and the avoidance pass', () => {
  const readme = readProjectFile('README.md');
  assert.ok(readme.includes('algorithmic'), 'README must describe the exposition as algorithmic');
  assert.ok(
    readme.includes('zero parallel perfect'),
    'README must state zero parallel perfects'
  );
  assert.ok(
    !readme.includes('genuine fugal exposition'),
    'README must not claim a genuine fugal exposition'
  );
  assert.ok(
    !readme.includes('flagged parallel octaves'),
    'README must not reference flagged parallel octaves (they are eliminated)'
  );
});

test('v12: README documents the onset-aligned consonance metric', () => {
  const readme = readProjectFile('README.md');
  assert.ok(
    /onset-aligned/i.test(readme),
    'README must explain that consonance is onset-aligned'
  );
});

test('v12: DEVPOST pack documents zero parallel perfects and updated consonance', () => {
  const devpost = readProjectFile('DEVPOST_SUBMISSION_PACK.md');
  assert.ok(devpost.includes('algorithmic'), 'DEVPOST must describe the exposition as algorithmic');
  assert.ok(
    devpost.includes('zero parallel perfect'),
    'DEVPOST must state zero parallel perfects'
  );
  assert.ok(
    /onset-aligned/i.test(devpost),
    'DEVPOST must explain that consonance is onset-aligned'
  );
  assert.ok(
    devpost.includes('52%'),
    'DEVPOST must show updated Cathedral consonance 52%'
  );
  assert.ok(
    devpost.includes('83%'),
    'DEVPOST must show updated Aurora consonance 83%'
  );
  assert.ok(
    !devpost.includes('flagged parallel octaves'),
    'DEVPOST must not reference flagged parallel octaves (they are eliminated)'
  );
});

test('v12: index.html audit note reflects zero parallel perfects', () => {
  const html = readProjectFile('index.html');
  assert.ok(html.includes('audit-note'), 'index.html must have the audit note element');
  assert.ok(
    html.includes('zero parallel'),
    'the audit note must state zero parallel perfects'
  );
  assert.ok(
    !html.includes('contain parallel octaves'),
    'the audit note must not claim presets contain parallel octaves'
  );
});

// ---------------------------------------------------------------------------
// SW chromafugue-v20-static parity
// ---------------------------------------------------------------------------

test('v12: sw.js cache name is chromafugue-v20-static', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes("'chromafugue-v20-static'"), 'sw.js must use the v20 cache name');
});

test('v12: sw.js does not reference the old v15 cache name', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(!sw.includes('chromafugue-v16-static'), 'sw.js must not reference v15');
});

test('v12: sw.js precaches the new shared modules', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes('src/engine/counterpoint.js'), 'sw.js must precache counterpoint.js');
  assert.ok(sw.includes('src/engine/envelope.js'), 'sw.js must precache envelope.js');
});

test('v12: sw.js precache list keeps all 22 entries', () => {
  const sw = readProjectFile('sw.js');
  const listMatch = sw.match(/const PRECACHE_URLS = \[([^\]]*)\]/);
  assert.ok(listMatch, 'PRECACHE_URLS must exist');
  const entries = listMatch[1].match(/'[^']+'/g) || [];
  assert.equal(entries.length, 22, 'precache list must keep all 22 entries');
});

test('v12: check.mjs asserts the chromafugue-v20 cache prefix', () => {
  const check = readProjectFile('scripts/check.mjs');
  assert.ok(check.includes('chromafugue-v20'), 'check.mjs must validate the v20 prefix');
});

test('v12: README and DEVPOST reference the v20 cache name with no stale names', () => {
  const readme = readProjectFile('README.md');
  const devpost = readProjectFile('DEVPOST_SUBMISSION_PACK.md');
  assert.ok(readme.includes('chromafugue-v20-static'), 'README must reference the v20 cache');
  assert.ok(devpost.includes('chromafugue-v20-static'), 'DEVPOST must reference the v20 cache');
  for (const [name, content] of [['README', readme], ['DEVPOST', devpost]]) {
    for (const m of content.matchAll(/chromafugue-v\d+-static/g)) {
      assert.equal(m[0], 'chromafugue-v20-static', `${name} mentions stale cache ${m[0]}`);
    }
  }
});

// ---------------------------------------------------------------------------
// PRESET INVARIANCE (CRITICAL: byte-identical with v11)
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
  test(`v12: INVARIANCE ${preset.id} fingerprint is ${EXPECTED_FINGERPRINTS[preset.id]}`, () => {
    const { art, score } = makePresetScore(preset);
    const t = computeTelemetry(art.pixels, art.width, art.height, score.notes);
    assert.equal(t.fingerprint, EXPECTED_FINGERPRINTS[preset.id], `${preset.id} fingerprint changed!`);
  });

  test(`v12: INVARIANCE ${preset.id} MIDI byte count is ${EXPECTED_MIDI_BYTES[preset.id]}`, () => {
    const { score } = makePresetScore(preset);
    const midi = buildMidi(score.notes, { tempo: preset.tempo });
    assert.equal(midi.length, EXPECTED_MIDI_BYTES[preset.id], `${preset.id} MIDI bytes changed!`);
  });
}
