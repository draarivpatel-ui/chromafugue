/**
 * v15 regression tests: P1-1 remote-OOM/hang via crafted share links and
 * P2-1 / P2-2 infinite-loop guards (fresh-judge audit 2026-12-30).
 *
 * P1-1 is fixed with three layers of defense:
 *   1. share.js decode clamps lsystem iterations to the engine safe
 *      range 1..7 (other engines keep their valid ranges).
 *   2. app.js clamps engine params to the active engine's slider bounds
 *      in generate() before any generator runs.
 *   3. expandLSystem hard-caps iterations at MAX_LSYSTEM_ITERATIONS and
 *      the expanded string at MAX_LSYSTEM_CHARS.
 * P2-1: extractFeatures sanitizes beats (non-finite, <= 0, or above
 * MAX_SONIFY_BEATS yield zero beats). P2-2: fitToVoiceRange returns a
 * finite fallback on non-finite pitch or range inputs.
 *
 * CRITICAL INVARIANT: all 6 built-in presets must remain bit-exact
 * (fingerprints, counterpoint notes, telemetry, MIDI bytes).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeFugueHash } from '../src/engine/share.js';
import {
  expandLSystem,
  lsystem,
  generateArtwork,
  MAX_LSYSTEM_ITERATIONS,
  MAX_LSYSTEM_CHARS,
} from '../src/engine/generators.js';
import {
  sonify,
  extractFeatures,
  fitToVoiceRange,
  MAX_SONIFY_BEATS,
} from '../src/engine/sonifier.js';
import { buildMidi } from '../src/engine/export.js';
import { computeTelemetry } from '../src/engine/harmony.js';
import { PRESETS } from '../src/engine/presets.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const readProjectFile = (rel) => readFileSync(join(ROOT, rel), 'utf-8');

// Default app L-system rules (app.js ENGINE_DEFAULT_PARAMS.lsystem and the
// kyoto-ink-etude preset share these rules).
const APP_RULES = { X: 'FL[+X]FL[-X]+FX', F: 'FF' };
const GENERATOR_RULES = { X: 'F[+X][-X]FX', F: 'FF' };

// Valid expansion sizes measured at HEAD 8c568d4 before the P1-1 fix.
// The caps must never alter these.
const VALID_EXPANSION_LENGTHS = {
  kyotoRulesIt6: 6000,
  kyotoRulesIt7: 18201,
  generatorRulesIt7: 12863,
};

function timed(fn) {
  const t0 = performance.now();
  const result = fn();
  return { result, ms: performance.now() - t0 };
}

// ---------------------------------------------------------------------------
// P1-1 layer 1: share.js decode enforces per-engine bounds on iterations
// ---------------------------------------------------------------------------

test('v15: decode clamps hostile lsystem iterations to the engine safe max', () => {
  for (const raw of ['8000', '16', '22', '30', '999999']) {
    const decoded = decodeFugueHash(`#fugue=v=1~e=lsystem~it=${raw}`);
    assert.ok(decoded !== null, `it=${raw}: decode should succeed`);
    assert.equal(decoded.engine, 'lsystem');
    assert.equal(decoded.engineParams.iterations, 7, `it=${raw} must clamp to 7`);
  }
});

test('v15: decode rejects non-finite lsystem iterations silently', () => {
  for (const raw of ['NaN', 'Infinity', '-Infinity', 'abc']) {
    const decoded = decodeFugueHash(`#fugue=v=1~e=lsystem~it=${raw}`);
    assert.ok(decoded !== null, `it=${raw}: decode should still succeed`);
    assert.equal(decoded.engineParams.iterations, undefined, `it=${raw} must be rejected`);
  }
});

test('v15: decode clamps sub-minimum lsystem iterations to 1', () => {
  for (const raw of ['0', '-5', '-100', '']) {
    const decoded = decodeFugueHash(`#fugue=v=1~e=lsystem~it=${raw}`);
    assert.ok(decoded !== null);
    assert.equal(decoded.engineParams.iterations, 1, `it=${raw} must clamp to 1`);
  }
});

test('v15: decode keeps valid lsystem iterations bit-exact', () => {
  for (const [raw, expected] of [['1', 1], ['6', 6], ['7', 7]]) {
    const decoded = decodeFugueHash(`#fugue=v=1~e=lsystem~it=${raw}`);
    assert.ok(decoded !== null);
    assert.equal(decoded.engineParams.iterations, expected, `it=${raw} must stay ${expected}`);
  }
});

test('v15: decode keeps the reaction-diffusion iteration range intact', () => {
  for (const [raw, expected] of [['1', 1], ['500', 500], ['5000', 5000], ['8000', 8000]]) {
    const decoded = decodeFugueHash(`#fugue=v=1~e=reaction-diffusion~it=${raw}`);
    assert.ok(decoded !== null);
    assert.equal(decoded.engineParams.iterations, expected, `RD it=${raw} must stay ${expected}`);
  }
});

test('v15: decode still scopes the it key to the declared engine', () => {
  const voronoi = decodeFugueHash('#fugue=v=1~e=voronoi~it=5000~cp=48');
  assert.ok(voronoi !== null);
  assert.equal(voronoi.engineParams.iterations, undefined);
  assert.equal(voronoi.engineParams.cellCount, 48);
  const epicycles = decodeFugueHash('#fugue=v=1~e=epicycles~it=8000~ec=14');
  assert.ok(epicycles !== null);
  assert.equal(epicycles.engineParams.iterations, undefined);
  assert.equal(epicycles.engineParams.epicycleCount, 14);
});

test('v15: share.js declares the per-engine decode bounds', () => {
  const share = readProjectFile('src/engine/share.js');
  assert.ok(share.includes('ENGINE_PARAM_BOUNDS'), 'share.js must define ENGINE_PARAM_BOUNDS');
  assert.ok(
    share.includes('lsystem: { iterations: [1, 7] }'),
    'share.js must bound lsystem iterations to 1..7 at decode'
  );
});

// ---------------------------------------------------------------------------
// P1-1 layer 3: expandLSystem hard iteration and length caps
// ---------------------------------------------------------------------------

test('v15: expandLSystem caps hostile iteration counts at the engine safe max', () => {
  const expected = expandLSystem('X', APP_RULES, 7);
  assert.equal(expected.length, VALID_EXPANSION_LENGTHS.kyotoRulesIt7);
  for (const it of [16, 22, 8000, 100000]) {
    const { result, ms } = timed(() => expandLSystem('X', APP_RULES, it));
    assert.equal(result, expected, `it=${it} must expand exactly like it=7`);
    assert.ok(ms < 20, `it=${it} took ${ms}ms, must be under 20ms`);
  }
});

test('v15: expandLSystem terminates instantly on non-finite iterations', () => {
  for (const it of [Infinity, -Infinity, NaN, undefined, -5]) {
    const { result, ms } = timed(() => expandLSystem('X', APP_RULES, it));
    assert.equal(result, 'X', `it=${it} must return the axiom unexpanded`);
    assert.ok(ms < 20, `it=${it} took ${ms}ms, must be under 20ms`);
  }
});

test('v15: expandLSystem caps explosive rules at MAX_LSYSTEM_CHARS', () => {
  for (const ruleSize of [1000, 1000000]) {
    const rules = { X: 'X'.repeat(ruleSize) };
    const { result, ms } = timed(() => expandLSystem('X', rules, 7));
    assert.ok(result.length <= MAX_LSYSTEM_CHARS, `rule size ${ruleSize} must be capped`);
    assert.ok(ms < 20, `rule size ${ruleSize} took ${ms}ms, must be under 20ms`);
  }
  // A hostile rule combined with a hostile iteration count still terminates.
  const { result, ms } = timed(() => expandLSystem('X', { X: 'X'.repeat(1000), F: 'FF' }, 8000));
  assert.ok(result.length <= MAX_LSYSTEM_CHARS);
  assert.ok(ms < 20, `combined hostile call took ${ms}ms, must be under 20ms`);
});

test('v15: expandLSystem valid expansions are bit-exact unchanged', () => {
  assert.equal(expandLSystem('X', APP_RULES, 6).length, VALID_EXPANSION_LENGTHS.kyotoRulesIt6);
  assert.equal(expandLSystem('X', APP_RULES, 7).length, VALID_EXPANSION_LENGTHS.kyotoRulesIt7);
  assert.equal(
    expandLSystem('X', GENERATOR_RULES, 7).length,
    VALID_EXPANSION_LENGTHS.generatorRulesIt7
  );
  assert.equal(expandLSystem('F', { F: 'FF' }, 3), 'FFFFFFFF');
  assert.equal(expandLSystem('ABC', { A: 'X' }, 0), 'ABC');
  assert.equal(expandLSystem('A?B', { A: 'XX' }, 1), 'XX?B');
  // Fractional iteration counts keep their exact pre-fix loop semantics.
  assert.equal(expandLSystem('F', { F: 'FF' }, 2.5).length, 8);
});

test('v15: L-system caps sit well above every valid preset expansion', () => {
  assert.equal(MAX_LSYSTEM_ITERATIONS, 7);
  const largestValid = Math.max(...Object.values(VALID_EXPANSION_LENGTHS));
  assert.ok(
    MAX_LSYSTEM_CHARS > largestValid * 4,
    `MAX_LSYSTEM_CHARS ${MAX_LSYSTEM_CHARS} must be well above the largest valid expansion ${largestValid}`
  );
  const kyoto = PRESETS.find((p) => p.id === 'kyoto-ink-etude');
  const presetExpansion = expandLSystem(
    kyoto.engineParams.axiom,
    kyoto.engineParams.rules,
    kyoto.engineParams.iterations
  );
  assert.equal(presetExpansion.length, VALID_EXPANSION_LENGTHS.kyotoRulesIt6);
  assert.ok(presetExpansion.length < MAX_LSYSTEM_CHARS);
});

test('v15: lsystem engine terminates quickly on hostile iterations', () => {
  const baseline = lsystem({ seed: 3017, iterations: 7, axiom: 'X', rules: APP_RULES });
  for (const it of [16, 8000, Infinity, NaN]) {
    const { result, ms } = timed(() =>
      lsystem({ seed: 3017, iterations: it, axiom: 'X', rules: APP_RULES })
    );
    assert.ok(ms < 20, `lsystem it=${it} took ${ms}ms, must be under 20ms`);
    if (Number.isFinite(it)) {
      assert.equal(result.segments.length, baseline.segments.length, `it=${it} must match it=7`);
      assert.equal(result.expanded, baseline.expanded);
    } else {
      assert.equal(result.segments.length, 0, `it=${it} must produce no segments`);
    }
  }
});

// ---------------------------------------------------------------------------
// P1-1 end to end: hostile share hash decodes and expands safely
// ---------------------------------------------------------------------------

test('v15: hostile share hashes decode and expand in under 20ms', () => {
  for (const raw of ['8000', '16', '22', 'NaN', 'Infinity']) {
    const { result, ms } = timed(() => {
      const decoded = decodeFugueHash(`#fugue=v=1~e=lsystem~it=${raw}`);
      assert.ok(decoded !== null, `it=${raw}: decode should succeed`);
      const iterations = decoded.engineParams.iterations;
      return expandLSystem('X', APP_RULES, iterations === undefined ? 6 : iterations);
    });
    assert.ok(result.length <= MAX_LSYSTEM_CHARS, `it=${raw} expansion must be capped`);
    assert.ok(ms < 20, `it=${raw} decode+expand took ${ms}ms, must be under 20ms`);
  }
});

test('v15: full lsystem artwork from a hostile hash stays bounded', () => {
  const decoded = decodeFugueHash('#fugue=v=1~e=lsystem~it=8000');
  assert.ok(decoded !== null);
  assert.equal(decoded.engineParams.iterations, 7);
  const baseline = generateArtwork(
    'lsystem',
    { seed: 3017, iterations: 7, axiom: 'X', rules: APP_RULES, angle: 18, curl: 0.12, taper: 0.78, stepLength: 5, width: 64, height: 64 },
    { inkColor: [25, 20, 35], paperColor: [242, 236, 224], washiWash: 14 }
  );
  const { result: art, ms } = timed(() =>
    generateArtwork(
      'lsystem',
      {
        seed: 3017,
        ...decoded.engineParams,
        axiom: 'X',
        rules: APP_RULES,
        angle: 18,
        curl: 0.12,
        taper: 0.78,
        stepLength: 5,
        width: 64,
        height: 64,
      },
      { inkColor: [25, 20, 35], paperColor: [242, 236, 224], washiWash: 14 }
    )
  );
  assert.ok(ms < 20, `hostile artwork took ${ms}ms, must be under 20ms`);
  assert.equal(art.pixels.length, 64 * 64 * 4);
  assert.equal(art.meta.lsystem.segments.length, baseline.meta.lsystem.segments.length);
  assert.deepEqual(art.pixels, baseline.pixels, 'hostile hash must render identically to it=7');
});

test('v15: app.js clamps engine params to slider bounds before generation', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('function clampEngineParams'), 'app.js must define clampEngineParams');
  assert.ok(
    app.includes('...clampEngineParams(state.engine, state.engineParams)'),
    'app.js generate() must clamp engine params before calling a generator'
  );
  assert.ok(
    app.includes("{ key: 'iterations', label: 'Iterations', min: 1, max: 7"),
    'app.js lsystem iterations slider must stay 1..7'
  );
});

// ---------------------------------------------------------------------------
// P2-1: sonify / extractFeatures beats bound
// ---------------------------------------------------------------------------

const smallPixels = () => new Uint8ClampedArray(40 * 40 * 4).fill(128);

test('v15: sonify terminates instantly on Infinity beats', () => {
  const { result, ms } = timed(() => sonify(smallPixels(), 40, 40, { beats: Infinity, seed: 1 }));
  assert.equal(result.features.length, 0);
  assert.equal(result.score.notes.length, 0);
  assert.ok(ms < 20, `sonify beats=Infinity took ${ms}ms, must be under 20ms`);
});

test('v15: sonify terminates instantly on absurdly huge beats', () => {
  for (const beats of [1e9, 1e12, Number.MAX_SAFE_INTEGER]) {
    const { result, ms } = timed(() => sonify(smallPixels(), 40, 40, { beats, seed: 1 }));
    assert.equal(result.features.length, 0, `beats=${beats} must yield zero features`);
    assert.equal(result.score.notes.length, 0);
    assert.ok(ms < 20, `sonify beats=${beats} took ${ms}ms, must be under 20ms`);
  }
});

test('v15: sonify preserves zero-beat behavior for NaN and non-positive beats', () => {
  for (const beats of [NaN, -1, 0, -Infinity]) {
    const { result } = timed(() => sonify(smallPixels(), 40, 40, { beats, seed: 1 }));
    assert.equal(result.features.length, 0, `beats=${beats} must yield zero features`);
    assert.equal(result.score.notes.length, 0);
  }
});

test('v15: sonify keeps valid beat counts unchanged', () => {
  for (const beats of [12, 16, 64]) {
    const { result } = timed(() => sonify(smallPixels(), 40, 40, { beats, seed: 1 }));
    assert.equal(result.features.length, beats, `beats=${beats} must yield ${beats} features`);
    assert.ok(result.score.notes.length > 0);
  }
  const defaultBeats = sonify(smallPixels(), 40, 40, { seed: 1 });
  assert.equal(defaultBeats.features.length, 16, 'default beats must stay 16');
});

test('v15: extractFeatures rejects beats above MAX_SONIFY_BEATS', () => {
  assert.equal(MAX_SONIFY_BEATS, 256);
  assert.equal(extractFeatures(smallPixels(), 40, 40, { beats: 257 }).length, 0);
  assert.equal(extractFeatures(smallPixels(), 40, 40, { beats: 1e9 }).length, 0);
  assert.equal(extractFeatures(smallPixels(), 40, 40, { beats: Infinity }).length, 0);
  assert.equal(extractFeatures(smallPixels(), 40, 40, { beats: 256 }).length, 256);
  assert.equal(extractFeatures(smallPixels(), 40, 40, { beats: 64 }).length, 64);
});

// ---------------------------------------------------------------------------
// P2-2: fitToVoiceRange non-finite guard
// ---------------------------------------------------------------------------

test('v15: fitToVoiceRange terminates on non-finite pitch inputs', () => {
  for (const midi of [Infinity, -Infinity, NaN]) {
    const { result, ms } = timed(() => fitToVoiceRange(midi, 28, 52));
    assert.ok(Number.isFinite(result), `midi=${midi} must return a finite pitch`);
    assert.ok(result >= 28 && result <= 52, `midi=${midi} must land inside the range`);
    assert.ok(ms < 20, `midi=${midi} took ${ms}ms, must be under 20ms`);
  }
});

test('v15: fitToVoiceRange terminates on non-finite range bounds', () => {
  for (const args of [[60, Infinity, 72], [60, 48, NaN], [60, -Infinity, Infinity], [NaN, NaN, NaN]]) {
    const { result, ms } = timed(() => fitToVoiceRange(...args));
    assert.ok(Number.isFinite(result), `args=${args} must return a finite pitch`);
    assert.ok(ms < 20, `args=${args} took ${ms}ms, must be under 20ms`);
  }
});

test('v15: fitToVoiceRange keeps finite behavior bit-exact', () => {
  assert.equal(fitToVoiceRange(60, 48, 72), 60);
  assert.equal(fitToVoiceRange(40, 48, 72), 52);
  assert.equal(fitToVoiceRange(84, 48, 72), 72);
  assert.equal(fitToVoiceRange(60, 28, 52), 48);
  for (const midi of [28, 40, 52, 60, 72, 84, 96]) {
    const fitted = fitToVoiceRange(midi, 48, 72);
    assert.equal(((fitted - midi) % 12 + 12) % 12, 0, 'pitch class must be preserved');
    assert.ok(fitted >= 48 && fitted <= 72);
  }
});

// ---------------------------------------------------------------------------
// CRITICAL INVARIANT: all 6 built-in presets remain bit-exact
// ---------------------------------------------------------------------------

const EXPECTED_PRESETS = {
  'cathedral-fugue': {
    fingerprint: '16f2540d', entropy: 7.27, harmonyScore: 100, symmetryIndex: 80,
    consonanceRatio: 52, noteCount: 35, midiBytes: 357,
    notesSha256: '1e71686932dadcad1ef798c6ee892b852d97e55139003ed8bec8a56ff599d249',
    midiSha256: '0ee0e2868e7fd7ee21dd94322847b6df4730a66d68edf5dad06fa083afab3f67',
  },
  'coral-reef-pulse': {
    fingerprint: 'ccec463a', entropy: 6.23, harmonyScore: 100, symmetryIndex: 86,
    consonanceRatio: 76, noteCount: 35, midiBytes: 356,
    notesSha256: 'a3006fa9dbecc7c306baba631b5e1778c601dffa996198d4a3c365371cba2098',
    midiSha256: 'f66fe8a056a78e27d5da1809e1e172bb90cf7bda150ee9a0bd4b81086940de2d',
  },
  'kyoto-ink-etude': {
    fingerprint: 'e5f85061', entropy: 2.84, harmonyScore: 36, symmetryIndex: 89,
    consonanceRatio: 85, noteCount: 44, midiBytes: 429,
    notesSha256: '15a84bc36cc91a93485d97f803c9aaa1cf628ef1a4a1a089ac2a099a937a4d4f',
    midiSha256: '821f753f6dacbc36d31eddf833afc021f8e201f7a5ab458b79686e6f816e940a',
  },
  'celestial-waltz': {
    fingerprint: '7a691abf', entropy: 2.17, harmonyScore: 100, symmetryIndex: 96,
    consonanceRatio: 92, noteCount: 28, midiBytes: 295,
    notesSha256: '6e5f95ff77e827667937eab532049848a174936d4554d4836e3ccc9feb4c49f5',
    midiSha256: '0b76fc1951377af7bfb93f255121311c77a3d4cfc74a038a79c6e847fba114b2',
  },
  'aurora-nocturne': {
    fingerprint: 'b7b4f80d', entropy: 6.21, harmonyScore: 100, symmetryIndex: 91,
    consonanceRatio: 83, noteCount: 35, midiBytes: 359,
    notesSha256: '36563144c06fc18b879177680385fdedd0b6d72754294917b2c17b23cb14ef35',
    midiSha256: 'd4f465c24c2efbcd9e479cb4fe640fb7d40685bc963e3ae750f038f6ce00d41f',
  },
  'bauhaus-canon': {
    fingerprint: '5d595333', entropy: 6.68, harmonyScore: 100, symmetryIndex: 83,
    consonanceRatio: 97, noteCount: 35, midiBytes: 358,
    notesSha256: 'cd87d99ed3f5407c522a172fb6f63f11c9a5e23292f0ae5f88730f34a3997b5f',
    midiSha256: '4d99e2775cdea39834d9bef863cb46d2e5efac213e6f3865fdce49af82f4298e',
  },
};

// Full-resolution pipeline per preset, computed once and shared by the
// invariant tests below (identical to scripts/measure.mjs).
const presetPipelineCache = new Map();
function presetPipeline(preset) {
  if (!presetPipelineCache.has(preset.id)) {
    const isRD = preset.engine === 'reaction-diffusion';
    const w = isRD ? 240 : 480;
    const h = isRD ? 240 : 480;
    const art = generateArtwork(
      preset.engine,
      { ...preset.engineParams, width: w, height: h },
      preset.renderOptions
    );
    const { score } = sonify(art.pixels, art.width, art.height, {
      beats: preset.beats,
      scanMode: preset.scanMode,
      scaleName: preset.scaleName,
      rootMidi: preset.rootMidi,
      tempo: preset.tempo,
      seed: preset.engineParams.seed,
    });
    const telemetry = computeTelemetry(art.pixels, art.width, art.height, score.notes);
    const midi = buildMidi(score.notes, { tempo: preset.tempo });
    presetPipelineCache.set(preset.id, {
      telemetry,
      noteCount: score.notes.length,
      notesSha256: createHash('sha256').update(JSON.stringify(score.notes)).digest('hex'),
      midiBytes: midi.length,
      midiSha256: createHash('sha256').update(Buffer.from(midi)).digest('hex'),
    });
  }
  return presetPipelineCache.get(preset.id);
}

test('v15: all 6 preset artwork fingerprints are bit-exact unchanged', () => {
  assert.equal(PRESETS.length, 6);
  for (const preset of PRESETS) {
    const expected = EXPECTED_PRESETS[preset.id];
    assert.ok(expected, `no expected values for preset ${preset.id}`);
    const { telemetry } = presetPipeline(preset);
    assert.equal(telemetry.fingerprint, expected.fingerprint, `${preset.id} fingerprint changed`);
  }
});

test('v15: all 6 preset counterpoint notes and MIDI exports are bit-exact', () => {
  for (const preset of PRESETS) {
    const expected = EXPECTED_PRESETS[preset.id];
    const pipeline = presetPipeline(preset);
    assert.equal(pipeline.noteCount, expected.noteCount, `${preset.id} note count changed`);
    assert.equal(pipeline.notesSha256, expected.notesSha256, `${preset.id} notes changed`);
    assert.equal(pipeline.midiBytes, expected.midiBytes, `${preset.id} MIDI byte count changed`);
    assert.equal(pipeline.midiSha256, expected.midiSha256, `${preset.id} MIDI bytes changed`);
  }
});

test('v15: all 6 preset telemetry values are unchanged', () => {
  for (const preset of PRESETS) {
    const expected = EXPECTED_PRESETS[preset.id];
    const { telemetry } = presetPipeline(preset);
    assert.equal(telemetry.entropy, expected.entropy, `${preset.id} entropy changed`);
    assert.equal(telemetry.harmonyScore, expected.harmonyScore, `${preset.id} harmony changed`);
    assert.equal(telemetry.symmetryIndex, expected.symmetryIndex, `${preset.id} symmetry changed`);
    assert.equal(
      telemetry.consonanceRatio,
      expected.consonanceRatio,
      `${preset.id} consonance changed`
    );
  }
});
