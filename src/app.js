/**
 * ChromaFugue Application
 * Main UI controller: canvas rendering, Web Audio playback,
 * parameter binding, exports, interactive walkthrough, theme toggle.
 */

import { generateArtwork, artworkFingerprint, PALETTES } from './engine/generators.js';
import { beatAtPixel, scanBand, sonify, SCALES, SCALE_NAMES, VOICES } from './engine/sonifier.js';
import { computeTelemetry } from './engine/harmony.js';
import { PRESETS, getPreset } from './engine/presets.js';
import {
  buildMidi,
  voronoiToSvg,
  voronoiCellPolygon,
  lsystemToSvg,
  epicyclesToSvg,
  buildCompositionJson,
  stringifyCompositionJson,
  pixelsToPngDataUrl,
  upscalePixels,
  galleryPosterSvg,
} from './engine/export.js';
import { MAX_LINK_POINTS, encodeFugueHash, decodeFugueHash, extractFugueHash } from './engine/share.js';
import { createRng } from './engine/prng.js';
import {
  buildScoreStripModel,
  inspectBeatColumn,
  beatIndexAtX,
  scoreStripSvgString,
} from './engine/scorestrip.js';
import {
  MIXER_VOICES,
  createMixerState,
  toggleMute,
  toggleSolo,
  resetMixer,
  audibilityMap,
  filterAudibleNotes,
} from './engine/mixer.js';
import {
  computeCounterpointAudit,
  formatAuditReadout,
} from './engine/audit.js';
import {
  computeAdsrTimes,
} from './engine/envelope.js';
import {
  FILTER_CATEGORIES,
  INTERVAL_CATEGORIES,
  buildTonnetzModel,
  chordEdgesAtBeat,
  tonnetzSvgString,
  buildHarmonicAnalysisJson,
  beatMatchesFilter,
  computeFilterStats,
  midiToPitchClassName,
  PITCH_CLASS_NAMES,
} from './engine/tonnetz.js';
import {
  computePlayheadState,
  buildScrubberModel,
  resolveBeatIndex,
  clampPreservedBeat,
} from './engine/playhead.js';
import {
  buildExhibitionPlateSvg,
} from './engine/exhibition.js';
import {
  buildVoiceLeadingModel,
  formatVoiceLeadingReadout,
  formatVoiceLeadingSummary,
  voiceLeadingOverlaySvg,
} from './engine/voiceleading.js';
import {
  CHOIR_VOICES,
  CHOIR_VOICE_IDS,
  CHOIR_GAIN_RAMP_SECONDS,
  createChoirState,
  activateChoirPill,
  toggleChoirMode,
  resolveChoirShortcut,
  classifyLiveSonority,
  computeSpotlightModel,
  formatChoirIntervalReadout,
} from './engine/choir.js';

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const state = {
  engine: 'voronoi',
  seed: 1147,
  palette: 'jewel',
  baseHue: 0,
  scaleName: 'Baroque Minor',
  tempo: 72,
  rootMidi: 57,
  volume: 0.7,
  scanMode: 'radial',
  beats: 16,
  fugalMode: true,
  engineParams: {},
  renderOptions: {},
  listenOnTap: false,
  // Generated data
  artwork: null, // { pixels, width, height, meta }
  features: null,
  score: null,
  scoreStripModel: null,
  selectedBeat: -1,
  scrubberBeat: -1,
  telemetry: null,
  activePresetId: null,
  // Mixer
  mixer: createMixerState(),
  counterpointAudit: null,
  // Choir Solo/Mute Strip + Stained-Glass Spotlight
  choir: createChoirState('solo'),
  choirSpotlight: null,
  choirVoiceGains: null,
  // Tonnetz / Harmonic Orbit
  tonnetzModel: null,
  tonnetzFilter: 'all',
  // Voice Leading Inspector
  voiceLeadingModel: null,
  voiceLeadingEnabled: false,
  // Playback
  isPlaying: false,
  audioCtx: null,
  masterGain: null,
  delayNode: null,
  limiter: null,
  scheduledSources: [],
  playStartTime: 0,
  scanheadRAF: null,
  // Demo
  demoStep: 0,
};

const CANVAS_SIZE = 480;

// ---------------------------------------------------------------------------
// DOM refs
// ---------------------------------------------------------------------------

const $ = (id) => document.getElementById(id);

const dom = {};

function cacheDom() {
  const ids = [
    'theme-toggle', 'preset-buttons', 'engine-buttons', 'seed-input', 'seed-random',
    'param-sliders', 'palette-select', 'hue-shift', 'hue-shift-value',
    'scale-select', 'tempo-slider', 'tempo-value', 'root-select',
    'fugal-toggle', 'fugal-mode-label',
    'generate-btn', 'art-canvas', 'scanhead', 'play-btn', 'play-icon', 'play-label',
    'canvas-action', 'canvas-edit', 'canvas-listen',
    'volume-slider', 'now-playing', 'piano-roll',
    'score-strip', 'score-strip-legend', 'score-strip-scale', 'score-strip-readout',
    'beat-scrubber', 'beat-prev', 'beat-next', 'beat-scrubber-position',
    'voice-leading-toggle', 'voice-leading-readout', 'voice-leading-summary',
    'mixer-grid', 'mixer-reset', 'audit-readout', 'audit-value',
    'choir-strip', 'choir-mode-toggle', 'choir-interval-readout',
    'tonnetz-svg', 'tonnetz-filters', 'tonnetz-readout', 'export-harmonic-json',
    'tel-entropy', 'tel-harmony', 'tel-harmony-type', 'tel-symmetry',
    'tel-bilateral', 'tel-radial', 'tel-thirds', 'tel-consonance',
    'tel-notes', 'tel-fingerprint',
    'export-png', 'export-svg', 'export-midi', 'export-json',
    'export-poster', 'export-score-svg', 'export-exhibition-plate', 'copy-link',
    'demo-dock', 'demo-step', 'demo-title', 'demo-body', 'demo-prev', 'demo-next',
    'demo-close', 'demo-dots', 'demo-launch',
  ];
  for (const id of ids) {
    dom[id] = $(id);
  }
  dom.canvasCtx = dom['art-canvas'].getContext('2d');
}

// ---------------------------------------------------------------------------
// Engine parameter definitions (for dynamic slider generation)
// ---------------------------------------------------------------------------

const ENGINE_PARAMS = {
  'reaction-diffusion': [
    { key: 'iterations', label: 'Iterations', min: 500, max: 8000, step: 100, default: 5000 },
    { key: 'f', label: 'Feed (f)', min: 0.01, max: 0.1, step: 0.001, default: 0.037 },
    { key: 'k', label: 'Kill (k)', min: 0.03, max: 0.07, step: 0.001, default: 0.06 },
    { key: 'seedCount', label: 'Seed Blobs', min: 5, max: 120, step: 1, default: 80 },
  ],
  voronoi: [
    { key: 'cellCount', label: 'Cells', min: 8, max: 120, step: 1, default: 48 },
    { key: 'lloydSteps', label: 'Lloyd Steps', min: 0, max: 16, step: 1, default: 12 },
    { key: 'borderWidth', label: 'Lead Width', min: 1, max: 6, step: 1, default: 2, render: true },
  ],
  lsystem: [
    { key: 'iterations', label: 'Iterations', min: 1, max: 7, step: 1, default: 6 },
    { key: 'angle', label: 'Branch Angle', min: 5, max: 60, step: 1, default: 18 },
    { key: 'curl', label: 'Organic Curl', min: 0, max: 0.5, step: 0.01, default: 0.12 },
    { key: 'taper', label: 'Stroke Taper', min: 0.3, max: 0.95, step: 0.01, default: 0.78 },
  ],
  epicycles: [
    { key: 'epicycleCount', label: 'Epicycles', min: 2, max: 20, step: 1, default: 14 },
    { key: 'points', label: 'Points', min: 128, max: 2048, step: 128, default: 1024 },
    { key: 'baseRadius', label: 'Base Radius', min: 40, max: 200, step: 5, default: 160 },
    { key: 'harmonicBase', label: 'Harmonic Base', min: 1, max: 5, step: 1, default: 1 },
  ],
};

const ENGINE_DEFAULT_PARAMS = {
  'reaction-diffusion': { iterations: 5000, f: 0.037, k: 0.06, Du: 0.16, Dv: 0.08, seedCount: 80 },
  voronoi: { cellCount: 48, lloydSteps: 12 },
  lsystem: { iterations: 6, angle: 18, axiom: 'X', rules: { X: 'FL[+X]FL[-X]+FX', F: 'FF' }, curl: 0.12, taper: 0.78, stepLength: 5 },
  epicycles: { epicycleCount: 14, points: 1024, baseRadius: 160, harmonicBase: 1 },
};

const ENGINE_DEFAULT_RENDER = {
  'reaction-diffusion': { palette: 'coral', baseHue: 0 },
  voronoi: { palette: 'jewel', baseHue: 0, borderWidth: 2 },
  lsystem: { inkColor: [25, 20, 35], paperColor: [242, 236, 224], washiWash: 14 },
  epicycles: { showRings: true, ringColor: [60, 60, 100], traceColor: [255, 220, 100], bgColor: [8, 8, 24], glowIntensity: 1.0 },
};

/**
 * Clamp engine params to the active engine's slider bounds before they
 * reach a generator (P1-1 defense in depth, layer 2). Decoded share-hash
 * params are already bounded in share.js; this guard ensures no
 * out-of-range value (hostile hash, stale state, or direct manipulation)
 * can reach an engine. Values inside the valid range pass through
 * unchanged, so all built-in presets stay bit-exact.
 */
function clampEngineParams(engine, params) {
  const defs = ENGINE_PARAMS[engine] || [];
  const clamped = { ...params };
  for (const def of defs) {
    const val = clamped[def.key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      clamped[def.key] = Math.min(Math.max(val, def.min), def.max);
    }
  }
  return clamped;
}

// ---------------------------------------------------------------------------
// Initialization
// ---------------------------------------------------------------------------

function init() {
  cacheDom();
  buildPresetButtons();
  buildEngineButtons();
  buildMixerUI();
  buildChoirUI();
  buildTonnetzFilters();
  bindEvents();
  initTheme();
  registerServiceWorker();
  // Check for a shared composition link before loading the default preset.
  const shared = applyFugueHashFromUrl();
  if (!shared) {
    // Load first preset immediately for vivid initial artwork.
    // loadPreset calls buildParamSliders and generate, so no separate
    // buildParamSliders call is needed here (avoids a redundant DOM rebuild).
    loadPreset('cathedral-fugue');
  }
}

/**
 * Parse #fugue=... from the current URL and apply it to state.
 * Returns true if a valid hash was found and applied, false otherwise.
 * Malformed hashes are silently dismissed with zero errors.
 */
function applyFugueHashFromUrl() {
  if (typeof window === 'undefined') return false;
  const hash = extractFugueHash(window.location.hash);
  if (!hash) return false;
  const decoded = decodeFugueHash(hash);
  if (!decoded) return false;

  // Apply decoded state, falling back to defaults for missing fields.
  if (decoded.activePresetId) {
    const preset = getPreset(decoded.activePresetId);
    if (preset) {
      loadPreset(decoded.activePresetId);
      // Override with any explicit params from the hash
      applyDecodedOverrides(decoded);
      generate();
      return true;
    }
  }

  // No preset or unknown preset: build state from scratch
  state.activePresetId = null;
  state.engine = decoded.engine || 'voronoi';
  state.seed = decoded.seed ?? 1147;
  state.palette = decoded.palette || 'jewel';
  state.baseHue = decoded.baseHue ?? 0;
  state.scaleName = decoded.scaleName || 'Baroque Minor';
  state.tempo = decoded.tempo ?? 72;
  state.rootMidi = decoded.rootMidi ?? 57;
  state.fugalMode = decoded.fugalMode ?? true;
  state.beats = decoded.beats ?? 16;
  state.scanMode = decoded.scanMode || 'radial';
  state.engineParams = { ...ENGINE_DEFAULT_PARAMS[state.engine], ...decoded.engineParams, seed: state.seed };
  state.renderOptions = { ...ENGINE_DEFAULT_RENDER[state.engine], ...decoded.renderOptions };
  state.renderOptions.palette = state.palette;
  state.renderOptions.baseHue = state.baseHue;

  syncControlsFromState();
  updateEngineButtons();
  updatePresetButtons();
  buildParamSliders();
  generate();
  return true;
}

/**
 * Apply explicit hash overrides on top of a loaded preset.
 */
function applyDecodedOverrides(decoded) {
  if (decoded.seed !== undefined) { state.seed = decoded.seed; dom['seed-input'].value = state.seed; }
  if (decoded.palette !== undefined) { state.palette = decoded.palette; dom['palette-select'].value = state.palette; state.renderOptions.palette = state.palette; }
  if (decoded.baseHue !== undefined) { state.baseHue = decoded.baseHue; dom['hue-shift'].value = state.baseHue; dom['hue-shift-value'].textContent = state.baseHue; state.renderOptions.baseHue = state.baseHue; }
  if (decoded.scaleName !== undefined) { state.scaleName = decoded.scaleName; dom['scale-select'].value = state.scaleName; }
  if (decoded.tempo !== undefined) { state.tempo = decoded.tempo; dom['tempo-slider'].value = state.tempo; dom['tempo-value'].textContent = state.tempo; }
  if (decoded.rootMidi !== undefined) { state.rootMidi = decoded.rootMidi; dom['root-select'].value = String(state.rootMidi); }
  if (decoded.fugalMode !== undefined) { state.fugalMode = decoded.fugalMode; dom['fugal-toggle'].checked = state.fugalMode; dom['fugal-mode-label'].textContent = state.fugalMode ? 'Fugue' : 'Parallel'; }
  if (decoded.beats !== undefined) state.beats = decoded.beats;
  if (decoded.scanMode !== undefined) state.scanMode = decoded.scanMode;
  Object.assign(state.engineParams, decoded.engineParams);
  Object.assign(state.renderOptions, decoded.renderOptions);
}

/**
 * Push current state values into all UI controls.
 */
function syncControlsFromState() {
  dom['seed-input'].value = state.seed;
  dom['palette-select'].value = state.palette;
  dom['hue-shift'].value = state.baseHue;
  dom['hue-shift-value'].textContent = state.baseHue;
  dom['scale-select'].value = state.scaleName;
  dom['tempo-slider'].value = state.tempo;
  dom['tempo-value'].textContent = state.tempo;
  dom['root-select'].value = String(state.rootMidi);
  dom['fugal-toggle'].checked = state.fugalMode;
  dom['fugal-mode-label'].textContent = state.fugalMode ? 'Fugue' : 'Parallel';
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {
      // Offline support is progressive enhancement; fail silently.
    });
  }
}

// ---------------------------------------------------------------------------
// Theme
// ---------------------------------------------------------------------------

function initTheme() {
  const saved = localStorage.getItem('chromafugue-theme');
  const prefersLight = window.matchMedia('(prefers-color-scheme: light)').matches;
  const theme = saved || (prefersLight ? 'light' : 'dark');
  applyTheme(theme);
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('chromafugue-theme', theme);
  const icon = dom['theme-toggle'].querySelector('.theme-icon');
  if (icon) icon.innerHTML = theme === 'dark' ? '&#9680;' : '&#9681;';
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') || 'dark';
  applyTheme(current === 'dark' ? 'light' : 'dark');
}

// ---------------------------------------------------------------------------
// Preset buttons
// ---------------------------------------------------------------------------

function buildPresetButtons() {
  const container = dom['preset-buttons'];
  container.innerHTML = '';
  for (const preset of PRESETS) {
    const btn = document.createElement('button');
    btn.className = 'preset-btn';
    btn.type = 'button';
    btn.textContent = preset.name;
    btn.dataset.presetId = preset.id;
    btn.setAttribute('aria-pressed', 'false');
    btn.addEventListener('click', () => loadPreset(preset.id));
    container.appendChild(btn);
  }
}

function loadPreset(id) {
  const preset = getPreset(id);
  if (!preset) return;

  state.activePresetId = id;
  state.engine = preset.engine;
  state.seed = preset.engineParams.seed;
  state.palette = preset.palette;
  state.baseHue = preset.renderOptions.baseHue || 0;
  state.scaleName = preset.scaleName;
  state.tempo = preset.tempo;
  state.rootMidi = preset.rootMidi;
  state.scanMode = preset.scanMode;
  state.beats = preset.beats;
  state.engineParams = { ...ENGINE_DEFAULT_PARAMS[preset.engine], ...preset.engineParams };
  state.renderOptions = { ...ENGINE_DEFAULT_RENDER[preset.engine], ...preset.renderOptions };

  // Update UI controls
  dom['seed-input'].value = state.seed;
  dom['palette-select'].value = state.palette;
  dom['hue-shift'].value = state.baseHue;
  dom['hue-shift-value'].textContent = state.baseHue;
  dom['scale-select'].value = state.scaleName;
  dom['tempo-slider'].value = state.tempo;
  dom['tempo-value'].textContent = state.tempo;
  dom['root-select'].value = String(state.rootMidi);

  updateEngineButtons();
  updatePresetButtons();
  buildParamSliders();
  generate();
}

function updatePresetButtons() {
  for (const btn of dom['preset-buttons'].querySelectorAll('.preset-btn')) {
    const active = btn.dataset.presetId === state.activePresetId;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
}

// ---------------------------------------------------------------------------
// Engine buttons
// ---------------------------------------------------------------------------

function buildEngineButtons() {
  for (const btn of dom['engine-buttons'].querySelectorAll('.engine-btn')) {
    btn.addEventListener('click', () => {
      state.engine = btn.dataset.engine;
      state.activePresetId = null;
      state.engineParams = { ...ENGINE_DEFAULT_PARAMS[state.engine], seed: state.seed };
      state.renderOptions = { ...ENGINE_DEFAULT_RENDER[state.engine] };
      state.renderOptions.palette = state.palette;
      state.renderOptions.baseHue = state.baseHue;
      updateEngineButtons();
      updatePresetButtons();
      buildParamSliders();
      generate();
    });
  }
}

function updateEngineButtons() {
  for (const btn of dom['engine-buttons'].querySelectorAll('.engine-btn')) {
    btn.classList.toggle('active', btn.dataset.engine === state.engine);
  }
}

// ---------------------------------------------------------------------------
// Parameter sliders
// ---------------------------------------------------------------------------

function buildParamSliders() {
  const container = dom['param-sliders'];
  container.innerHTML = '';
  const defs = ENGINE_PARAMS[state.engine] || [];

  for (const def of defs) {
    const row = document.createElement('div');
    row.className = 'slider-row';

    const label = document.createElement('label');
    label.className = 'slider-label';
    label.htmlFor = `param-${def.key}`;
    label.textContent = def.label;

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.className = 'slider';
    slider.id = `param-${def.key}`;
    slider.min = def.min;
    slider.max = def.max;
    slider.step = def.step;
    const currentValue = def.render
      ? (state.renderOptions[def.key] ?? def.default)
      : (state.engineParams[def.key] ?? def.default);
    slider.value = currentValue;
    slider.setAttribute('aria-label', def.label);

    const valueSpan = document.createElement('span');
    valueSpan.className = 'slider-value';
    valueSpan.id = `param-${def.key}-value`;
    valueSpan.textContent = formatParamValue(currentValue, def.step);

    slider.addEventListener('input', () => {
      const val = parseFloat(slider.value);
      valueSpan.textContent = formatParamValue(val, def.step);
      if (def.render) {
        state.renderOptions[def.key] = val;
      } else {
        state.engineParams[def.key] = val;
      }
      state.activePresetId = null;
      updatePresetButtons();
      scheduleGenerate();
    });

    row.appendChild(label);
    row.appendChild(slider);
    row.appendChild(valueSpan);
    container.appendChild(row);
  }
}

function formatParamValue(val, step) {
  if (step >= 1) return String(Math.round(val));
  const decimals = Math.ceil(-Math.log10(step));
  return val.toFixed(Math.min(decimals, 3));
}

let generateTimer = null;
function scheduleGenerate() {
  if (generateTimer) clearTimeout(generateTimer);
  generateTimer = setTimeout(() => generate(), 150);
}

// ---------------------------------------------------------------------------
// Core generation pipeline
// ---------------------------------------------------------------------------

function generate() {
  stopPlayback();

  const params = {
    ...clampEngineParams(state.engine, state.engineParams),
    seed: state.seed,
    width: state.engine === 'reaction-diffusion' ? 240 : CANVAS_SIZE,
    height: state.engine === 'reaction-diffusion' ? 240 : CANVAS_SIZE,
  };

  const renderOpts = {
    ...state.renderOptions,
    palette: state.palette,
    baseHue: state.baseHue,
  };

  try {
    state.artwork = generateArtwork(state.engine, params, renderOpts);
  } catch (err) {
    console.error('Generation failed:', err);
    return;
  }

  // Draw to canvas
  drawArtwork();
  updateCanvasTools();

  // Sonify
  const sonifyOpts = {
    beats: state.beats,
    scanMode: state.scanMode,
    scaleName: state.scaleName,
    rootMidi: state.rootMidi,
    tempo: state.tempo,
    seed: state.seed,
    fugalMode: state.fugalMode,
  };
  const { features, score } = sonify(
    state.artwork.pixels,
    state.artwork.width,
    state.artwork.height,
    sonifyOpts
  );
  state.features = features;
  state.score = score;

  // Telemetry
  state.telemetry = computeTelemetry(
    state.artwork.pixels,
    state.artwork.width,
    state.artwork.height,
    score.notes
  );

  // Tonnetz / Harmonic Orbit model (additive: reads score, alters nothing)
  state.tonnetzModel = buildTonnetzModel(score, { size: 280 });

  // Voice Leading Inspector model (additive: reads score, alters nothing)
  state.voiceLeadingModel = buildVoiceLeadingModel(score);

  updateTelemetryUI();
  renderScoreStrip();
  updateMixerUI();
  updateAuditReadout();
  renderTonnetz();
  updateVoiceLeadingReadout();
  updateChoirUI();
  updateChoirSpotlight();
  updateChoirIntervalReadout();
  dom['play-btn'].disabled = false;
  updateNowPlayingIdle();
}

function drawArtwork() {
  const { pixels, width, height } = state.artwork;
  const canvas = dom['art-canvas'];
  canvas.width = width;
  canvas.height = height;
  const imageData = new ImageData(pixels, width, height);
  dom.canvasCtx.putImageData(imageData, 0, 0);
}

// ---------------------------------------------------------------------------
// Telemetry UI
// ---------------------------------------------------------------------------

function updateTelemetryUI() {
  const t = state.telemetry;
  if (!t) return;
  dom['tel-entropy'].textContent = `${t.entropy} bits`;
  dom['tel-harmony'].textContent = `${t.harmonyScore} / 100`;
  dom['tel-harmony-type'].textContent = t.harmonyType;
  dom['tel-symmetry'].textContent = `${t.symmetryIndex} / 100`;
  dom['tel-bilateral'].textContent = `${t.bilateralSymmetry} / 100`;
  dom['tel-radial'].textContent = `${t.radialSymmetry} / 100`;
  dom['tel-thirds'].textContent = `${t.ruleOfThirds} / 100`;
  dom['tel-consonance'].textContent = t.consonanceRatio !== null ? `${t.consonanceRatio}%` : '--';
  dom['tel-notes'].textContent = String(state.score?.notes.length ?? 0);
  dom['tel-fingerprint'].textContent = t.fingerprint;
}

// ---------------------------------------------------------------------------
// 4-Voice Mute/Solo Mixer + Live Counterpoint Audit
// ---------------------------------------------------------------------------

/**
 * Build the mixer UI: one row per voice with Mute and Solo toggle buttons.
 * Uses safe DOM construction (createElement + textContent, zero innerHTML
 * with dynamic data). Buttons are >= 44x44px for WCAG 2.5.8.
 */
function buildMixerUI() {
  const container = dom['mixer-grid'];
  if (!container) return;
  while (container.firstChild) container.removeChild(container.firstChild);

  for (const voice of MIXER_VOICES) {
    const row = document.createElement('div');
    row.className = 'mixer-row';
    row.dataset.voiceId = voice.id;

    const label = document.createElement('span');
    label.className = `mixer-voice-label voice-${voice.id}`;
    label.textContent = voice.label;
    row.appendChild(label);

    const muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.className = 'mixer-btn mixer-btn-mute';
    muteBtn.textContent = 'Mute';
    muteBtn.dataset.voiceId = voice.id;
    muteBtn.dataset.action = 'mute';
    muteBtn.setAttribute('aria-pressed', 'false');
    muteBtn.setAttribute('aria-label', `Mute ${voice.label}`);
    muteBtn.addEventListener('click', () => handleMixerToggle(voice.id, 'mute'));
    row.appendChild(muteBtn);

    const soloBtn = document.createElement('button');
    soloBtn.type = 'button';
    soloBtn.className = 'mixer-btn mixer-btn-solo';
    soloBtn.textContent = 'Solo';
    soloBtn.dataset.voiceId = voice.id;
    soloBtn.dataset.action = 'solo';
    soloBtn.setAttribute('aria-pressed', 'false');
    soloBtn.setAttribute('aria-label', `Solo ${voice.label}`);
    soloBtn.addEventListener('click', () => handleMixerToggle(voice.id, 'solo'));
    row.appendChild(soloBtn);

    container.appendChild(row);
  }
}

/**
 * Handle a mute or solo toggle click.
 * Updates mixer state, refreshes the UI, re-renders the score strip with
 * dimmed lanes, updates the audit readout, and restarts playback if active.
 */
function handleMixerToggle(voiceId, action) {
  if (action === 'mute') {
    state.mixer = toggleMute(state.mixer, voiceId);
  } else if (action === 'solo') {
    state.mixer = toggleSolo(state.mixer, voiceId);
  }
  // Keep the choir strip in sync (it shares the same underlying mixer).
  state.choir = { ...state.choir, mixer: state.mixer };
  updateMixerUI();
  updateChoirUI();
  updateChoirSpotlight();
  updateChoirIntervalReadout();
  applyChoirGainRouting();
  renderScoreStrip({ preservePlayhead: true });
  updateAuditReadout();
  renderTonnetz();
  updateVoiceLeadingReadout();
  // Re-sync playhead illumination with the new mixer state
  if (state.scrubberBeat >= 0) {
    syncTonnetzPlayhead(state.scrubberBeat);
  }
  // Gain routing already applied above via applyChoirGainRouting(); the
  // 15ms per-voice ramp handles the audibility change click-free without
  // restarting playback or moving the playhead.
}

/**
 * Reset all mutes and solos to default.
 */
function handleMixerReset() {
  state.mixer = resetMixer();
  state.choir = { ...state.choir, mixer: state.mixer };
  updateMixerUI();
  updateChoirUI();
  updateChoirSpotlight();
  updateChoirIntervalReadout();
  applyChoirGainRouting();
  renderScoreStrip({ preservePlayhead: true });
  updateAuditReadout();
  renderTonnetz();
  updateVoiceLeadingReadout();
  if (state.scrubberBeat >= 0) {
    syncTonnetzPlayhead(state.scrubberBeat);
  }
  // No startPlayback() call: applyChoirGainRouting ramps gains in place.
}

/**
 * Sync mixer button aria-pressed states and row dimming with current state.
 */
function updateMixerUI() {
  const container = dom['mixer-grid'];
  if (!container) return;
  const audible = audibilityMap(state.mixer);

  for (const row of container.querySelectorAll('.mixer-row')) {
    const voiceId = row.dataset.voiceId;
    const muteBtn = row.querySelector('.mixer-btn-mute');
    const soloBtn = row.querySelector('.mixer-btn-solo');
    if (muteBtn) {
      muteBtn.setAttribute('aria-pressed', String(!!state.mixer.muted[voiceId]));
    }
    if (soloBtn) {
      soloBtn.setAttribute('aria-pressed', String(!!state.mixer.soloed[voiceId]));
    }
    // Dim the row when the voice is not audible.
    row.classList.toggle('mixer-row-dimmed', !audible[voiceId]);
  }
}

/**
 * Compute and display the live counterpoint audit readout.
 * Uses only the audible (unmuted) notes when the mixer is active.
 * Built with pure textContent, zero innerHTML.
 */
function updateAuditReadout() {
  const valueEl = dom['audit-value'];
  if (!valueEl) return;

  if (!state.score || state.score.notes.length === 0) {
    state.counterpointAudit = null;
    valueEl.textContent = 'Generate artwork to see the audit.';
    return;
  }

  // Audit runs on audible notes only (respects mute/solo).
  const audibleNotes = filterAudibleNotes(state.score.notes, state.mixer);
  const audit = computeCounterpointAudit(audibleNotes);
  state.counterpointAudit = audit;
  valueEl.textContent = formatAuditReadout(audit);
}

// ---------------------------------------------------------------------------
// 4-Voice Choir Solo/Mute Strip + Live Stained-Glass Spotlight
// ---------------------------------------------------------------------------

/**
 * Build the choir strip UI: one color-coded pill per SATB voice plus an
 * "All" restore pill. Uses safe DOM construction (createElement +
 * textContent, zero innerHTML with dynamic data). Pills are >= 44px for
 * WCAG 2.5.8. Clicking a pill solos (or mutes in mute mode); Shift+click
 * does the opposite. Keyboard shortcuts 1-4 toggle voices, 0 restores all.
 */
function buildChoirUI() {
  const container = dom['choir-strip'];
  if (!container) return;
  while (container.firstChild) container.removeChild(container.firstChild);

  for (const voice of CHOIR_VOICES) {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'choir-pill';
    pill.dataset.voice = voice.id;
    pill.textContent = `${voice.shortcut} ${voice.label}`;
    pill.setAttribute('aria-pressed', 'false');
    pill.setAttribute('aria-label', `${voice.label} voice pill. Key ${voice.shortcut} toggles. Shift+click for the opposite action.`);
    pill.addEventListener('click', (e) => handleChoirPill(voice.id, e.shiftKey));
    container.appendChild(pill);
  }

  // All-voices restore pill
  const allPill = document.createElement('button');
  allPill.type = 'button';
  allPill.className = 'choir-pill choir-pill-all';
  allPill.dataset.voice = 'all';
  allPill.textContent = '0 All';
  allPill.setAttribute('aria-label', 'Restore all four voices. Key 0.');
  allPill.addEventListener('click', () => handleChoirPill('all', false));
  container.appendChild(allPill);
}

/**
 * Handle a choir pill activation from click or keyboard.
 * Updates choir state, refreshes the UI, applies live Web Audio gain
 * routing with a 15ms click-free ramp, updates the canvas spotlight,
 * and refreshes the live interval readout.
 *
 * @param {string} target - voice id or 'all'
 * @param {boolean} shiftKey - whether Shift was held
 */
function handleChoirPill(target, shiftKey) {
  state.choir = activateChoirPill(state.choir, target, shiftKey);
  // The choir strip drives the same underlying mixer state so the score
  // strip, tonnetz, audit, and voice leading all stay in sync.
  state.mixer = state.choir.mixer;
  updateChoirUI();
  updateMixerUI();
  renderScoreStrip({ preservePlayhead: true });
  updateAuditReadout();
  renderTonnetz();
  updateVoiceLeadingReadout();
  applyChoirGainRouting();
  updateChoirSpotlight();
  updateChoirIntervalReadout();
  if (state.scrubberBeat >= 0) {
    syncTonnetzPlayhead(state.scrubberBeat);
  }
  // No startPlayback() call: applyChoirGainRouting() above ramps each
  // voice's persistent GainNode over 15ms, so playback continues at the
  // exact current beat with zero restart and zero clicks.
}

/**
 * Handle the choir mode toggle button (Solo mode <-> Mute mode).
 */
function handleChoirModeToggle() {
  state.choir = toggleChoirMode(state.choir);
  updateChoirUI();
}

/**
 * Handle a keyboard shortcut for the choir strip.
 * Keys 1-4 toggle the corresponding voice, key 0 restores all voices.
 * Returns true if the key was handled.
 *
 * @param {KeyboardEvent} e
 * @returns {boolean}
 */
function handleChoirKeydown(e) {
  // Ignore when focus is in a text input or select.
  const tag = (e.target && e.target.tagName) || '';
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return false;

  // Never swallow browser/OS shortcuts: if Ctrl, Meta (Cmd), or Alt is
  // held, return immediately without preventDefault or voice toggling.
  if (e.ctrlKey || e.metaKey || e.altKey) return false;

  const target = resolveChoirShortcut(e.key);
  if (!target) return false;
  e.preventDefault();
  handleChoirPill(target, e.shiftKey);
  return true;
}

/**
 * Sync choir pill visual states with the current choir/mixer state.
 * Built with pure classList and setAttribute, zero innerHTML.
 */
function updateChoirUI() {
  const container = dom['choir-strip'];
  if (!container) return;
  const spotlight = computeSpotlightModel(state.choir.mixer);
  state.choirSpotlight = spotlight;

  for (const pill of container.querySelectorAll('.choir-pill')) {
    const voiceId = pill.dataset.voice;
    if (voiceId === 'all') continue;

    const vState = spotlight.voices[voiceId];
    const isMuted = !!state.choir.mixer.muted[voiceId];
    const isSoloed = !!state.choir.mixer.soloed[voiceId];
    const isAudible = vState ? vState.state === 'bloom' : true;

    pill.classList.toggle('choir-pill-dimmed', !isAudible);
    pill.classList.toggle('choir-pill-active', isSoloed || (isAudible && spotlight.anySolo));
    pill.classList.toggle('choir-pill-muted', isMuted);
    pill.setAttribute('aria-pressed', String(isSoloed || isMuted));

    // Distinct accessible state labels for screen readers (P2-5).
    const voiceLabel = CHOIR_VOICES.find((v) => v.id === voiceId)?.label || voiceId;
    let stateLabel;
    if (isSoloed) {
      stateLabel = 'soloed';
    } else if (isMuted) {
      stateLabel = 'muted';
    } else if (!isAudible) {
      stateLabel = 'silent (soloed out)';
    } else {
      stateLabel = 'active';
    }
    pill.setAttribute('aria-label', `${voiceLabel}: ${stateLabel}. Key ${CHOIR_VOICES.find((v) => v.id === voiceId)?.shortcut || ''} toggles. Shift+click for the opposite action.`);
  }

  // Update mode toggle button
  const modeBtn = dom['choir-mode-toggle'];
  if (modeBtn) {
    const isMuteMode = state.choir.mode === 'mute';
    modeBtn.setAttribute('aria-pressed', String(isMuteMode));
    modeBtn.textContent = isMuteMode ? 'Mode: Mute' : 'Mode: Solo';
  }
}

/**
 * Apply live Web Audio gain routing for the current choir/mixer state.
 * Each voice gets its own GainNode between the note gain and the master.
 * Solo/mute changes ramp the per-voice gain over 15ms for click-free
 * transitions. No-op when audio has not been initialized yet.
 */
function applyChoirGainRouting() {
  if (!state.audioCtx) return;
  const ctx = state.audioCtx;
  const now = ctx.currentTime;
  const audible = computeSpotlightModel(state.choir.mixer);

  // Lazily create per-voice gain nodes on first use. Newly created nodes
  // start at their correct target gain instantly (no ramp from 1.0) so
  // muted voices are silent from the very first scheduled note.
  if (!state.choirVoiceGains) {
    state.choirVoiceGains = {};
    for (const id of CHOIR_VOICE_IDS) {
      const g = ctx.createGain();
      const initial = audible.voices[id] && audible.voices[id].state === 'bloom' ? 1.0 : 0.0;
      g.gain.value = initial;
      g.connect(state.masterGain);
      state.choirVoiceGains[id] = g;
    }
    return;
  }

  // Ramp each voice gain to its target over 15ms (click-free).
  for (const id of CHOIR_VOICE_IDS) {
    const g = state.choirVoiceGains[id];
    if (!g) continue;
    const target = audible.voices[id] && audible.voices[id].state === 'bloom' ? 1.0 : 0.0;
    g.gain.cancelScheduledValues(now);
    g.gain.setValueAtTime(g.gain.value, now);
    g.gain.linearRampToValueAtTime(target, now + CHOIR_GAIN_RAMP_SECONDS);
  }
}

/**
 * Update the stained-glass spotlight overlay on the canvas.
 * Dims the canvas when voices are muted/soloed-out and adds a warm
 * luminance glow proportional to the number of active voices.
 * Uses a CSS class toggle on the canvas wrap, zero canvas pixel writes
 * (the canonical artwork pixels are never altered).
 */
function updateChoirSpotlight() {
  const wrap = dom['art-canvas'] ? dom['art-canvas'].parentElement : null;
  if (!wrap) return;
  const spotlight = state.choirSpotlight || computeSpotlightModel(state.choir.mixer);

  // Dim the canvas proportionally when voices are silent.
  const dimClass = 'choir-spotlight-dimmed';
  const bloomClass = 'choir-spotlight-bloom';
  if (spotlight.activeCount < CHOIR_VOICES.length) {
    wrap.classList.add(dimClass);
  } else {
    wrap.classList.remove(dimClass);
  }
  if (spotlight.anySolo) {
    wrap.classList.add(bloomClass);
  } else {
    wrap.classList.remove(bloomClass);
  }
}

/**
 * Update the live interval/consonance readout from the real active note
 * pitches at the current playhead (or selected beat when paused).
 * Built with pure textContent.
 */
function updateChoirIntervalReadout() {
  const readoutEl = dom['choir-interval-readout'];
  if (!readoutEl) return;

  if (!state.score || state.score.notes.length === 0) {
    readoutEl.textContent = 'Generate artwork to see the live interval.';
    return;
  }

  const beat = state.scrubberBeat >= 0 ? state.scrubberBeat : 0;
  const sonority = classifyLiveSonority(state.score.notes, beat, state.choir.mixer);
  const { soloed } = state.choir.mixer;
  if (sonority && sonority.singleVoice && !CHOIR_VOICE_IDS.some((id) => soloed[id])) {
    // One voice sounding on its own is not a solo the listener asked for.
    const voice = CHOIR_VOICES.find((v) => v.id === sonority.singleVoice);
    readoutEl.textContent = `${voice.label} alone on this beat`;
    return;
  }
  readoutEl.textContent = formatChoirIntervalReadout(sonority);
}

// ---------------------------------------------------------------------------
// Interactive Tonnetz / Pitch-Class Harmonic Orbit
// ---------------------------------------------------------------------------

/**
 * Build the tonnetz filter buttons (5 categories, each >= 44x44px).
 * Uses safe DOM construction (createElement + textContent, zero innerHTML).
 */
function buildTonnetzFilters() {
  const container = dom['tonnetz-filters'];
  if (!container) return;
  while (container.firstChild) container.removeChild(container.firstChild);

  for (const cat of FILTER_CATEGORIES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tonnetz-filter-btn';
    btn.textContent = cat.label;
    btn.dataset.filterId = cat.id;
    btn.setAttribute('aria-pressed', String(state.tonnetzFilter === cat.id));
    btn.setAttribute('aria-label', `Filter: ${cat.label}`);
    btn.addEventListener('click', () => handleTonnetzFilter(cat.id));
    container.appendChild(btn);
  }
}

/**
 * Handle a tonnetz filter button click.
 */
function handleTonnetzFilter(filterId) {
  state.tonnetzFilter = filterId;
  updateTonnetzFilterButtons();
  renderTonnetz();
}

/**
 * Sync tonnetz filter button aria-pressed states.
 */
function updateTonnetzFilterButtons() {
  const container = dom['tonnetz-filters'];
  if (!container) return;
  for (const btn of container.querySelectorAll('.tonnetz-filter-btn')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.filterId === state.tonnetzFilter));
  }
}

/**
 * Render the Tonnetz / Harmonic Orbit SVG using safe createElementNS.
 * Zero innerHTML. Shows active pitch classes, chord polygon edges for the
 * selected beat, and filter-dependent highlighting.
 */
function renderTonnetz() {
  const svg = dom['tonnetz-svg'];
  const readoutEl = dom['tonnetz-readout'];
  if (!svg || !readoutEl) return;

  // Clear previous content using safe DOM APIs
  while (svg.firstChild) svg.removeChild(svg.firstChild);

  if (!state.tonnetzModel) {
    readoutEl.textContent = 'Generate artwork to see the harmonic orbit.';
    return;
  }

  const model = state.tonnetzModel;
  const S = model.size;
  const selectedBeat = state.selectedBeat;
  const filterId = state.tonnetzFilter;
  const isLight = document.documentElement.getAttribute('data-theme') === 'light';

  svg.setAttribute('viewBox', `0 0 ${S} ${S}`);

  // Theme colors (WCAG AA verified in both themes)
  const bgColor = isLight ? '#ffffff' : '#12101a';
  const textColor = isLight ? '#1a1422' : '#f0ecf7';
  const dimColor = isLight ? '#4a4058' : '#b0a8c4';
  const faintColor = isLight ? '#625878' : '#9a8cb8';
  const circleColor = isLight ? '#7e7498' : '#7e6ca8';
  const activeFill = isLight ? '#6b4fc4' : '#9b7ede';
  const activeText = isLight ? '#ffffff' : '#12101a';
  const inactiveFill = isLight ? '#e0d8f0' : '#2d2540';
  const inactiveText = isLight ? '#625878' : '#9a8cb8';
  const edgeColor = isLight ? '#6b4fc4' : '#e8b04b';
  const dissonantColor = isLight ? '#a82e3a' : '#e06c75';
  const highlightColor = isLight ? '#7a5a05' : '#e8b04b';

  // Background
  svg.appendChild(svgEl('rect', { width: S, height: S, fill: bgColor, rx: 8 }));

  // Title
  const title = svgEl('text', {
    x: S / 2, y: 20, 'text-anchor': 'middle',
    'font-family': 'Georgia, serif', 'font-size': 13, 'font-weight': 'bold',
    fill: textColor,
  });
  title.textContent = 'Harmonic Orbit';
  svg.appendChild(title);

  const info = svgEl('text', {
    x: S / 2, y: 34, 'text-anchor': 'middle',
    'font-family': 'var(--font-mono)', 'font-size': 8, fill: dimColor,
  });
  info.textContent = `${model.scaleName} on ${model.rootPitchName} | ${model.noteCount} notes | ${model.pitchClassAnalysis.uniqueCount}/12 pitch classes`;
  svg.appendChild(info);

  const circleCy = model.cy + 8;

  // Circle of fifths ring
  svg.appendChild(svgEl('circle', {
    cx: model.cx, cy: circleCy, r: model.radius,
    fill: 'none', stroke: circleColor, 'stroke-width': 1, opacity: 0.5,
  }));

  // Fifth connection lines
  for (let i = 0; i < 12; i++) {
    const n1 = model.nodes[i];
    const n2 = model.nodes[(i + 1) % 12];
    svg.appendChild(svgEl('line', {
      x1: n1.x, y1: n1.y + 8, x2: n2.x, y2: n2.y + 8,
      stroke: circleColor, 'stroke-width': 0.5, opacity: 0.3,
    }));
  }

  // Determine which beats match the current filter
  const filterStats = model.filterStats[filterId] || model.filterStats.all;
  const matchedBeats = new Set(filterStats.matchedBeats);

  // Chord edges for selected beat (or all matched beats if filter != all)
  if (selectedBeat >= 0 && selectedBeat < model.trajectory.length) {
    const edges = chordEdgesAtBeat(model, selectedBeat);
    for (const edge of edges) {
      const isConsonant = [0, 3, 4, 5, 7, 8, 9].includes(edge.intervalClass);
      const stroke = isConsonant ? edgeColor : dissonantColor;
      const width = isConsonant ? 2 : 1.5;
      const line = svgEl('line', {
        x1: edge.x1, y1: edge.y1 + 8, x2: edge.x2, y2: edge.y2 + 8,
        stroke, 'stroke-width': width, opacity: 0.85,
      });
      if (!isConsonant) line.setAttribute('stroke-dasharray', '4 2');
      svg.appendChild(line);
    }
  }

  // Pitch-class nodes
  for (const node of model.nodes) {
    const ny = node.y + 8;
    const isRoot = node.pitchClass === model.rootPitchClass;
    const fill = node.active ? activeFill : inactiveFill;
    const textFill = node.active ? activeText : inactiveText;
    const stroke = isRoot ? highlightColor : circleColor;
    const strokeWidth = isRoot ? 2.5 : 1;

    svg.appendChild(svgEl('circle', {
      cx: node.x, cy: ny, r: node.r,
      fill, stroke, 'stroke-width': strokeWidth,
    }));

    const label = svgEl('text', {
      x: node.x, y: ny + 3, 'text-anchor': 'middle',
      'font-family': 'var(--font-mono)', 'font-size': 9, 'font-weight': 'bold',
      fill: textFill,
    });
    label.textContent = node.name;
    svg.appendChild(label);
  }

  // Center readout
  const centerY = circleCy;
  if (selectedBeat >= 0 && selectedBeat < model.trajectory.length) {
    const beat = model.trajectory[selectedBeat];
    const beatLabel = svgEl('text', {
      x: model.cx, y: centerY - 8, 'text-anchor': 'middle',
      'font-family': 'var(--font-mono)', 'font-size': 10, 'font-weight': 'bold',
      fill: highlightColor,
    });
    beatLabel.textContent = `Beat ${beat.label}`;
    svg.appendChild(beatLabel);

    const beatInfo = svgEl('text', {
      x: model.cx, y: centerY + 4, 'text-anchor': 'middle',
      'font-family': 'var(--font-mono)', 'font-size': 7, fill: dimColor,
    });
    beatInfo.textContent = `${beat.noteCount} notes | ${beat.intervalCount} intervals`;
    svg.appendChild(beatInfo);

    if (beat.dominantCategory) {
      const catLabel = INTERVAL_CATEGORIES[beat.dominantCategory]?.label || beat.dominantCategory;
      const catText = svgEl('text', {
        x: model.cx, y: centerY + 14, 'text-anchor': 'middle',
        'font-family': 'var(--font-mono)', 'font-size': 7, fill: dimColor,
      });
      catText.textContent = catLabel;
      svg.appendChild(catText);
    }
  } else {
    const hint = svgEl('text', {
      x: model.cx, y: centerY, 'text-anchor': 'middle',
      'font-family': 'var(--font-mono)', 'font-size': 8, fill: faintColor,
    });
    hint.textContent = 'Select a beat';
    svg.appendChild(hint);
  }

  // Footer
  const footer = svgEl('text', {
    x: S / 2, y: S - 6, 'text-anchor': 'middle',
    'font-family': 'Georgia, serif', 'font-size': 7, fill: faintColor,
    'letter-spacing': 1,
  });
  footer.textContent = 'InnovArt 2027 | ChromaFugue | Zero Backend';
  svg.appendChild(footer);

  // Update readout with filter stats
  updateTonnetzReadout();
}

/**
 * Update the tonnetz readout with real computed percentages and
 * voice interval breakdown for the active filter.
 */
function updateTonnetzReadout() {
  const readoutEl = dom['tonnetz-readout'];
  if (!readoutEl || !state.tonnetzModel) return;

  const model = state.tonnetzModel;
  const filterId = state.tonnetzFilter;
  const stats = model.filterStats[filterId] || model.filterStats.all;
  const cat = FILTER_CATEGORIES.find((c) => c.id === filterId);

  const parts = [];
  parts.push(`${cat ? cat.label : filterId}: ${stats.matchedBeats.length}/${stats.totalBeats} beats (${stats.percent}%)`);

  // Interval breakdown (top categories)
  const breakdownParts = [];
  for (const [key, count] of Object.entries(stats.intervalBreakdown)) {
    if (count > 0) {
      const label = INTERVAL_CATEGORIES[key]?.label || key;
      breakdownParts.push(`${label} ${count}`);
    }
  }
  if (breakdownParts.length > 0) {
    parts.push(breakdownParts.join(' | '));
  }

  // Spectrum summary
  const spec = model.intervalSpectrum;
  parts.push(`Spectrum: ${spec.consonantPercent}% consonant (${spec.consonantPairs}/${spec.totalPairs} pairs)`);

  readoutEl.textContent = parts.join(' || ');
}

/**
 * Export the harmonic analysis as a JSON file.
 */
function exportHarmonicJson() {
  if (!state.tonnetzModel) return;
  const analysis = buildHarmonicAnalysisJson(state.tonnetzModel, {
    presetId: state.activePresetId || 'custom',
    seed: state.seed,
  });
  const json = JSON.stringify(analysis, null, 2)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e');
  downloadBlob(new Blob([json], { type: 'application/json' }), `${baseFilename()}-harmonic.json`);
}

// ---------------------------------------------------------------------------
// Interactive 4-Voice Counterpoint Score Strip
// ---------------------------------------------------------------------------

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

/**
 * Render the interactive 4-voice score strip.
 * @param {{ preservePlayhead?: boolean }} [options] - when preservePlayhead
 * is true, keep the current scrubber/selected beat (clamped to the valid
 * range) instead of resetting it. Used by re-renders that do not change the
 * score itself (mixer mute/solo/reset, voice leading toggle). Score
 * regeneration passes no options, so a new score always resets the playhead.
 */
function renderScoreStrip(options = {}) {
  const preservePlayhead = options.preservePlayhead === true;
  const svg = dom['score-strip'];
  const legendEl = dom['score-strip-legend'];
  const scaleEl = dom['score-strip-scale'];
  const readoutEl = dom['score-strip-readout'];
  const score = state.score;
  const features = state.features;

  // Clear previous content using safe DOM APIs
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  while (legendEl.firstChild) legendEl.removeChild(legendEl.firstChild);

  if (!score || score.notes.length === 0) {
    state.scoreStripModel = null;
    state.selectedBeat = -1;
    state.scrubberBeat = -1;
    scaleEl.textContent = '';
    readoutEl.textContent = 'Generate artwork to see the 4-voice score.';
    updateScrubberUI();
    return;
  }

  const model = buildScoreStripModel(score, features, { width: 480 });
  state.scoreStripModel = model;
  if (preservePlayhead) {
    // Keep the playhead across re-renders that do not change the score:
    // clamp the existing beat into the valid range instead of resetting it.
    state.selectedBeat = clampPreservedBeat(state.selectedBeat, model.totalBeats);
    state.scrubberBeat = clampPreservedBeat(state.scrubberBeat, model.totalBeats);
  } else {
    state.selectedBeat = -1;
    state.scrubberBeat = -1;
  }

  // Scale / mode info line
  const modeLabel = model.fugal ? 'Fugue' : 'Parallel';
  scaleEl.textContent = `${model.scaleName} on ${model.rootPitchName} | ${model.tempo} BPM | ${modeLabel} | ${model.noteCount} notes`;

  // Voice legend (HTML, safe textContent)
  for (const lane of model.lanes) {
    const item = document.createElement('span');
    item.className = 'score-legend-item';
    const swatch = document.createElement('span');
    swatch.className = 'score-legend-swatch';
    swatch.style.backgroundColor = lane.color;
    swatch.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.className = 'score-legend-label';
    label.textContent = lane.label;
    item.appendChild(swatch);
    item.appendChild(label);
    legendEl.appendChild(item);
  }

  // Build SVG via safe createElementNS
  const W = model.width;
  // Only the standalone export needs room for a title, legend and footer.
  const top = model.gridTop - 6;
  const H = model.beatLabelY + 14 - top;
  svg.setAttribute('viewBox', `0 ${top} ${W} ${H}`);
  svg.setAttribute('width', String(W));
  svg.setAttribute('height', String(H));

  // Background
  svg.appendChild(svgEl('rect', { y: top, width: W, height: H, fill: 'var(--bg)', rx: 6 }));

  // Beat grid lines + active column highlight group
  const gridGroup = svgEl('g', { id: 'score-strip-grid' });
  for (const col of model.beatColumns) {
    if (col.isBarLine) {
      gridGroup.appendChild(svgEl('line', {
        x1: col.x, y1: model.gridTop - 2, x2: col.x, y2: model.gridTop + model.gridH + 2,
        stroke: 'var(--border)', 'stroke-width': 1, opacity: 0.8,
      }));
    } else {
      gridGroup.appendChild(svgEl('line', {
        x1: col.x, y1: model.gridTop - 2, x2: col.x, y2: model.gridTop + model.gridH + 2,
        stroke: 'var(--border)', 'stroke-width': 0.5, opacity: 0.3,
      }));
    }
    if (col.isBarLine || model.totalBeats <= 16) {
      const label = svgEl('text', {
        x: col.x + col.w / 2, y: model.beatLabelY + 10, 'text-anchor': 'middle',
        'font-family': 'var(--font-mono)', 'font-size': 8, fill: 'var(--text-faint)',
        'data-beat-label': col.beat,
      });
      label.textContent = col.label;
      gridGroup.appendChild(label);
    }
  }
  svg.appendChild(gridGroup);

  // Active beat highlight (initially hidden)
  const activeHighlight = svgEl('rect', {
    id: 'score-strip-active-col', x: 0, y: model.gridTop - 2, width: 0,
    height: model.gridH + 4, fill: 'var(--gold)', opacity: 0, rx: 2,
  });
  svg.appendChild(activeHighlight);

  // Lane backgrounds + labels (dimmed when voice is muted/soloed-out)
  const audible = audibilityMap(state.mixer);
  for (const lane of model.lanes) {
    const isAudible = audible[lane.id];
    const laneBg = svgEl('rect', {
      x: model.leftPad, y: lane.y, width: model.gridW, height: lane.height,
      fill: lane.color, opacity: 0.06, rx: 2,
    });
    if (!isAudible) laneBg.classList.add('lane-dimmed');
    svg.appendChild(laneBg);
    const laneLabel = svgEl('text', {
      x: model.leftPad - 4, y: lane.y + lane.height / 2 + 3, 'text-anchor': 'end',
      'font-family': 'var(--font-mono)', 'font-size': 8, 'font-weight': 'bold',
      fill: `var(--voice-${lane.id}-label, ${lane.color})`,
    });
    if (!isAudible) laneLabel.classList.add('lane-label-dimmed');
    laneLabel.textContent = lane.label;
    svg.appendChild(laneLabel);
  }

  // Note rectangles (dimmed when voice is muted/soloed-out)
  const notesGroup = svgEl('g', { id: 'score-strip-notes' });
  for (const r of model.noteRects) {
    const rect = svgEl('rect', {
      x: r.x, y: r.y, width: r.w, height: r.h, rx: 1.5,
      fill: r.color, opacity: r.opacity,
    });
    if (!audible[r.voice]) rect.classList.add('lane-dimmed');
    notesGroup.appendChild(rect);
  }
  svg.appendChild(notesGroup);

  // Playhead line (initially hidden)
  const playhead = svgEl('line', {
    id: 'score-strip-playhead', x1: 0, y1: model.gridTop - 4, x2: 0, y2: model.gridTop + model.gridH + 4,
    stroke: 'var(--gold)', 'stroke-width': 2, opacity: 0,
  });
  svg.appendChild(playhead);

  // Default readout
  readoutEl.textContent = 'Click any beat column to inspect its notes and visual features.';

  // Initialize scrubber UI
  updateScrubberUI();

  // Render voice leading overlay if enabled
  renderVoiceLeadingOverlay();

  // Re-apply a preserved playhead now that the strip has been rebuilt, so
  // the active column, playhead line, Tonnetz illumination, scrubber label
  // and readouts all stay on the preserved beat.
  if (preservePlayhead && state.scrubberBeat >= 0) {
    applyPlayheadBeat(state.scrubberBeat);
  }
}

/**
 * Update the score strip playhead and active-column highlight for a given beat.
 * Called during playback animation.
 * @param {number} beat - current beat (float)
 */
function updateScoreStripPlayhead(beat) {
  const model = state.scoreStripModel;
  if (!model) return;
  const playhead = document.getElementById('score-strip-playhead');
  const activeCol = document.getElementById('score-strip-active-col');
  if (!playhead || !activeCol) return;

  const totalBeats = model.totalBeats;
  const clamped = Math.max(0, Math.min(beat, totalBeats - 0.001));
  const beatIdx = Math.floor(clamped);
  const col = model.beatColumns[beatIdx];
  if (!col) return;

  const x = model.leftPad + clamped * model.beatW;
  playhead.setAttribute('x1', String(x));
  playhead.setAttribute('x2', String(x));
  playhead.setAttribute('opacity', '0.9');

  activeCol.setAttribute('x', String(col.x));
  activeCol.setAttribute('width', String(col.w));
  activeCol.setAttribute('opacity', '0.12');

  // Live SATB playhead sync: illuminate tonnetz pitch classes for this beat.
  // Only sync when the integer beat changes to avoid redundant DOM writes
  // on every animation frame.
  if (beatIdx !== state.scrubberBeat || (dom['scanhead'].hidden && beatIdx < state.features.length)) {
    state.scrubberBeat = beatIdx;
    showScanBand(beatIdx);
    dom['score-strip-readout'].textContent = inspectBeatColumn(model, beatIdx).text;
    syncTonnetzPlayhead(beatIdx);
    updateScrubberUI();
    renderVoiceLeadingOverlay();
    updateVoiceLeadingReadout();
    updateChoirIntervalReadout();
  }
}

/**
 * Sync the Tonnetz harmonic orbit illumination to a given beat index.
 * Lightweight DOM update: adjusts pitch-class node fills in place without
 * a full re-render. Respects the SATB mixer (muted/soloed-out voices do
 * not illuminate their pitch classes). Honors prefers-reduced-motion by
 * skipping transition classes.
 *
 * @param {number} beatIdx - zero-based beat index
 */
function syncTonnetzPlayhead(beatIdx) {
  const model = state.tonnetzModel;
  const svg = dom['tonnetz-svg'];
  if (!model || !svg || !state.score) return;

  const playhead = computePlayheadState({
    beat: beatIdx,
    totalBeats: model.totalBeats,
    notes: state.score.notes,
    mixerState: state.mixer,
  });

  const activePcs = new Set(playhead.pitchClasses);
  const isLight = document.documentElement.getAttribute('data-theme') === 'light';
  const activeFill = isLight ? '#6b4fc4' : '#9b7ede';
  const activeText = isLight ? '#ffffff' : '#12101a';
  const inactiveFill = isLight ? '#e0d8f0' : '#2d2540';
  const inactiveText = isLight ? '#625878' : '#9a8cb8';
  const highlightColor = isLight ? '#7a5a05' : '#e8b04b';
  const circleColor = isLight ? '#7e7498' : '#7e6ca8';

  // Update each pitch-class node circle + label in place.
  // Nodes were rendered in model.nodes order; find them by traversing circles.
  const circles = svg.querySelectorAll('circle');
  const texts = svg.querySelectorAll('text');

  // The tonnetz render order is: bg rect, title text, info text, ring circle,
  // 12 fifth lines, then 12 node circles each followed by a label text,
  // then center readout texts, then footer text.
  // We identify node circles as those whose cx/cy match model node positions.
  const nodeCircles = [];
  for (const circle of circles) {
    const cx = parseFloat(circle.getAttribute('cx'));
    const cy = parseFloat(circle.getAttribute('cy'));
    // Ring circle has fill="none"; node circles have a fill color.
    if (circle.getAttribute('fill') === 'none') continue;
    for (const node of model.nodes) {
      if (Math.abs(cx - node.x) < 0.5 && Math.abs(cy - (node.y + 8)) < 0.5) {
        nodeCircles.push({ circle, node });
        break;
      }
    }
  }

  for (const { circle, node } of nodeCircles) {
    const isSoundingNow = activePcs.has(node.pitchClass);
    const isRoot = node.pitchClass === model.rootPitchClass;
    circle.setAttribute('fill', isSoundingNow ? activeFill : inactiveFill);
    circle.setAttribute('stroke', isRoot ? highlightColor : circleColor);
    circle.setAttribute('stroke-width', isRoot ? '2.5' : '1');
  }

  // Update node label text fills. Node labels are the text elements whose
  // x/y match node positions.
  for (const text of texts) {
    const tx = parseFloat(text.getAttribute('x'));
    const ty = parseFloat(text.getAttribute('y'));
    for (const node of model.nodes) {
      if (Math.abs(tx - node.x) < 0.5 && Math.abs(ty - (node.y + 8 + 3)) < 0.5) {
        const isSoundingNow = activePcs.has(node.pitchClass);
        text.setAttribute('fill', isSoundingNow ? activeText : inactiveText);
        break;
      }
    }
  }
}

/**
 * Apply a playhead beat across all synchronized views: score strip active
 * column, Tonnetz orbit illumination, scrubber position, and readouts.
 * Single entry point for both manual scrubbing and click-to-inspect.
 *
 * @param {number} beatIdx - zero-based beat index
 */
function applyPlayheadBeat(beatIdx) {
  const model = state.scoreStripModel;
  if (!model) return;

  const idx = resolveBeatIndex(beatIdx, model.totalBeats);
  state.selectedBeat = idx;
  state.scrubberBeat = idx;
  showScanBand(idx);

  // Score strip active column highlight
  const activeCol = document.getElementById('score-strip-active-col');
  if (activeCol) {
    const col = model.beatColumns[idx];
    if (col) {
      activeCol.setAttribute('x', String(col.x));
      activeCol.setAttribute('width', String(col.w));
      activeCol.setAttribute('opacity', '0.12');
    }
  }

  // Score strip playhead line
  const playhead = document.getElementById('score-strip-playhead');
  if (playhead) {
    const col = model.beatColumns[idx];
    if (col) {
      const cx = col.x + col.w / 2;
      playhead.setAttribute('x1', String(cx));
      playhead.setAttribute('x2', String(cx));
      playhead.setAttribute('opacity', '0.9');
    }
  }

  // Tonnetz orbit illumination (mixer-aware)
  syncTonnetzPlayhead(idx);

  // Scrubber UI
  updateScrubberUI();

  // Readout
  const inspection = inspectBeatColumn(model, idx);
  dom['score-strip-readout'].textContent = inspection.text;

  // Voice leading overlay + readout sync
  renderVoiceLeadingOverlay();
  updateVoiceLeadingReadout();

  // Choir live interval readout sync
  updateChoirIntervalReadout();
}

/**
 * Update the beat scrubber UI (button disabled states + position label).
 * Built with pure textContent and setAttribute, zero innerHTML.
 */
function updateScrubberUI() {
  const model = state.scoreStripModel;
  const prevBtn = dom['beat-prev'];
  const nextBtn = dom['beat-next'];
  const posEl = dom['beat-scrubber-position'];
  if (!prevBtn || !nextBtn || !posEl) return;

  if (!model) {
    prevBtn.disabled = true;
    nextBtn.disabled = true;
    posEl.textContent = 'Beat - / -';
    return;
  }

  const scrubber = buildScrubberModel(state.scrubberBeat, model.totalBeats);
  prevBtn.disabled = scrubber.prevDisabled;
  nextBtn.disabled = scrubber.nextDisabled;
  posEl.textContent = scrubber.positionLabel;
}

/**
 * Handle a scrubber step button click: move the playhead by one beat.
 * @param {number} delta - -1 for prev, +1 for next
 */
function handleScrubberStep(delta) {
  const model = state.scoreStripModel;
  if (!model) return;
  const current = state.scrubberBeat >= 0 ? state.scrubberBeat : 0;
  const total = model.totalBeats;
  let target;
  if (delta < 0) {
    target = Math.max(0, current - 1);
  } else {
    target = Math.min(total - 1, current + 1);
  }
  applyPlayheadBeat(target);
  // A first scrub is also a valid gesture to start audio.
  auditionBeat(target);
}

/**
 * Handle a click on the score strip SVG: inspect the beat column at the click x.
 * Shows exact note pitches + luminance/hue readout via pure textContent.
 */
function handleScoreStripClick(e) {
  const model = state.scoreStripModel;
  if (!model) return;
  const svg = dom['score-strip'];
  const rect = svg.getBoundingClientRect();
  // Convert client x to SVG user units
  const svgX = ((e.clientX - rect.left) / rect.width) * model.width;
  const beatIdx = beatIndexAtX(model, svgX);

  // Unified playhead sync: score strip column + tonnetz orbit + scrubber
  applyPlayheadBeat(beatIdx);

  // Full tonnetz re-render to update chord edges + center readout for the beat
  renderTonnetz();

  // Audition this beat on the user's gesture, even before the first full playback.
  auditionBeat(beatIdx);
}

/**
 * Audition a single beat: play its notes once through the Web Audio graph.
 * No-op while playback is active, so previews never layer on top of playing notes
 * (the playhead still moves via applyPlayheadBeat, but no double voices fire).
 */
function auditionBeat(beatIdx) {
  if (state.isPlaying) return;
  if (!state.score) return;
  const model = state.scoreStripModel;
  if (!model) return;
  const col = model.beatColumns[beatIdx];
  if (!col || col.notes.length === 0) return;

  const ctx = ensureAudioCtx();
  const beatDuration = 60 / state.tempo;
  const startTime = ctx.currentTime + 0.02;

  // Find full note events for this beat from the score (audible voices only)
  const beatNotes = filterAudibleNotes(state.score.notes, state.mixer).filter(
    (n) => n.startBeat < beatIdx + 1 && n.startBeat + n.durationBeats > beatIdx
  );
  for (const note of beatNotes) {
    playNote(ctx, state.masterGain, note, startTime, beatDuration);
  }
}

// ---------------------------------------------------------------------------
// Counterpoint Voice Leading Inspector
// ---------------------------------------------------------------------------

/**
 * Handle the voice leading toggle button click.
 * Toggles the motion overlay on the score strip and updates readouts.
 */
function handleVoiceLeadingToggle() {
  state.voiceLeadingEnabled = !state.voiceLeadingEnabled;
  const btn = dom['voice-leading-toggle'];
  if (btn) {
    btn.setAttribute('aria-pressed', String(state.voiceLeadingEnabled));
  }
  renderScoreStrip({ preservePlayhead: true });
  updateVoiceLeadingReadout();
}

/**
 * Render the voice leading motion overlay on the score strip SVG.
 * Uses safe createElementNS and DOMParser APIs with zero raw HTML injection.
 * Lines are color-coded by motion type (parallel=red, similar=gold,
 * contrary=green, oblique=blue, static=gray). Respects the SATB mixer
 * (muted voices show no lines).
 */
function renderVoiceLeadingOverlay() {
  const svg = dom['score-strip'];
  const model = state.scoreStripModel;
  const vlModel = state.voiceLeadingModel;
  if (!svg || !model || !vlModel || !state.voiceLeadingEnabled) return;

  // Remove any existing overlay
  const existing = svg.querySelector('#voice-leading-overlay');
  if (existing) existing.remove();

  const isLight = document.documentElement.getAttribute('data-theme') === 'light';
  const activeTransition = state.scrubberBeat >= 0 && state.scrubberBeat < vlModel.transitionCount
    ? state.scrubberBeat
    : -1;

  // Build the overlay as an SVG string, then parse it into DOM nodes
  // using createElementNS and DOMParser (safe, no raw HTML injection).
  const overlayStr = voiceLeadingOverlaySvg(vlModel, model, {
    activeTransition,
    theme: isLight ? 'light' : 'dark',
    mixerState: state.mixer,
  });

  if (!overlayStr) return;

  // Parse the SVG string into a temporary container, then import nodes.
  // We use DOMParser which is safe (text/html or image/svg+xml parsing
  // does not execute scripts).
  const parser = new DOMParser();
  const doc = parser.parseFromString(
    `<svg xmlns="http://www.w3.org/2000/svg">${overlayStr}</svg>`,
    'image/svg+xml'
  );
  const overlayGroup = doc.querySelector('#voice-leading-overlay');
  if (!overlayGroup) return;

  // Import each child into the live SVG document
  const children = Array.from(overlayGroup.children);
  const importedGroup = svgEl('g', { id: 'voice-leading-overlay' });
  for (const child of children) {
    const imported = document.importNode(child, true);
    importedGroup.appendChild(imported);
  }

  // Insert the overlay after the notes group but before the playhead
  const playhead = svg.querySelector('#score-strip-playhead');
  if (playhead) {
    svg.insertBefore(importedGroup, playhead);
  } else {
    svg.appendChild(importedGroup);
  }
}

/**
 * Update the voice leading readout and summary text.
 * Shows the motion analysis for the current beat transition and the
 * overall counterpoint quality summary. Built with pure textContent.
 */
function updateVoiceLeadingReadout() {
  const readoutEl = dom['voice-leading-readout'];
  const summaryEl = dom['voice-leading-summary'];
  if (!readoutEl || !summaryEl) return;

  const vlModel = state.voiceLeadingModel;
  if (!vlModel || !state.voiceLeadingEnabled) {
    readoutEl.hidden = true;
    summaryEl.hidden = true;
    return;
  }

  readoutEl.hidden = false;
  summaryEl.hidden = false;

  // Per-transition readout for the current scrubber beat
  const beatIdx = state.scrubberBeat >= 0 ? state.scrubberBeat : 0;
  readoutEl.textContent = formatVoiceLeadingReadout(vlModel, beatIdx);

  // Overall summary
  summaryEl.textContent = formatVoiceLeadingSummary(vlModel);
}

// ---------------------------------------------------------------------------
// Web Audio playback
// ---------------------------------------------------------------------------

function ensureAudioCtx() {
  if (!state.audioCtx) {
    state.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    state.masterGain = state.audioCtx.createGain();
    state.masterGain.gain.value = state.volume;

    // Gentle stereo delay for warmth
    state.delayNode = state.audioCtx.createDelay(1.0);
    state.delayNode.delayTime.value = 0.28;
    const feedback = state.audioCtx.createGain();
    feedback.gain.value = 0.25;
    const wetGain = state.audioCtx.createGain();
    wetGain.gain.value = 0.2;

    // Gentle limiter before the destination. Four simultaneous full-velocity
    // voices plus the delay wet path can sum above 1.0, so a
    // DynamicsCompressorNode catches the peaks and guarantees the output
    // never clips above 0 dBFS while keeping quiet passages untouched.
    state.limiter = state.audioCtx.createDynamicsCompressor();
    state.limiter.threshold.value = -8;
    state.limiter.knee.value = 6;
    state.limiter.ratio.value = 8;
    state.limiter.attack.value = 0.003;
    state.limiter.release.value = 0.25;

    state.masterGain.connect(state.limiter);
    state.masterGain.connect(state.delayNode);
    state.delayNode.connect(feedback);
    feedback.connect(state.delayNode);
    state.delayNode.connect(wetGain);
    wetGain.connect(state.limiter);
    state.limiter.connect(state.audioCtx.destination);
    // Create per-voice choir gain nodes for click-free solo/mute routing.
    applyChoirGainRouting();
  }
  if (state.audioCtx.state === 'suspended') {
    state.audioCtx.resume();
  }
  return state.audioCtx;
}

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function midiToNoteName(midi) {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  return names[midi % 12] + (Math.floor(midi / 12) - 1);
}

function updateNowPlayingIdle() {
  if (state.isPlaying) return;
  const rootName = midiToNoteName(state.rootMidi);
  const mode = state.fugalMode ? 'Fugue' : 'Parallel';
  dom['now-playing'].textContent = `${rootName} ${state.scaleName} | ${state.tempo} BPM | ${mode}`;
}

// Per-voice peak gain. Four simultaneous full-velocity voices sum to
// 4 * 0.22 = 0.88 at the master gain (down from 1.2 at the old 0.3), and the
// limiter in ensureAudioCtx() guarantees the final output never exceeds
// 0 dBFS even with the delay wet path added on top.
const VOICE_PEAK_GAIN = 0.22;

function playNote(ctx, destination, note, startTime, beatDuration) {
  const freq = midiToFreq(note.midi);
  const duration = note.durationBeats * beatDuration;
  const velocity = note.velocity / 127;
  const voice = VOICES[note.voice];

  // ADSR envelope timing from the shared pure helper: the release ramp
  // spans exactly `release` seconds and ends at the notated end for
  // full-length notes (it previously ramped for twice the release time
  // and ended past the notated end, making bell tones ring twice as long).
  const attack = note.voice === 'pad' ? 0.08 : 0.01;
  const release = note.voice === 'bell' ? 0.8 : note.voice === 'pad' ? 0.5 : 0.15;
  const env = computeAdsrTimes(duration, attack, release);

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 2400;
  filter.Q.value = 0.5;

  if (voice.waveform === 'fm') {
    // FM bell: carrier + modulator
    const modulator = ctx.createOscillator();
    const modGain = ctx.createGain();
    modulator.frequency.value = freq * 3.5;
    modGain.gain.value = freq * 2;
    modulator.connect(modGain);
    modGain.connect(osc.frequency);
    osc.type = 'sine';
    osc.frequency.value = freq;
    modulator.start(startTime);
    modulator.stop(startTime + env.releaseEnd + 0.5);
    state.scheduledSources.push(modulator);
  } else if (voice.waveform === 'triangle') {
    osc.type = 'triangle';
    osc.frequency.value = freq;
    filter.frequency.value = note.voice === 'bass' ? 500 : 3000;
  } else {
    osc.type = 'sine';
    osc.frequency.value = freq;
  }

  // ADSR envelope
  const peak = velocity * VOICE_PEAK_GAIN;
  gain.gain.setValueAtTime(0, startTime);
  gain.gain.linearRampToValueAtTime(peak, startTime + env.attackEnd);
  gain.gain.setValueAtTime(peak, startTime + env.releaseStart);
  gain.gain.linearRampToValueAtTime(0, startTime + env.releaseEnd);

  osc.connect(filter);
  filter.connect(gain);
  // Route through the per-voice choir gain node when available so
  // solo/mute applies a click-free 15ms ramp without restarting sources.
  const choirGain = state.choirVoiceGains && state.choirVoiceGains[note.voice];
  if (choirGain) {
    gain.connect(choirGain);
  } else {
    gain.connect(destination);
  }

  osc.start(startTime);
  osc.stop(startTime + env.releaseEnd + 0.1);
  state.scheduledSources.push(osc);
}

function startPlayback() {
  if (!state.score || state.score.notes.length === 0) return;
  const ctx = ensureAudioCtx();
  stopPlayback();

  state.isPlaying = true;
  dom['play-btn'].classList.add('playing');
  dom['play-icon'].innerHTML = '&#10074;&#10074;';
  dom['play-label'].textContent = 'Pause';

  const beatDuration = 60 / state.tempo;
  const startTime = ctx.currentTime + 0.1;
  state.playStartTime = startTime;

  // Schedule ALL 4 voices through their persistent per-voice GainNodes.
  // Muted/soloed-out voices play at gain 0 (inaudible); toggling a pill
  // ramps the existing GainNode over 15ms without restarting playback.
  // applyChoirGainRouting() was already called by ensureAudioCtx() above,
  // so every voice gain node exists and holds its correct target gain.
  applyChoirGainRouting();
  for (const note of state.score.notes) {
    const noteTime = startTime + note.startBeat * beatDuration;
    playNote(ctx, state.masterGain, note, noteTime, beatDuration);
  }

  // Scanhead + playhead animation (uses full score for timing)
  const totalBeats = Math.max(...state.score.notes.map((n) => n.startBeat + n.durationBeats), 1);
  const totalDuration = totalBeats * beatDuration;
  animateScanhead(startTime, totalDuration, totalBeats);

  // Auto-stop at end
  const endTimer = setTimeout(() => {
    if (state.isPlaying) stopPlayback();
  }, (totalDuration + 1) * 1000);
  state.scheduledSources.push({ stop: () => clearTimeout(endTimer) });
}

// Use exactly the same band as the optical sampler. Read the melody from
// the final score so scale quantization and counterpoint adjustments are visible.
function showScanBand(beat) {
  const { width, height } = state.artwork;
  const band = scanBand(width, height, state.features.length, state.scanMode, beat);
  const overlay = dom['scanhead'];
  overlay.hidden = !band;
  if (!band) {
    dom['now-playing'].textContent = `Beat ${beat + 1} | Sustained notes`;
    return;
  }
  const radial = state.scanMode === 'radial';
  overlay.classList.toggle('radial', radial);
  overlay.style.setProperty('--start', `${100 * band.start / band.extent}%`);
  overlay.style.setProperty('--end', `${100 * band.end / band.extent}%`);
  const column = state.scoreStripModel.beatColumns[beat];
  const { hue, contrast } = column.feature;
  const melody = column.notes.find(n => n.voice === 'melody');
  const region = `${radial ? 'Ring' : 'Band'} ${beat + 1}/${state.features.length}`;
  const muted = !audibilityMap(state.mixer).melody;
  const note = melody ? `Melody ${melody.pitchName}${muted ? ' (muted)' : ''}` : 'Melody rests';
  dom['now-playing'].textContent = `${region} | Hue ${Math.round(hue)}° + contrast ${contrast.toFixed(2)} → ${note}`;
}

function animateScanhead(startTime, totalDuration, totalBeats) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const ctx = state.audioCtx;
  const tick = () => {
    if (!state.isPlaying) return;
    const progress = Math.max(0, Math.min(1, (ctx.currentTime - startTime) / totalDuration));
    const beat = progress * totalBeats;
    // Keep the score and text in sync even when the moving overlay is disabled.
    updateScoreStripPlayhead(reducedMotion.matches ? Math.floor(beat) : beat);
    if (progress < 1) state.scanheadRAF = requestAnimationFrame(tick);
  };
  state.scanheadRAF = requestAnimationFrame(tick);
}

function stopPlayback() {
  state.isPlaying = false;
  if (state.scanheadRAF) {
    cancelAnimationFrame(state.scanheadRAF);
    state.scanheadRAF = null;
  }
  dom['scanhead'].hidden = true;
  dom['play-btn'].classList.remove('playing');
  dom['play-icon'].innerHTML = '&#9654;';
  dom['play-label'].textContent = 'Play';
  updateNowPlayingIdle();

  // Click-free stop: ramp masterGain to near-zero over 20ms before stopping sources
  if (state.audioCtx && state.masterGain) {
    const now = state.audioCtx.currentTime;
    const g = state.masterGain.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0.0001, now + 0.02);
  }

  for (const src of state.scheduledSources) {
    try {
      if (typeof src.stop === 'function') {
        if (src instanceof OscillatorNode || src instanceof AudioBufferSourceNode) {
          // Delay stop until after the gain ramp completes
          src.stop(state.audioCtx ? state.audioCtx.currentTime + 0.025 : 0);
        } else {
          src.stop();
        }
      }
    } catch { /* already stopped */ }
  }
  state.scheduledSources = [];

  // Restore masterGain for next playback
  if (state.audioCtx && state.masterGain) {
    const restoreTime = state.audioCtx.currentTime + 0.03;
    state.masterGain.gain.setValueAtTime(0.0001, restoreTime);
    state.masterGain.gain.linearRampToValueAtTime(state.volume, restoreTime + 0.01);
  }

  const playhead = document.getElementById('score-strip-playhead');
  if (playhead) playhead.setAttribute('opacity', '0');
  const activeCol = document.getElementById('score-strip-active-col');
  if (activeCol && state.selectedBeat < 0) activeCol.setAttribute('opacity', '0');
}

function togglePlayback() {
  if (state.isPlaying) {
    stopPlayback();
  } else {
    startPlayback();
  }
}

// ---------------------------------------------------------------------------
// Canvas interaction (paint seeds / drop focal points)
// ---------------------------------------------------------------------------

// Engines without drawing tools always audition. Preserve the visitor's
// choice when moving between editable artworks.
export function canvasAction(engine, scanMode, listenOnTap) {
  const editLabel = engine === 'voronoi' ? 'Add a cell' :
    engine === 'reaction-diffusion' ? 'Plant a seed' : null;
  const listenLabel = scanMode === 'radial' ? 'Hear a ring' : 'Hear a band';
  return { editLabel, listenLabel, listening: !editLabel || listenOnTap };
}

function updateCanvasTools() {
  const edit = dom['canvas-edit'];
  const listen = dom['canvas-listen'];
  const { editLabel, listenLabel, listening } = canvasAction(state.engine, state.scanMode, state.listenOnTap);
  edit.hidden = listen.hidden = !editLabel;
  edit.textContent = editLabel;
  listen.textContent = listenLabel;
  edit.setAttribute('aria-pressed', String(!listening));
  listen.setAttribute('aria-pressed', String(listening));
  dom['canvas-action'].textContent = editLabel ? 'Tap artwork to' : `Tap the artwork to ${listenLabel.toLowerCase()}`;
  const action = listening ? listenLabel : editLabel;
  dom['art-canvas'].setAttribute('aria-label', `Generative artwork. ${action} by tapping the image.`);
}

function handleCanvasClick(e) {
  const canvas = dom['art-canvas'];
  const rect = canvas.getBoundingClientRect();
  const x = Math.max(0, Math.min(canvas.width - 1, Math.floor((e.clientX - rect.left) / rect.width * canvas.width)));
  const y = Math.max(0, Math.min(canvas.height - 1, Math.floor((e.clientY - rect.top) / rect.height * canvas.height)));

  if (canvasAction(state.engine, state.scanMode, state.listenOnTap).listening) {
    const beat = beatAtPixel(canvas.width, canvas.height, state.features.length, state.scanMode, x, y);
    if (beat === null) return;
    // A tap takes over from playback or a previous preview.
    if (state.scheduledSources.length) stopPlayback();
    applyPlayheadBeat(beat);
    auditionBeat(beat);
    return;
  }

  if (state.engine === 'voronoi') {
    // Drop a new focal seed
    if (!state.engineParams.extraSeeds) state.engineParams.extraSeeds = [];
    state.engineParams.extraSeeds.push({ x, y });
    state.activePresetId = null;
    updatePresetButtons();
    generate();
  } else if (state.engine === 'reaction-diffusion') {
    // Paint a chemical seed (scale to RD grid coords)
    if (!state.engineParams.paintSeeds) state.engineParams.paintSeeds = [];
    const rdWidth = state.engineParams.width || 240;
    const rdHeight = state.engineParams.height || 240;
    state.engineParams.paintSeeds.push({
      x: Math.floor((x / canvas.width) * rdWidth),
      y: Math.floor((y / canvas.height) * rdHeight),
      r: 4,
    });
    state.activePresetId = null;
    updatePresetButtons();
    generate();
  }
}

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function baseFilename() {
  const preset = state.activePresetId || state.engine;
  return `chromafugue-${preset}-seed${state.seed}`;
}

function exportPng() {
  if (!state.artwork) return;
  // Upscale 2x for high-resolution export
  const upscaled = upscalePixels(state.artwork.pixels, state.artwork.width, state.artwork.height, 2);
  const dataUrl = pixelsToPngDataUrl(upscaled.pixels, upscaled.width, upscaled.height);
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = `${baseFilename()}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

function exportSvg() {
  if (!state.artwork) return;
  const meta = state.artwork.meta;
  let svg = '';
  const w = state.artwork.width;
  const h = state.artwork.height;

  if (state.engine === 'voronoi' && meta.voronoi) {
    // Rebuild cell colors deterministically
    const { seeds } = meta.voronoi;
    const rng = createRng(seeds.length * 7919 + 13);
    const hues = PALETTES[state.palette] || PALETTES.jewel;
    const cellColors = seeds.map((_, i) => {
      const h2 = (hues[i % hues.length] + state.baseHue + rng.range(-15, 15)) % 360;
      const s = rng.range(0.55, 0.85);
      const l = rng.range(0.35, 0.65);
      return hslToRgbLocal(h2, s, l);
    });
    svg = voronoiToSvg(meta.voronoi, cellColors);
  } else if (state.engine === 'lsystem' && meta.lsystem) {
    svg = lsystemToSvg(meta.lsystem, w, h, state.renderOptions.inkColor, state.renderOptions.paperColor);
  } else if (state.engine === 'epicycles' && meta.epicycles) {
    svg = epicyclesToSvg(meta.epicycles, w, h, state.renderOptions);
  } else {
    // Reaction-diffusion: embed the pixel data as an SVG image
    const dataUrl = pixelsToPngDataUrl(state.artwork.pixels, w, h);
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><image href="${dataUrl}" width="${w}" height="${h}"/></svg>`;
  }

  downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), `${baseFilename()}.svg`);
}

function hslToRgbLocal(h, s, l) {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; b = 0; }
  else if (h < 120) { r = x; g = c; b = 0; }
  else if (h < 180) { r = 0; g = c; b = x; }
  else if (h < 240) { r = 0; g = x; b = c; }
  else if (h < 300) { r = x; g = 0; b = c; }
  else { r = c; g = 0; b = x; }
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

function exportMidi() {
  if (!state.score) return;
  const midiBytes = buildMidi(state.score.notes, {
    ticksPerBeat: 480,
    tempo: state.tempo,
  });
  downloadBlob(new Blob([midiBytes], { type: 'audio/midi' }), `${baseFilename()}.mid`);
}

function exportJson() {
  if (!state.artwork || !state.score || !state.telemetry) return;
  const composition = buildCompositionJson({
    presetId: state.activePresetId || 'custom',
    engine: state.engine,
    engineParams: { ...state.engineParams, seed: state.seed },
    telemetry: state.telemetry,
    notes: state.score.notes,
    scaleName: state.scaleName,
    tempo: state.tempo,
    rootMidi: state.rootMidi,
  });
  const json = stringifyCompositionJson(composition);
  downloadBlob(new Blob([json], { type: 'application/json' }), `${baseFilename()}.json`);
}

/**
 * Export the interactive 4-voice counterpoint score strip as a standalone SVG.
 * Uses the pure scorestrip module serializer: XML-escaped, zero external refs.
 */
function exportScoreSvg() {
  const model = state.scoreStripModel;
  if (!model) return;
  const activeBeat = state.selectedBeat >= 0 ? state.selectedBeat : -1;
  // Read current theme colors for the exported SVG
  const isLight = document.documentElement.getAttribute('data-theme') === 'light';
  const svg = scoreStripSvgString(model, {
    activeBeat,
    theme: isLight ? 'light' : 'dark',
    background: isLight ? '#f5f2fa' : '#12101a',
    textColor: isLight ? '#1a1422' : '#f0ecf7',
    dimColor: isLight ? '#4a4058' : '#b0a8c4',
    gridColor: isLight ? '#7e7498' : '#7e6ca8',
  });
  downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), `${baseFilename()}-score.svg`);
}

/**
 * Export a museum-grade exhibition plate SVG (1200x1600).
 * Pairs the generative artwork geometry, Tonnetz harmonic orbit fingerprint,
 * preset title (standing alone), counterpoint consonance ratio, voice-range
 * summary, and seed FNV-1a fingerprint. Strictly pure-ASCII output.
 */
function exportExhibitionPlate() {
  if (!state.artwork || !state.score || !state.telemetry || !state.tonnetzModel) return;

  const isLight = document.documentElement.getAttribute('data-theme') === 'light';
  const theme = isLight ? 'light' : 'dark';

  // Build the artwork inner SVG content scaled to fit the plate art area.
  const ART_INNER = 1200 - 2 * (40 + 24); // 1072
  const meta = state.artwork.meta;
  const srcW = state.artwork.width;
  const srcH = state.artwork.height;
  const scale = ART_INNER / Math.max(srcW, srcH);
  const scaledW = srcW * scale;
  const scaledH = srcH * scale;
  const offsetX = (ART_INNER - scaledW) / 2;
  const offsetY = (ART_INNER - scaledH) / 2;

  let artworkInner = '';
  if (state.engine === 'voronoi' && meta.voronoi) {
    const { seeds } = meta.voronoi;
    const rng = createRng(seeds.length * 7919 + 13);
    const hues = PALETTES[state.palette] || PALETTES.jewel;
    const cellColors = seeds.map((_, i) => {
      const h2 = (hues[i % hues.length] + state.baseHue + rng.range(-15, 15)) % 360;
      const s = rng.range(0.55, 0.85);
      const l = rng.range(0.35, 0.65);
      return hslToRgbLocal(h2, s, l);
    });
    const parts = [];
    for (let i = 0; i < seeds.length; i++) {
      const c = cellColors[i] || [100, 100, 100];
      const hex = '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
      const poly = voronoiCellPolygon(seeds, i, srcW, srcH);
      if (poly.length < 3) continue;
      const points = poly.map((p) => `${(offsetX + p.x * scale).toFixed(2)},${(offsetY + p.y * scale).toFixed(2)}`).join(' ');
      parts.push(`<polygon points="${points}" fill="${hex}" stroke="#1a1622" stroke-width="2" stroke-linejoin="round"/>`);
    }
    artworkInner = parts.join('\n');
  } else {
    // Non-Voronoi: embed upscaled PNG
    const upscaled = upscalePixels(state.artwork.pixels, srcW, srcH, 2);
    const dataUrl = pixelsToPngDataUrl(upscaled.pixels, upscaled.width, upscaled.height);
    artworkInner = `<image href="${dataUrl}" x="${offsetX.toFixed(2)}" y="${offsetY.toFixed(2)}" width="${scaledW.toFixed(2)}" height="${scaledH.toFixed(2)}" preserveAspectRatio="xMidYMid slice"/>`;
  }

  // Preset title: use preset name if a preset is active, otherwise a
  // descriptive title from engine + scale. Stands alone on the plate.
  let presetTitle;
  if (state.activePresetId) {
    const preset = getPreset(state.activePresetId);
    presetTitle = preset ? preset.name : 'ChromaFugue Composition';
  } else {
    presetTitle = 'ChromaFugue Composition';
  }

  const rootName = midiToNoteName(state.rootMidi);
  const rootPitchOnly = rootName.replace(/[0-9-]/g, '');

  const svg = buildExhibitionPlateSvg({
    presetTitle,
    artworkSvgInner: artworkInner,
    tonnetzModel: state.tonnetzModel,
    consonanceRatio: state.telemetry.consonanceRatio ?? 0,
    notes: state.score.notes,
    seed: state.seed,
    fingerprint: state.telemetry.fingerprint,
    scaleName: state.scaleName,
    rootPitchName: rootPitchOnly,
    tempo: state.tempo,
    theme,
  });

  downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), `${baseFilename()}-exhibition-plate.svg`);
}

/**
 * Compute the fugal answer interval description for the colophon.
 */
function answerIntervalLabel() {
  if (!state.fugalMode) return 'None (parallel)';
  const scale = SCALES[state.scaleName] || SCALES['Pentatonic Major'];
  const degrees = scale.length === 5 ? 3 : 4;
  return `P5 (+${degrees} deg)`;
}

/**
 * Export a 1200x1600 framed gallery poster SVG.
 * For Voronoi: exact Sutherland-Hodgman vector polygons.
 * For other engines: embedded high-res PNG in the art area.
 */
function exportGalleryPoster() {
  if (!state.artwork || !state.telemetry) return;
  const meta = state.artwork.meta;

  const colophon = {
    paletteName: state.palette,
    engineName: state.engine,
    polygonCount: meta.voronoi ? meta.voronoi.seeds.length
      : meta.lsystem ? meta.lsystem.segments.length
      : meta.epicycles ? meta.epicycles.points.length
      : state.artwork.width * state.artwork.height,
    scaleName: state.scaleName,
    rootMidi: state.rootMidi,
    tempo: state.tempo,
    fugalMode: state.fugalMode,
    answerInterval: answerIntervalLabel(),
    seed: state.seed,
    fingerprint: state.telemetry.fingerprint,
  };

  let svg;
  if (state.engine === 'voronoi' && meta.voronoi) {
    // Rebuild cell colors deterministically (same as exportSvg)
    const { seeds } = meta.voronoi;
    const rng = createRng(seeds.length * 7919 + 13);
    const hues = PALETTES[state.palette] || PALETTES.jewel;
    const cellColors = seeds.map((_, i) => {
      const h2 = (hues[i % hues.length] + state.baseHue + rng.range(-15, 15)) % 360;
      const s = rng.range(0.55, 0.85);
      const l = rng.range(0.35, 0.65);
      return hslToRgbLocal(h2, s, l);
    });
    svg = galleryPosterSvg(meta.voronoi, cellColors, colophon);
  } else {
    // Non-Voronoi: embed upscaled PNG in the poster art area
    const upscaled = upscalePixels(state.artwork.pixels, state.artwork.width, state.artwork.height, 2);
    const dataUrl = pixelsToPngDataUrl(upscaled.pixels, upscaled.width, upscaled.height);
    svg = buildRasterPosterSvg(dataUrl, colophon);
  }

  downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), `${baseFilename()}-poster.svg`);
}

/**
 * Build a gallery poster SVG with a raster image embedded in the art area.
 * Used for non-Voronoi engines where exact vector geometry is not available.
 */
function buildRasterPosterSvg(dataUrl, colophon) {
  const POSTER_W = 1200;
  const POSTER_H = 1600;
  const ART_SIZE = 1200;
  const FRAME = 40;
  const MATTE = 24;
  const artX = FRAME + MATTE;
  const artY = FRAME + MATTE;
  const artW = ART_SIZE - 2 * (FRAME + MATTE);
  const colY = ART_SIZE;
  const cx = POSTER_W / 2;
  const leftX = FRAME + 20;
  const colW = (POSTER_W - 2 * leftX) / 2;
  const lineH = 34;

  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

  const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${POSTER_W}" height="${POSTER_H}" viewBox="0 0 ${POSTER_W} ${POSTER_H}">`);
  parts.push(`<rect width="${POSTER_W}" height="${POSTER_H}" fill="#12101a"/>`);
  parts.push(`<rect x="0" y="0" width="${ART_SIZE}" height="${ART_SIZE}" fill="#1a1622"/>`);
  parts.push(`<rect x="${FRAME}" y="${FRAME}" width="${ART_SIZE - 2 * FRAME}" height="${ART_SIZE - 2 * FRAME}" fill="#2d2540"/>`);
  parts.push(`<image href="${dataUrl}" x="${artX}" y="${artY}" width="${artW}" height="${artW}" preserveAspectRatio="xMidYMid slice"/>`);
  parts.push(`<rect x="${artX}" y="${artY}" width="${artW}" height="${artW}" fill="none" stroke="#e8b04b" stroke-width="2"/>`);
  parts.push(`<rect x="0" y="${colY}" width="${POSTER_W}" height="${POSTER_H - colY}" fill="#12101a"/>`);
  parts.push(`<line x1="${FRAME}" y1="${colY}" x2="${POSTER_W - FRAME}" y2="${colY}" stroke="#e8b04b" stroke-width="2"/>`);

  let ty = colY + 50;
  parts.push(`<text x="${cx}" y="${ty}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="42" font-weight="bold" fill="#e8b04b" letter-spacing="4">ChromaFugue</text>`);
  ty += 20;
  parts.push(`<text x="${cx}" y="${ty}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="16" fill="#b0a8c4" letter-spacing="6">GALLERY POSTER</text>`);
  ty += 50;

  const entries = [
    ['Palette', colophon.paletteName],
    ['Engine', colophon.engineName],
    ['Polygons', String(colophon.polygonCount)],
    ['Scale', colophon.scaleName],
    ['Root', `MIDI ${colophon.rootMidi}`],
    ['Tempo', `${colophon.tempo} BPM`],
    ['Mode', colophon.fugalMode ? 'Fugue' : 'Parallel'],
    ['Answer', colophon.answerInterval],
    ['Seed', String(colophon.seed)],
    ['Fingerprint', colophon.fingerprint],
  ];
  for (let i = 0; i < entries.length; i++) {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const ex = leftX + col * colW;
    const ey = ty + row * lineH;
    parts.push(`<text x="${ex}" y="${ey}" font-family="'SFMono-Regular', Consolas, monospace" font-size="15" fill="#b0a8c4">${esc(entries[i][0])}</text>`);
    parts.push(`<text x="${ex + 130}" y="${ey}" font-family="'SFMono-Regular', Consolas, monospace" font-size="15" font-weight="bold" fill="#f0ecf7">${esc(entries[i][1])}</text>`);
  }
  parts.push(`<text x="${cx}" y="${POSTER_H - 24}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="13" fill="#b0a8c4" letter-spacing="2">InnovArt 2027 | Generative Art Sonifier | Zero Backend</text>`);
  parts.push('</svg>');
  return parts.join('\n');
}

/**
 * Copy a shareable #fugue= link encoding the current composition state.
 */
function copyShareLink() {
  const hash = encodeFugueHash({
    engine: state.engine,
    seed: state.seed,
    palette: state.palette,
    baseHue: state.baseHue,
    scaleName: state.scaleName,
    tempo: state.tempo,
    rootMidi: state.rootMidi,
    fugalMode: state.fugalMode,
    beats: state.beats,
    scanMode: state.scanMode,
    activePresetId: state.activePresetId,
    engineParams: state.engineParams,
    renderOptions: state.renderOptions,
  });
  const btn = dom['copy-link'];
  if (!hash) {
    btn.textContent = `Link limit is ${MAX_LINK_POINTS} taps`;
    setTimeout(() => { btn.textContent = 'Copy Link'; }, 2400);
    return;
  }
  const url = `${window.location.origin}${window.location.pathname}${hash}`;
  const done = () => {
    btn.textContent = 'Copied!';
    setTimeout(() => { btn.textContent = 'Copy Link'; }, 1600);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(done).catch(() => fallbackCopy(url, done));
  } else {
    fallbackCopy(url, done);
  }
}

function fallbackCopy(text, done) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); done(); } catch { /* clipboard unavailable */ }
  document.body.removeChild(ta);
}

// ---------------------------------------------------------------------------
// Interactive walkthrough (6-step docked tour)
// ---------------------------------------------------------------------------

const DEMO_STEPS = [
  {
    title: 'Welcome to ChromaFugue',
    body: 'A zero-backend generative art sonifier. Four mathematical engines create visuals, then an optical scanner converts them into a 4-voice polyphonic score. Everything runs offline in your browser.',
  },
  {
    title: 'Pick a Masterpiece Preset',
    body: 'Six curated presets pair each engine with a musical scale. Try "Cathedral Stained Glass Fugue" (Voronoi + Baroque Minor) or "Coral Reef Pulse" (Reaction-Diffusion + Lydian). One click regenerates art and music.',
  },
  {
    title: 'Four Mathematical Engines',
    body: 'Gray-Scott reaction-diffusion PDE, Lloyd-relaxed Voronoi tessellation, deterministic L-system botanicals, and Fourier epicycle spirographs. Every engine is seeded for exact reproducibility. Tap the artwork to hear a ring or band. On glass and reaction-diffusion, choose between listening and adding a cell or seed.',
  },
  {
    title: 'Optical-to-Harmonic Sonification',
    body: 'Press Play and follow the gold ring from the center of the glass. Each ring gives the melody a hue and contrast. The first four notes form a theme that the other voices echo. Try Kyoto to scan horizontal bands, or select a beat in the score to hear it on its own.',
  },
  {
    title: 'Aesthetics Telemetry',
    body: 'Real quantitative metrics: Shannon color entropy in bits, palette harmony score, bilateral and radial symmetry index, rule-of-thirds balance, harmonic consonance ratio, and an FNV-1a fingerprint proving deterministic reproduction.',
  },
  {
    title: 'Export Everything',
    body: 'Download high-resolution PNG artwork, SVG vector files, a standard Type-0 binary MIDI file built purely in JS, or a deterministic Composition JSON with all parameters, note events, and telemetry. No backend, no build step, no external URLs.',
  },
];

function initDemo() {
  dom['demo-launch'].addEventListener('click', () => {
    state.demoStep = 0;
    showDemoStep();
    dom['demo-dock'].hidden = false;
    dom['demo-launch'].hidden = true;
    // The dock renders in-flow; bring it into view so the tour is visible.
    dom['demo-dock'].scrollIntoView({ block: 'nearest' });
  });
  dom['demo-close'].addEventListener('click', closeDemo);
  dom['demo-prev'].addEventListener('click', () => {
    if (state.demoStep > 0) {
      state.demoStep--;
      showDemoStep();
    }
  });
  dom['demo-next'].addEventListener('click', () => {
    if (state.demoStep < DEMO_STEPS.length - 1) {
      state.demoStep++;
      showDemoStep();
    } else {
      closeDemo();
    }
  });
  buildDemoDots();
}

function buildDemoDots() {
  const container = dom['demo-dots'];
  container.innerHTML = '';
  for (let i = 0; i < DEMO_STEPS.length; i++) {
    const dot = document.createElement('span');
    dot.className = 'demo-dot';
    container.appendChild(dot);
  }
}

function showDemoStep() {
  const step = DEMO_STEPS[state.demoStep];
  dom['demo-step'].textContent = `Step ${state.demoStep + 1} of ${DEMO_STEPS.length}`;
  dom['demo-title'].textContent = step.title;
  dom['demo-body'].textContent = step.body;
  dom['demo-prev'].disabled = state.demoStep === 0;
  dom['demo-next'].textContent = state.demoStep === DEMO_STEPS.length - 1 ? 'Finish' : 'Next';
  const dots = dom['demo-dots'].querySelectorAll('.demo-dot');
  dots.forEach((d, i) => d.classList.toggle('active', i === state.demoStep));
}

function closeDemo() {
  dom['demo-dock'].hidden = true;
  dom['demo-launch'].hidden = false;
}

// ---------------------------------------------------------------------------
// Event binding
// ---------------------------------------------------------------------------

function bindEvents() {
  dom['theme-toggle'].addEventListener('click', toggleTheme);
  dom['generate-btn'].addEventListener('click', () => {
    state.activePresetId = null;
    updatePresetButtons();
    generate();
  });
  dom['seed-random'].addEventListener('click', () => {
    // Use crypto for true randomness of the seed itself (user-initiated)
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    state.seed = arr[0] % 100000;
    dom['seed-input'].value = state.seed;
    state.activePresetId = null;
    updatePresetButtons();
    generate();
  });
  dom['seed-input'].addEventListener('change', () => {
    state.seed = parseInt(dom['seed-input'].value, 10) || 0;
    state.activePresetId = null;
    updatePresetButtons();
    generate();
  });
  dom['palette-select'].addEventListener('change', () => {
    state.palette = dom['palette-select'].value;
    state.renderOptions.palette = state.palette;
    state.activePresetId = null;
    updatePresetButtons();
    generate();
  });
  dom['hue-shift'].addEventListener('input', () => {
    state.baseHue = parseInt(dom['hue-shift'].value, 10);
    dom['hue-shift-value'].textContent = state.baseHue;
    state.renderOptions.baseHue = state.baseHue;
  });
  dom['hue-shift'].addEventListener('change', () => {
    state.activePresetId = null;
    updatePresetButtons();
    generate();
  });
  dom['scale-select'].addEventListener('change', () => {
    state.scaleName = dom['scale-select'].value;
    state.activePresetId = null;
    updatePresetButtons();
    generate();
  });
  dom['tempo-slider'].addEventListener('input', () => {
    state.tempo = parseInt(dom['tempo-slider'].value, 10);
    dom['tempo-value'].textContent = state.tempo;
  });
  dom['tempo-slider'].addEventListener('change', () => {
    state.activePresetId = null;
    updatePresetButtons();
    generate();
  });
  dom['root-select'].addEventListener('change', () => {
    state.rootMidi = parseInt(dom['root-select'].value, 10);
    state.activePresetId = null;
    updatePresetButtons();
    generate();
  });
  dom['fugal-toggle'].addEventListener('change', () => {
    state.fugalMode = dom['fugal-toggle'].checked;
    dom['fugal-mode-label'].textContent = state.fugalMode ? 'Fugue' : 'Parallel';
    state.activePresetId = null;
    updatePresetButtons();
    generate();
  });
  dom['play-btn'].addEventListener('click', togglePlayback);
  dom['beat-prev'].addEventListener('click', () => handleScrubberStep(-1));
  dom['beat-next'].addEventListener('click', () => handleScrubberStep(1));
  dom['voice-leading-toggle'].addEventListener('click', handleVoiceLeadingToggle);
  dom['mixer-reset'].addEventListener('click', handleMixerReset);
  dom['choir-mode-toggle'].addEventListener('click', handleChoirModeToggle);
  document.addEventListener('keydown', handleChoirKeydown);
  dom['volume-slider'].addEventListener('input', () => {
    state.volume = parseInt(dom['volume-slider'].value, 10) / 100;
    if (state.masterGain) {
      state.masterGain.gain.value = state.volume;
    }
  });
  dom['canvas-edit'].addEventListener('click', () => {
    state.listenOnTap = false;
    updateCanvasTools();
  });
  dom['canvas-listen'].addEventListener('click', () => {
    state.listenOnTap = true;
    updateCanvasTools();
  });
  dom['art-canvas'].addEventListener('click', handleCanvasClick);
  dom['score-strip'].addEventListener('click', handleScoreStripClick);
  dom['export-png'].addEventListener('click', exportPng);
  dom['export-svg'].addEventListener('click', exportSvg);
  dom['export-midi'].addEventListener('click', exportMidi);
  dom['export-json'].addEventListener('click', exportJson);
  dom['export-poster'].addEventListener('click', exportGalleryPoster);
  dom['export-score-svg'].addEventListener('click', exportScoreSvg);
  dom['export-exhibition-plate'].addEventListener('click', exportExhibitionPlate);
  dom['export-harmonic-json'].addEventListener('click', exportHarmonicJson);
  dom['copy-link'].addEventListener('click', copyShareLink);

  // Re-render tonnetz on theme change so SVG colors stay WCAG AA compliant
  dom['theme-toggle'].addEventListener('click', () => {
    setTimeout(() => renderTonnetz(), 0);
  });

  // Beforeprint: ensure tonnetz is rendered for the colophon
  window.addEventListener('beforeprint', () => {
    renderTonnetz();
  });

  initDemo();
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
}
