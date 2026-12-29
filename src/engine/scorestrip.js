/**
 * ChromaFugue Interactive 4-Voice Counterpoint Score Strip
 * Pure computation module: builds a structured model of the deterministic
 * 4-voice polyphonic score as a color-coded SVG piano-roll strip with
 * voice legend, scale name, note pitch/beat grid, and per-beat inspection.
 *
 * The model is rendered to live DOM via safe createElementNS calls in
 * app.js, and serialized to a standalone SVG string for one-click export.
 * Zero dependencies. Fully deterministic.
 *
 * Voices (low to high lane order): bass, pad, melody, bell
 */

import { VOICES, SCALES } from './sonifier.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Strip geometry (SVG user units). */
export const STRIP = {
  width: 480,
  headerH: 28,
  legendH: 20,
  laneH: 34,
  laneGap: 2,
  gridTop: 48,
  beatLabelH: 14,
  rightPad: 8,
  leftPad: 36,
};

/** Voice lane order (top to bottom) and display metadata. */
export const STRIP_VOICES = [
  { id: 'bell',   label: 'Bell',   color: '#e06c75', lightLabelColor: '#a62d38', darkText: '#ffffff', lightText: '#ffffff' },
  { id: 'melody', label: 'Melody', color: '#e8b04b', lightLabelColor: '#7a5a05', darkText: '#1a1622', lightText: '#1a1622' },
  { id: 'pad',    label: 'Pad',    color: '#5b8ec4', lightLabelColor: '#24558a', darkText: '#ffffff', lightText: '#ffffff' },
  { id: 'bass',   label: 'Bass',   color: '#9b7ede', lightLabelColor: '#56389e', darkText: '#ffffff', lightText: '#ffffff' },
];

/** MIDI note names for pitch readout. */
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/**
 * Convert a MIDI note number to a pitch name like "C4" or "F#3".
 * @param {number} midi
 * @returns {string}
 */
export function midiToPitchName(midi) {
  const m = Math.round(midi);
  return NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
}

/**
 * Escape a string for safe inclusion in SVG/XML text and attribute values.
 * @param {string} str
 * @returns {string}
 */
export function escapeScoreXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// ---------------------------------------------------------------------------
// Score strip model builder
// ---------------------------------------------------------------------------

/**
 * Build a structured, serializable model of the 4-voice score strip.
 * Pure function: same score + features + options always produce the same model.
 *
 * @param {{notes: Array, tempo: number, scaleName: string, rootMidi: number, beats: number, fugal?: boolean}} score
 * @param {Array<{beat, luminance, contrast, symmetry, hue, saturation}>} features
 * @param {object} [options]
 * @param {number} [options.width=480] - strip width in SVG units
 * @returns {object} score strip model
 */
export function buildScoreStripModel(score, features, options = {}) {
  const W = options.width || STRIP.width;
  const notes = score && Array.isArray(score.notes) ? score.notes : [];
  const feats = Array.isArray(features) ? features : [];
  const totalBeats = Math.max(score?.beats || 0, ...notes.map((n) => Math.ceil(n.startBeat + n.durationBeats)), 1);

  const leftPad = STRIP.leftPad;
  const rightPad = STRIP.rightPad;
  const gridW = W - leftPad - rightPad;
  const beatW = gridW / totalBeats;

  const gridTop = STRIP.gridTop;
  const laneH = STRIP.laneH;
  const laneGap = STRIP.laneGap;
  const gridH = STRIP_VOICES.length * laneH + (STRIP_VOICES.length - 1) * laneGap;
  const beatLabelY = gridTop + gridH + 2;
  const H = beatLabelY + STRIP.beatLabelH + 14;

  // Per-voice pitch range across the whole score (for lane-relative y positioning)
  const voicePitchRange = {};
  for (const v of STRIP_VOICES) {
    const vNotes = notes.filter((n) => n.voice === v.id);
    if (vNotes.length === 0) {
      voicePitchRange[v.id] = { min: 0, max: 1 };
    } else {
      const midis = vNotes.map((n) => n.midi);
      const min = Math.min(...midis);
      const max = Math.max(...midis);
      voicePitchRange[v.id] = { min, max };
    }
  }

  // Lane y positions
  const lanes = STRIP_VOICES.map((v, i) => ({
    ...v,
    y: gridTop + i * (laneH + laneGap),
    height: laneH,
    pitchRange: voicePitchRange[v.id],
  }));

  // Note rectangles
  const noteRects = [];
  for (const note of notes) {
    const laneIndex = STRIP_VOICES.findIndex((v) => v.id === note.voice);
    if (laneIndex === -1) continue;
    const lane = lanes[laneIndex];
    const range = lane.pitchRange;
    const span = range.max - range.min;
    // Higher pitch = higher in the lane (smaller y)
    const pitchT = span > 0 ? (note.midi - range.min) / span : 0.5;
    // Leave vertical travel for pitch, including in the exported SVG.
    const noteH = 8;
    const y = lane.y + 3 + (1 - pitchT) * (laneH - 6 - noteH);
    const x = leftPad + note.startBeat * beatW;
    const w = Math.max(2, note.durationBeats * beatW - 1);
    const opacity = 0.45 + (note.velocity / 127) * 0.55;
    noteRects.push({
      voice: note.voice,
      midi: note.midi,
      pitchName: midiToPitchName(note.midi),
      velocity: note.velocity,
      startBeat: note.startBeat,
      durationBeats: note.durationBeats,
      x: round1(x),
      y: round1(y),
      w: round1(w),
      h: round1(noteH),
      color: lane.color,
      opacity: round2(opacity),
    });
  }

  // Beat columns (for click inspection and grid lines)
  const beatColumns = [];
  for (let b = 0; b < totalBeats; b++) {
    const f = feats[b] || null;
    const beatNotes = notes.filter((n) => n.startBeat < b + 1 && n.startBeat + n.durationBeats > b);
    beatColumns.push({
      beat: b,
      x: round1(leftPad + b * beatW),
      w: round1(beatW),
      label: String(b + 1),
      isBarLine: b % 4 === 0,
      feature: f
        ? {
            luminance: round3(f.luminance),
            contrast: round3(f.contrast),
            symmetry: round3(f.symmetry),
            hue: round1(f.hue),
            saturation: round3(f.saturation),
          }
        : null,
      notes: beatNotes.map((n) => ({
        voice: n.voice,
        midi: n.midi,
        pitchName: midiToPitchName(n.midi),
        velocity: n.velocity,
      })),
    });
  }

  // Scale degree gridlines within each lane (pitch rows)
  const scaleName = score?.scaleName || 'Pentatonic Major';
  const scale = SCALES[scaleName] || SCALES['Pentatonic Major'];
  const rootMidi = score?.rootMidi ?? 60;

  return {
    width: W,
    height: H,
    totalBeats,
    beatW: round2(beatW),
    leftPad,
    rightPad,
    gridW: round1(gridW),
    gridTop,
    gridH: round1(gridH),
    headerH: STRIP.headerH,
    legendH: STRIP.legendH,
    beatLabelY: round1(beatLabelY),
    scaleName,
    rootMidi,
    rootPitchName: midiToPitchName(rootMidi),
    tempo: score?.tempo ?? 120,
    fugal: !!score?.fugal,
    noteCount: notes.length,
    lanes,
    noteRects,
    beatColumns,
    scaleDegrees: scale.length,
  };
}

// ---------------------------------------------------------------------------
// Beat column inspection
// ---------------------------------------------------------------------------

/**
 * Inspect a beat column: returns the exact note pitches sounding at that beat
 * plus the luminance/hue/contrast/symmetry readout from the artwork scan.
 * Pure function, deterministic.
 *
 * @param {object} model - output of buildScoreStripModel
 * @param {number} beat - zero-based beat index
 * @returns {{beat: number, label: string, notes: Array, feature: object|null, text: string}}
 */
export function inspectBeatColumn(model, beat) {
  const b = Math.max(0, Math.min(Math.floor(beat), model.totalBeats - 1));
  const col = model.beatColumns[b];
  if (!col) {
    return { beat: b, label: String(b + 1), notes: [], feature: null, text: `Beat ${b + 1}: no data` };
  }

  const parts = [];
  parts.push(`Beat ${col.label}`);
  if (col.notes.length > 0) {
    const byVoice = {};
    for (const n of col.notes) {
      if (!byVoice[n.voice]) byVoice[n.voice] = [];
      byVoice[n.voice].push(n.pitchName);
    }
    const voiceOrder = ['bass', 'pad', 'melody', 'bell'];
    for (const v of voiceOrder) {
      if (byVoice[v]) {
        parts.push(`${v}: ${byVoice[v].join(', ')}`);
      }
    }
  } else {
    parts.push('no notes');
  }
  if (col.feature) {
    parts.push(
      `lum ${col.feature.luminance.toFixed(2)} hue ${Math.round(col.feature.hue)}deg contrast ${col.feature.contrast.toFixed(2)} sym ${col.feature.symmetry.toFixed(2)}`
    );
  }

  return {
    beat: b,
    label: col.label,
    notes: col.notes,
    feature: col.feature,
    text: parts.join(' | '),
  };
}

/**
 * Hit-test: given an x coordinate in SVG user units, return the beat index.
 * @param {object} model
 * @param {number} x - SVG user-unit x coordinate
 * @returns {number} zero-based beat index
 */
export function beatIndexAtX(model, x) {
  const rel = x - model.leftPad;
  if (rel < 0) return 0;
  const b = Math.floor(rel / model.beatW);
  return Math.max(0, Math.min(b, model.totalBeats - 1));
}

// ---------------------------------------------------------------------------
// SVG string serializer (for one-click export)
// ---------------------------------------------------------------------------

/**
 * Serialize a score strip model to a standalone SVG string.
 * All text is XML-escaped. Zero external references. Deterministic output.
 *
 * @param {object} model - output of buildScoreStripModel
 * @param {object} [options]
 * @param {number} [options.activeBeat=-1] - beat index to highlight (-1 = none)
 * @param {string} [options.background='#12101a'] - strip background color
 * @param {string} [options.textColor='#f0ecf7'] - primary text color
 * @param {string} [options.dimColor='#b0a8c4'] - secondary text color
 * @param {string} [options.gridColor='#7e6ca8'] - grid line color
 * @returns {string} SVG markup
 */
export function scoreStripSvgString(model, options = {}) {
  const {
    activeBeat = -1,
    background = '#12101a',
    textColor = '#f0ecf7',
    dimColor = '#b0a8c4',
    gridColor = '#7e6ca8',
    theme,
  } = options;
  const isLight = theme ? theme === 'light' : isLightHex(background);
  const activeAccent = isLight ? '#7a5a05' : '#e8b04b';

  const esc = escapeScoreXml;
  const parts = [];
  const W = model.width;
  const H = model.height;

  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="ChromaFugue 4-voice counterpoint score strip">`);
  parts.push(`<rect width="${W}" height="${H}" fill="${background}" rx="6"/>`);

  // Header: title + scale/tempo info
  const headerY = 18;
  parts.push(`<text x="${model.leftPad}" y="${headerY}" font-family="Georgia, 'Times New Roman', serif" font-size="13" font-weight="bold" fill="${textColor}">ChromaFugue Score</text>`);
  const modeLabel = model.fugal ? 'Fugue' : 'Parallel';
  const info = `${esc(model.scaleName)} on ${esc(model.rootPitchName)} | ${model.tempo} BPM | ${modeLabel} | ${model.noteCount} notes`;
  parts.push(`<text x="${W - model.rightPad}" y="${headerY}" text-anchor="end" font-family="'SFMono-Regular', Consolas, monospace" font-size="10" fill="${dimColor}">${info}</text>`);

  // Voice legend
  const legendY = model.headerH + 12;
  let lx = model.leftPad;
  for (const lane of model.lanes) {
    parts.push(`<rect x="${lx}" y="${legendY - 8}" width="10" height="10" rx="2" fill="${lane.color}"/>`);
    parts.push(`<text x="${lx + 14}" y="${legendY}" font-family="'SFMono-Regular', Consolas, monospace" font-size="9" fill="${dimColor}">${esc(lane.label)}</text>`);
    lx += 14 + lane.label.length * 6 + 16;
  }

  // Beat grid: bar lines and beat columns
  for (const col of model.beatColumns) {
    const isActive = col.beat === activeBeat;
    if (col.isBarLine) {
      parts.push(`<line x1="${col.x}" y1="${model.gridTop - 2}" x2="${col.x}" y2="${model.gridTop + model.gridH + 2}" stroke="${gridColor}" stroke-width="1" opacity="0.8"/>`);
    } else {
      parts.push(`<line x1="${col.x}" y1="${model.gridTop - 2}" x2="${col.x}" y2="${model.gridTop + model.gridH + 2}" stroke="${gridColor}" stroke-width="0.5" opacity="0.3"/>`);
    }
    if (isActive) {
      parts.push(`<rect x="${col.x}" y="${model.gridTop - 2}" width="${col.w}" height="${model.gridH + 4}" fill="${textColor}" opacity="0.08"/>`);
      parts.push(`<line x1="${col.x}" y1="${model.gridTop - 2}" x2="${col.x}" y2="${model.gridTop + model.gridH + 2}" stroke="${activeAccent}" stroke-width="1.5"/>`);
      parts.push(`<line x1="${col.x + col.w}" y1="${model.gridTop - 2}" x2="${col.x + col.w}" y2="${model.gridTop + model.gridH + 2}" stroke="${activeAccent}" stroke-width="1.5"/>`);
    }
    // Beat number label
    if (col.isBarLine || model.totalBeats <= 16) {
      parts.push(`<text x="${col.x + col.w / 2}" y="${model.beatLabelY + 10}" text-anchor="middle" font-family="'SFMono-Regular', Consolas, monospace" font-size="8" fill="${isActive ? activeAccent : dimColor}">${esc(col.label)}</text>`);
    }
  }

  // Lane backgrounds and labels
  for (const lane of model.lanes) {
    const labelFill = isLight ? (lane.lightLabelColor || textColor) : lane.color;
    parts.push(`<rect x="${model.leftPad}" y="${lane.y}" width="${model.gridW}" height="${lane.height}" fill="${lane.color}" opacity="0.06" rx="2"/>`);
    parts.push(`<text x="${model.leftPad - 4}" y="${lane.y + lane.height / 2 + 3}" text-anchor="end" font-family="'SFMono-Regular', Consolas, monospace" font-size="8" font-weight="bold" fill="${labelFill}">${esc(lane.label)}</text>`);
  }

  // Note rectangles
  for (const r of model.noteRects) {
    parts.push(`<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="1.5" fill="${r.color}" opacity="${r.opacity}"/>`);
  }

  // Active beat playhead line
  if (activeBeat >= 0 && activeBeat < model.totalBeats) {
    const col = model.beatColumns[activeBeat];
    if (col) {
      const cx = col.x + col.w / 2;
      parts.push(`<line x1="${cx}" y1="${model.gridTop - 4}" x2="${cx}" y2="${model.gridTop + model.gridH + 4}" stroke="${activeAccent}" stroke-width="2" opacity="0.9"/>`);
    }
  }

  // Footer
  parts.push(`<text x="${W / 2}" y="${H - 4}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="8" fill="${dimColor}" letter-spacing="1">InnovArt 2027 | ChromaFugue | Zero Backend</text>`);

  parts.push('</svg>');
  return parts.join('\n');
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function round1(v) { return Math.round(v * 10) / 10; }
function round2(v) { return Math.round(v * 100) / 100; }
function round3(v) { return Math.round(v * 1000) / 1000; }

function isLightHex(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.5;
}
