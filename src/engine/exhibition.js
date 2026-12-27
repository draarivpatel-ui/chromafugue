/**
 * ChromaFugue Exhibition Plate SVG Export
 * Pure computation module: builds a museum-grade downloadable SVG plate
 * pairing the generative artwork geometry, Tonnetz harmonic orbit
 * fingerprint, preset title (standing alone), counterpoint consonance
 * ratio, voice-range summary, and seed FNV-1a fingerprint.
 *
 * Zero dependencies. Fully deterministic. No DOM access.
 * Strictly pure-ASCII output: zero em dashes, zero en dashes, zero
 * non-ASCII characters anywhere in the generated SVG.
 */

import { escapeXml } from './export.js';
import { SATB_VOICES } from './tonnetz.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Plate dimensions (SVG user units). */
export const PLATE = {
  width: 1200,
  height: 1600,
  frame: 40,
  matte: 24,
  artSize: 1200,
  orbitSize: 280,
};

/** Voice-range summary labels in SATB order. */
const VOICE_RANGE_LABELS = {
  bass: 'Bass',
  pad: 'Tenor',
  melody: 'Alto',
  bell: 'Soprano',
};

// ---------------------------------------------------------------------------
// ASCII safety
// ---------------------------------------------------------------------------

/**
 * Assert that a string is pure ASCII (all char codes < 128).
 * Throws if any non-ASCII character is found. Used as a build-time
 * guard so the exhibition plate can never emit em/en dashes or any
 * other non-ASCII byte.
 *
 * @param {string} str
 * @param {string} [label] - context label for the error message
 * @returns {string} the input string, unchanged
 */
export function assertPureAscii(str, label = 'value') {
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    if (s.charCodeAt(i) > 127) {
      throw new Error(`Non-ASCII character (U+${s.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0')}) in ${label}: ${JSON.stringify(s)}`);
    }
  }
  return s;
}

/**
 * Check whether a string is pure ASCII without throwing.
 * @param {string} str
 * @returns {boolean}
 */
export function isPureAscii(str) {
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    if (s.charCodeAt(i) > 127) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Voice-range summary
// ---------------------------------------------------------------------------

/**
 * Compute a per-voice pitch-range summary from note events.
 * Returns one entry per SATB voice that has at least one note.
 *
 * @param {Array} notes - note events with { voice, midi }
 * @returns {Array<{ voice: string, label: string, minMidi: number, maxMidi: number, minName: string, maxName: string, spanSemitones: number }>} voice range entries
 */
export function computeVoiceRangeSummary(notes) {
  const safeNotes = Array.isArray(notes) ? notes : [];
  const byVoice = {};
  for (const n of safeNotes) {
    if (!byVoice[n.voice]) byVoice[n.voice] = [];
    byVoice[n.voice].push(n.midi);
  }

  const entries = [];
  for (const v of SATB_VOICES) {
    const midis = byVoice[v.id];
    if (!midis || midis.length === 0) continue;
    const minMidi = Math.min(...midis);
    const maxMidi = Math.max(...midis);
    entries.push({
      voice: v.id,
      label: VOICE_RANGE_LABELS[v.id] || v.id,
      minMidi,
      maxMidi,
      minName: pitchName(minMidi),
      maxName: pitchName(maxMidi),
      spanSemitones: maxMidi - minMidi,
    });
  }
  return entries;
}

/** Convert a MIDI note number to a pitch name like "C4" or "F#3". */
function pitchName(midi) {
  const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const m = Math.round(midi);
  return NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
}

// ---------------------------------------------------------------------------
// Tonnetz orbit fingerprint (compact SVG group string)
// ---------------------------------------------------------------------------

/**
 * Build a compact Tonnetz harmonic-orbit fingerprint as an SVG group
 * string, scaled and translated to fit a target box. Pure string output,
 * deterministic, XML-escaped, zero external references.
 *
 * @param {object} tonnetzModel - output of buildTonnetzModel
 * @param {object} options
 * @param {number} options.x - target x offset
 * @param {number} options.y - target y offset
 * @param {number} options.size - target size (square)
 * @param {string} [options.theme='dark'] - 'dark' | 'light'
 * @returns {string} SVG group markup
 */
export function tonnetzOrbitFingerprintSvg(tonnetzModel, options = {}) {
  const { x = 0, y = 0, size = 280, theme = 'dark' } = options;
  const isLight = theme === 'light';
  const esc = escapeXml;

  const bgColor = isLight ? '#ffffff' : '#12101a';
  const circleColor = isLight ? '#7e7498' : '#7e6ca8';
  const activeFill = isLight ? '#6b4fc4' : '#9b7ede';
  const activeText = isLight ? '#ffffff' : '#12101a';
  const inactiveFill = isLight ? '#e0d8f0' : '#2d2540';
  const inactiveText = isLight ? '#625878' : '#9a8cb8';
  const highlightColor = isLight ? '#7a5a05' : '#e8b04b';

  const model = tonnetzModel;
  const S = model.size;
  const scale = size / S;

  const parts = [];
  parts.push(`<g transform="translate(${x} ${y}) scale(${scale.toFixed(4)})">`);
  parts.push(`<rect width="${S}" height="${S}" fill="${bgColor}" rx="8"/>`);

  const circleCy = model.cy + 8;

  // Circle of fifths ring
  parts.push(`<circle cx="${model.cx}" cy="${circleCy}" r="${model.radius}" fill="none" stroke="${circleColor}" stroke-width="1" opacity="0.5"/>`);

  // Fifth connection lines
  for (let i = 0; i < 12; i++) {
    const n1 = model.nodes[i];
    const n2 = model.nodes[(i + 1) % 12];
    parts.push(`<line x1="${n1.x}" y1="${n1.y + 8}" x2="${n2.x}" y2="${n2.y + 8}" stroke="${circleColor}" stroke-width="0.5" opacity="0.3"/>`);
  }

  // Pitch-class nodes
  for (const node of model.nodes) {
    const ny = node.y + 8;
    const fill = node.active ? activeFill : inactiveFill;
    const textFill = node.active ? activeText : inactiveText;
    const stroke = node.pitchClass === model.rootPitchClass ? highlightColor : circleColor;
    const strokeWidth = node.pitchClass === model.rootPitchClass ? 2.5 : 1;
    parts.push(`<circle cx="${node.x}" cy="${ny}" r="${node.r}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"/>`);
    parts.push(`<text x="${node.x}" y="${ny + 3}" text-anchor="middle" font-family="'SFMono-Regular', Consolas, monospace" font-size="9" font-weight="bold" fill="${textFill}">${esc(node.name)}</text>`);
  }

  parts.push('</g>');
  return parts.join('\n');
}

// ---------------------------------------------------------------------------
// Exhibition plate builder
// ---------------------------------------------------------------------------

/**
 * Build a museum-grade exhibition plate SVG (1200x1600).
 *
 * Layout:
 *   - Top 1200x1200: framed artwork geometry (Voronoi polygons, L-system
 *     lines, epicycle path, or embedded raster for reaction-diffusion)
 *   - Right column overlay: Tonnetz harmonic orbit fingerprint
 *   - Bottom 400px colophon: preset title (standing alone, no eyebrow, no
 *     tagline), counterpoint consonance ratio, voice-range summary, seed,
 *     and FNV-1a fingerprint.
 *
 * Strictly pure-ASCII output. All text XML-escaped. Zero external refs.
 *
 * @param {object} params
 * @param {string} params.presetTitle - preset name, stands alone as the title
 * @param {string} params.artworkSvgInner - inner SVG markup for the artwork area
 * @param {object} params.tonnetzModel - output of buildTonnetzModel
 * @param {number} params.consonanceRatio - counterpoint consonance percentage (0-100)
 * @param {Array} params.notes - note events for voice-range summary
 * @param {number} params.seed - numeric seed
 * @param {string} params.fingerprint - FNV-1a hex fingerprint
 * @param {string} params.scaleName - musical scale name
 * @param {string} params.rootPitchName - root pitch name (e.g. "G")
 * @param {number} params.tempo - BPM
 * @param {string} [params.theme='dark'] - 'dark' | 'light'
 * @returns {string} SVG markup (1200x1600), pure ASCII
 */
export function buildExhibitionPlateSvg(params) {
  const {
    presetTitle,
    artworkSvgInner,
    tonnetzModel,
    consonanceRatio,
    notes,
    seed,
    fingerprint,
    scaleName,
    rootPitchName,
    tempo,
    theme = 'dark',
  } = params;

  // Hard ASCII guard on all text inputs
  assertPureAscii(presetTitle, 'presetTitle');
  assertPureAscii(scaleName, 'scaleName');
  assertPureAscii(rootPitchName, 'rootPitchName');
  assertPureAscii(fingerprint, 'fingerprint');

  const isLight = theme === 'light';
  const esc = escapeXml;

  const W = PLATE.width;
  const H = PLATE.height;
  const FRAME = PLATE.frame;
  const MATTE = PLATE.matte;
  const ART = PLATE.artSize;

  const frameColor = isLight ? '#e0d8f0' : '#1a1622';
  const matteColor = isLight ? '#ece7f5' : '#2d2540';
  const bgColor = isLight ? '#f5f2fa' : '#12101a';
  const textPrimary = isLight ? '#1a1422' : '#f0ecf7';
  const textDim = isLight ? '#4a4058' : '#b0a8c4';
  const goldAccent = isLight ? '#7a5a05' : '#e8b04b';

  const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="ChromaFugue exhibition plate">`);

  // Background
  parts.push(`<rect width="${W}" height="${H}" fill="${bgColor}"/>`);

  // --- Artwork area (top 1200x1200) ---
  parts.push(`<rect x="0" y="0" width="${ART}" height="${ART}" fill="${frameColor}"/>`);
  parts.push(`<rect x="${FRAME}" y="${FRAME}" width="${ART - 2 * FRAME}" height="${ART - 2 * FRAME}" fill="${matteColor}"/>`);

  const artX = FRAME + MATTE;
  const artY = FRAME + MATTE;
  const artW = ART - 2 * (FRAME + MATTE);

  // Artwork content (caller-provided inner SVG, already escaped/safe)
  parts.push(`<g transform="translate(${artX} ${artY})">`);
  parts.push(artworkSvgInner);
  parts.push('</g>');

  // Inner frame line
  parts.push(`<rect x="${artX}" y="${artY}" width="${artW}" height="${artW}" fill="none" stroke="${goldAccent}" stroke-width="2"/>`);

  // --- Tonnetz orbit fingerprint (bottom-right of art area) ---
  const orbitSize = 240;
  const orbitX = ART - FRAME - MATTE - orbitSize - 16;
  const orbitY = ART - FRAME - MATTE - orbitSize - 16;
  parts.push(tonnetzOrbitFingerprintSvg(tonnetzModel, { x: orbitX, y: orbitY, size: orbitSize, theme }));

  // --- Colophon strip (bottom 400px) ---
  const colY = ART;
  const COLOPHON_H = H - ART;
  parts.push(`<rect x="0" y="${colY}" width="${W}" height="${COLOPHON_H}" fill="${bgColor}"/>`);
  parts.push(`<line x1="${FRAME}" y1="${colY}" x2="${W - FRAME}" y2="${colY}" stroke="${goldAccent}" stroke-width="2"/>`);

  const cx = W / 2;
  const leftX = FRAME + 20;

  // Preset title: stands alone. NO eyebrow above, NO tagline below.
  let ty = colY + 56;
  parts.push(`<text x="${cx}" y="${ty}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="36" font-weight="bold" fill="${goldAccent}" letter-spacing="2">${esc(presetTitle)}</text>`);
  ty += 44;

  // Info line: scale, root, tempo, consonance
  const infoLine = `${esc(scaleName)} on ${esc(rootPitchName)} | ${tempo} BPM | Consonance ${consonanceRatio}%`;
  parts.push(`<text x="${cx}" y="${ty}" text-anchor="middle" font-family="'SFMono-Regular', Consolas, monospace" font-size="16" fill="${textDim}">${infoLine}</text>`);
  ty += 40;

  // Voice-range summary (one line per active voice, two columns)
  const ranges = computeVoiceRangeSummary(notes);
  const colW = (W - 2 * leftX) / 2;
  const lineH = 28;
  for (let i = 0; i < ranges.length; i++) {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const ex = leftX + col * colW;
    const ey = ty + row * lineH;
    const r = ranges[i];
    const label = `${r.label}: ${r.minName} - ${r.maxName} (${r.spanSemitones} st)`;
    parts.push(`<text x="${ex}" y="${ey}" font-family="'SFMono-Regular', Consolas, monospace" font-size="14" fill="${textPrimary}">${esc(label)}</text>`);
  }
  ty += Math.ceil(ranges.length / 2) * lineH + 16;

  // Seed + fingerprint line
  const seedLine = `Seed ${seed} | FNV-1a ${esc(fingerprint)}`;
  parts.push(`<text x="${cx}" y="${ty}" text-anchor="middle" font-family="'SFMono-Regular', Consolas, monospace" font-size="14" fill="${textDim}">${seedLine}</text>`);

  // Footer
  parts.push(`<text x="${cx}" y="${H - 24}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="13" fill="${textDim}" letter-spacing="2">InnovArt 2027 | ChromaFugue | Zero Backend</text>`);

  parts.push('</svg>');

  const svg = parts.join('\n');

  // Final guard: the entire output must be pure ASCII
  assertPureAscii(svg, 'exhibition plate SVG output');

  return svg;
}
