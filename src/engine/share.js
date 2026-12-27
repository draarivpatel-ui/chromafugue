/**
 * ChromaFugue Shareable Composition Links
 * Encodes and decodes the full visual+musical state into a compact,
 * validated URL hash (#fugue=...) so a composition can be shared with
 * zero backend. Strict whitelist parsing, clean numeric clamping, and
 * silent dismissal of malformed hashes.
 *
 * Format: #fugue=v=1~e=voronoi~s=1147~pal=jewel~h=0~sc=Baroque%20Minor~t=72...
 * Pairs are separated by '~' (tilde), key=value within each pair.
 * Values are percent-encoded. Tilde is used instead of '.' because
 * decimal points appear in float parameter values (e.g. f=0.037).
 */

import { PALETTES } from './generators.js';
import { SCALES } from './sonifier.js';
import { PRESETS } from './presets.js';
import { clamp } from './prng.js';

export const FUGUE_HASH_PREFIX = '#fugue=';
export const FUGUE_HASH_VERSION = '1';

const VALID_ENGINES = ['reaction-diffusion', 'voronoi', 'lsystem', 'epicycles'];
const VALID_SCAN_MODES = ['radial', 'scanline'];

// ---------------------------------------------------------------------------
// Key whitelist and clamping rules
// ---------------------------------------------------------------------------

// Each rule: [encodeKey, decodeFn(rawValue) -> clampedValue | null]
// null means "reject this key" (malformed value).
const NUM = (min, max, integer) => (raw) => {
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  const clamped = clamp(n, min, max);
  return integer ? Math.round(clamped) : clamped;
};

const ENUM = (allowed) => (raw) => (allowed.includes(raw) ? raw : null);

const RULES = {
  v:   { encode: 'v',   decode: ENUM([FUGUE_HASH_VERSION]) },
  e:   { encode: 'e',   decode: ENUM(VALID_ENGINES) },
  s:   { encode: 's',   decode: NUM(0, 4294967295, true) },
  pal: { encode: 'pal', decode: ENUM(Object.keys(PALETTES)) },
  h:   { encode: 'h',   decode: NUM(0, 360, true) },
  sc:  { encode: 'sc',  decode: ENUM(Object.keys(SCALES)) },
  t:   { encode: 't',   decode: NUM(40, 200, true) },
  r:   { encode: 'r',   decode: NUM(0, 127, true) },
  f:   { encode: 'f',   decode: ENUM(['0', '1']) },
  b:   { encode: 'b',   decode: NUM(1, 64, true) },
  sm:  { encode: 'sm',  decode: ENUM(VALID_SCAN_MODES) },
  p:   { encode: 'p',   decode: (raw) => (PRESETS.some((pr) => pr.id === raw) ? raw : null) },
  // Engine-specific params (all optional, clamped to slider ranges)
  cp:  { encode: 'cp',  decode: NUM(8, 120, true) },     // voronoi cellCount
  ls:  { encode: 'ls',  decode: NUM(0, 16, true) },      // voronoi lloydSteps
  bw:  { encode: 'bw',  decode: NUM(1, 6, true) },       // voronoi borderWidth
  it:  { encode: 'it',  decode: NUM(1, 8000, true) },    // iterations (RD/lsystem)
  fd:  { encode: 'fd',  decode: NUM(0.01, 0.1, false) }, // RD feed
  kl:  { encode: 'kl',  decode: NUM(0.03, 0.07, false) },// RD kill
  sn:  { encode: 'sn',  decode: NUM(5, 120, true) },     // RD seedCount
  an:  { encode: 'an',  decode: NUM(5, 60, true) },      // lsystem angle
  cu:  { encode: 'cu',  decode: NUM(0, 0.5, false) },    // lsystem curl
  tp:  { encode: 'tp',  decode: NUM(0.3, 0.95, false) }, // lsystem taper
  ec:  { encode: 'ec',  decode: NUM(2, 20, true) },      // epicycles count
  pt:  { encode: 'pt',  decode: NUM(128, 2048, true) },  // epicycles points
  br:  { encode: 'br',  decode: NUM(40, 200, true) },    // epicycles baseRadius
  hb:  { encode: 'hb',  decode: NUM(1, 5, true) },       // epicycles harmonicBase
};

// Map from app state keys to hash keys for engine params.
const ENGINE_PARAM_KEYS = {
  voronoi: { cellCount: 'cp', lloydSteps: 'ls', borderWidth: 'bw' },
  'reaction-diffusion': { iterations: 'it', f: 'fd', k: 'kl', seedCount: 'sn' },
  lsystem: { iterations: 'it', angle: 'an', curl: 'cu', taper: 'tp' },
  epicycles: { epicycleCount: 'ec', points: 'pt', baseRadius: 'br', harmonicBase: 'hb' },
};

// Reverse map: hash key -> state param name (per engine).
const HASH_TO_PARAM = {};
for (const [engine, mapping] of Object.entries(ENGINE_PARAM_KEYS)) {
  for (const [param, hashKey] of Object.entries(mapping)) {
    HASH_TO_PARAM[hashKey] = { engine, param };
  }
}

// ---------------------------------------------------------------------------
// Encoding
// ---------------------------------------------------------------------------

/**
 * Encode the active composition state into a compact #fugue= hash string.
 *
 * @param {object} state
 * @param {string} state.engine
 * @param {number} state.seed
 * @param {string} state.palette
 * @param {number} state.baseHue
 * @param {string} state.scaleName
 * @param {number} state.tempo
 * @param {number} state.rootMidi
 * @param {boolean} state.fugalMode
 * @param {number} state.beats
 * @param {string} state.scanMode
 * @param {string|null} state.activePresetId
 * @param {object} state.engineParams
 * @param {object} state.renderOptions
 * @returns {string} hash string starting with '#fugue='
 */
export function encodeFugueHash(state) {
  const parts = [`v=${FUGUE_HASH_VERSION}`];

  parts.push(`e=${encodeURIComponent(state.engine)}`);
  parts.push(`s=${Math.round(state.seed)}`);
  parts.push(`pal=${encodeURIComponent(state.palette)}`);
  parts.push(`h=${Math.round(state.baseHue)}`);
  parts.push(`sc=${encodeURIComponent(state.scaleName)}`);
  parts.push(`t=${Math.round(state.tempo)}`);
  parts.push(`r=${Math.round(state.rootMidi)}`);
  parts.push(`f=${state.fugalMode ? '1' : '0'}`);
  parts.push(`b=${Math.round(state.beats)}`);
  parts.push(`sm=${encodeURIComponent(state.scanMode)}`);

  if (state.activePresetId) {
    parts.push(`p=${encodeURIComponent(state.activePresetId)}`);
  }

  // Engine-specific params
  const mapping = ENGINE_PARAM_KEYS[state.engine] || {};
  for (const [param, hashKey] of Object.entries(mapping)) {
    let val;
    if (param === 'borderWidth') {
      val = state.renderOptions?.[param];
    } else {
      val = state.engineParams?.[param];
    }
    if (val !== undefined && val !== null && Number.isFinite(Number(val))) {
      parts.push(`${hashKey}=${encodeURIComponent(String(val))}`);
    }
  }

  return FUGUE_HASH_PREFIX + parts.join('~');
}

// ---------------------------------------------------------------------------
// Decoding
// ---------------------------------------------------------------------------

/**
 * Decode and validate a #fugue= hash string into a partial state object.
 * Unknown keys are ignored. Malformed values for known keys are rejected
 * (that key is skipped). Numeric values are clamped to valid ranges.
 * Returns null if the hash is structurally invalid (wrong prefix, bad
 * version, missing required engine field).
 *
 * @param {string} hash - full hash string including '#fugue=' prefix
 * @returns {object|null} decoded partial state, or null if invalid
 */
export function decodeFugueHash(hash) {
  if (typeof hash !== 'string') return null;
  if (!hash.startsWith(FUGUE_HASH_PREFIX)) return null;

  const body = hash.slice(FUGUE_HASH_PREFIX.length);
  if (!body) return null;

  const result = {
    engineParams: {},
    renderOptions: {},
  };
  let hasVersion = false;
  let hasEngine = false;

  for (const pair of body.split('~')) {
    const eqIdx = pair.indexOf('=');
    if (eqIdx === -1) continue; // skip malformed pair silently
    const key = pair.slice(0, eqIdx);
    const rawVal = pair.slice(eqIdx + 1);

    const rule = RULES[key];
    if (!rule) continue; // unknown key: ignore silently

    let decoded;
    try {
      decoded = rule.decode(decodeURIComponent(rawVal));
    } catch {
      continue; // malformed percent-encoding: skip silently
    }
    if (decoded === null) continue; // failed validation: skip silently

    if (key === 'v') { hasVersion = true; continue; }
    if (key === 'e') { result.engine = decoded; hasEngine = true; continue; }
    if (key === 's') { result.seed = decoded; continue; }
    if (key === 'pal') { result.palette = decoded; continue; }
    if (key === 'h') { result.baseHue = decoded; continue; }
    if (key === 'sc') { result.scaleName = decoded; continue; }
    if (key === 't') { result.tempo = decoded; continue; }
    if (key === 'r') { result.rootMidi = decoded; continue; }
    if (key === 'f') { result.fugalMode = decoded === '1'; continue; }
    if (key === 'b') { result.beats = decoded; continue; }
    if (key === 'sm') { result.scanMode = decoded; continue; }
    if (key === 'p') { result.activePresetId = decoded; continue; }

    // Engine-specific param
    const paramInfo = HASH_TO_PARAM[key];
    if (paramInfo) {
      if (paramInfo.param === 'borderWidth') {
        result.renderOptions[paramInfo.param] = decoded;
      } else {
        result.engineParams[paramInfo.param] = decoded;
      }
    }
  }

  if (!hasVersion || !hasEngine) return null;
  return result;
}

/**
 * Extract the #fugue= hash from a full URL or location.hash string.
 * Returns the hash substring starting at '#fugue=' or null if absent.
 *
 * @param {string} urlOrHash
 * @returns {string|null}
 */
export function extractFugueHash(urlOrHash) {
  if (typeof urlOrHash !== 'string') return null;
  const idx = urlOrHash.indexOf(FUGUE_HASH_PREFIX);
  if (idx === -1) return null;
  return urlOrHash.slice(idx);
}
