/**
 * ChromaFugue Export Module
 * Exports artwork and compositions to PNG, SVG, MIDI (Type-0 binary),
 * and deterministic Composition JSON. Zero dependencies.
 */

import { fnv1a, stableStringify } from './prng.js';

// ---------------------------------------------------------------------------
// MIDI Type-0 Binary Export
// ---------------------------------------------------------------------------

/**
 * Encode a variable-length quantity (MIDI VLQ).
 * @param {number} value
 * @returns {number[]}
 */
export function encodeVLQ(value) {
  const bytes = [value & 0x7f];
  value >>= 7;
  while (value > 0) {
    bytes.unshift((value & 0x7f) | 0x80);
    value >>= 7;
  }
  return bytes;
}

/**
 * Build a Standard Type-0 MIDI file (.mid) from note events.
 * Pure JS, zero dependencies.
 *
 * @param {Array<{midi:number, velocity:number, startBeat:number, durationBeats:number, channel:number}>} notes
 * @param {object} options
 * @param {number} [options.ticksPerBeat=480]
 * @param {number} [options.tempo=120] - BPM
 * @returns {Uint8Array} MIDI file bytes
 */
export function buildMidi(notes, options = {}) {
  const { ticksPerBeat = 480, tempo = 120 } = options;

  // Microseconds per quarter note
  const usPerQuarter = Math.round(60000000 / tempo);

  // Build track events: [tick, bytes]
  const events = [];

  // Tempo meta event at tick 0: FF 51 03 tttttt
  events.push({
    tick: 0,
    bytes: [0xff, 0x51, 0x03, (usPerQuarter >> 16) & 0xff, (usPerQuarter >> 8) & 0xff, usPerQuarter & 0xff],
  });

  // Time signature: 4/4 at tick 0: FF 58 04 04 02 18 08
  events.push({ tick: 0, bytes: [0xff, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08] });

  // Track name: FF 03 len "ChromaFugue"
  const trackName = new TextEncoder().encode('ChromaFugue');
  events.push({
    tick: 0,
    bytes: [0xff, 0x03, trackName.length, ...trackName],
  });

  // Note events
  for (const note of notes) {
    const startTick = Math.round(note.startBeat * ticksPerBeat);
    const endTick = Math.round((note.startBeat + note.durationBeats) * ticksPerBeat);
    const channel = note.channel & 0x0f;
    const midi = note.midi & 0x7f;
    const vel = Math.max(1, Math.min(127, note.velocity)) & 0x7f;

    // Note On: 0x90 | channel, midi, velocity
    events.push({ tick: startTick, bytes: [0x90 | channel, midi, vel] });
    // Note Off: 0x80 | channel, midi, 0
    events.push({ tick: endTick, bytes: [0x80 | channel, midi, 0] });
  }

  // Sort by tick, note-off before note-on at same tick
  events.sort((a, b) => {
    if (a.tick !== b.tick) return a.tick - b.tick;
    const aOff = a.bytes[0] === 0x80 || (a.bytes[0] === 0x90 && a.bytes[2] === 0);
    const bOff = b.bytes[0] === 0x80 || (b.bytes[0] === 0x90 && b.bytes[2] === 0);
    if (aOff !== bOff) return aOff ? -1 : 1;
    return 0;
  });

  // Build track data with delta times
  const trackData = [];
  let lastTick = 0;
  for (const ev of events) {
    const delta = ev.tick - lastTick;
    lastTick = ev.tick;
    trackData.push(...encodeVLQ(delta), ...ev.bytes);
  }

  // End of track: FF 2F 00
  trackData.push(...encodeVLQ(0), 0xff, 0x2f, 0x00);

  // Build MTrk chunk
  const trackLength = trackData.length;
  const mtrk = [
    0x4d, 0x54, 0x72, 0x6b, // "MTrk"
    (trackLength >> 24) & 0xff,
    (trackLength >> 16) & 0xff,
    (trackLength >> 8) & 0xff,
    trackLength & 0xff,
    ...trackData,
  ];

  // Build MThd chunk: format 0, 1 track, ticksPerBeat division
  const mthd = [
    0x4d, 0x54, 0x68, 0x64, // "MThd"
    0x00, 0x00, 0x00, 0x06, // header length = 6
    0x00, 0x00, // format 0
    0x00, 0x01, // 1 track
    (ticksPerBeat >> 8) & 0xff,
    ticksPerBeat & 0xff,
  ];

  return new Uint8Array([...mthd, ...mtrk]);
}

/**
 * Parse and validate a MIDI file header.
 * @param {Uint8Array} bytes
 * @returns {{ valid: boolean, format: number, tracks: number, division: number, trackLength: number }}
 */
export function parseMidiHeader(bytes) {
  if (bytes.length < 14) return { valid: false, format: 0, tracks: 0, division: 0, trackLength: 0 };
  const isMThd = bytes[0] === 0x4d && bytes[1] === 0x54 && bytes[2] === 0x68 && bytes[3] === 0x64;
  if (!isMThd) return { valid: false, format: 0, tracks: 0, division: 0, trackLength: 0 };
  const headerLen = (bytes[4] << 24) | (bytes[5] << 16) | (bytes[6] << 8) | bytes[7];
  const format = (bytes[8] << 8) | bytes[9];
  const tracks = (bytes[10] << 8) | bytes[11];
  const division = (bytes[12] << 8) | bytes[13];

  // Check MTrk
  const mtrkOffset = 8 + headerLen;
  let trackLength = 0;
  let hasMTrk = false;
  if (bytes.length >= mtrkOffset + 8) {
    hasMTrk = bytes[mtrkOffset] === 0x4d && bytes[mtrkOffset + 1] === 0x54
      && bytes[mtrkOffset + 2] === 0x72 && bytes[mtrkOffset + 3] === 0x6b;
    if (hasMTrk) {
      trackLength = (bytes[mtrkOffset + 4] << 24) | (bytes[mtrkOffset + 5] << 16)
        | (bytes[mtrkOffset + 6] << 8) | bytes[mtrkOffset + 7];
    }
  }

  return { valid: isMThd && hasMTrk, format, tracks, division, trackLength };
}

// ---------------------------------------------------------------------------
// SVG Vector Export
// ---------------------------------------------------------------------------

/**
 * Export Voronoi artwork as SVG (polygons with lead borders).
 * @param {{ labels: Int32Array, seeds: Array<{x,y}>, width: number, height: number }} vor
 * @param {Array<[number,number,number]>} cellColors - RGB per cell
 * @returns {string} SVG markup
 */
export function voronoiToSvg(vor, cellColors) {
  const { labels, seeds, width, height } = vor;
  // Build path per cell by tracing boundaries (simplified: use pixel-run rectangles)
  // For clean SVG, we approximate each cell with its seed point and a colored region.
  // Better approach: marching squares on label boundaries.
  const cellPaths = seeds.map(() => []);

  // Collect boundary edges per cell using marching-squares-like approach
  for (let y = 0; y < height - 1; y++) {
    for (let x = 0; x < width - 1; x++) {
      const l00 = labels[y * width + x];
      const l10 = labels[y * width + x + 1];
      const l01 = labels[(y + 1) * width + x];
      const l11 = labels[(y + 1) * width + x + 1];
      // If all four same, skip (interior)
      if (l00 === l10 && l00 === l01 && l00 === l11) continue;
      // Record edge points for each distinct label
      const unique = new Set([l00, l10, l01, l11]);
      for (const l of unique) {
        cellPaths[l].push([x, y]);
      }
    }
  }

  const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`);
  parts.push(`<rect width="${width}" height="${height}" fill="#1a1622"/>`);

  // Draw each cell as a circle at its seed with the cell color (simplified representation)
  // For a true vector export, we'd trace contours. This gives a clean geometric interpretation.
  for (let i = 0; i < seeds.length; i++) {
    const c = cellColors[i] || [100, 100, 100];
    const hex = rgbToHex(c[0], c[1], c[2]);
    // Compute approximate cell radius from pixel count
    let count = 0;
    for (let j = 0; j < labels.length; j++) {
      if (labels[j] === i) count++;
    }
    const r = Math.sqrt(count / Math.PI);
    parts.push(`<circle cx="${seeds[i].x.toFixed(1)}" cy="${seeds[i].y.toFixed(1)}" r="${r.toFixed(1)}" fill="${hex}" stroke="#1a1622" stroke-width="2"/>`);
  }

  parts.push('</svg>');
  return parts.join('\n');
}

/**
 * Export L-system as SVG (line segments).
 * @param {{ segments: Array, leaves: Array, bounds: object }} ls
 * @param {number} width
 * @param {number} height
 * @param {[number,number,number]} inkColor
 * @param {[number,number,number]} paperColor
 * @returns {string}
 */
export function lsystemToSvg(ls, width, height, inkColor = [30, 25, 40], paperColor = [245, 240, 230]) {
  const { segments, leaves, bounds } = ls;
  const bw = bounds.maxX - bounds.minX || 1;
  const bh = bounds.maxY - bounds.minY || 1;
  const scale = Math.min((width - 40) / bw, (height - 40) / bh);
  const offsetX = (width - bw * scale) / 2 - bounds.minX * scale;
  const offsetY = (height - bh * scale) / 2 - bounds.minY * scale;
  const ink = rgbToHex(inkColor[0], inkColor[1], inkColor[2]);
  const paper = rgbToHex(paperColor[0], paperColor[1], paperColor[2]);

  const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`);
  parts.push(`<rect width="${width}" height="${height}" fill="${paper}"/>`);
  parts.push(`<g stroke="${ink}" stroke-linecap="round" fill="none">`);

  for (const seg of segments) {
    const x1 = (seg.x1 * scale + offsetX).toFixed(1);
    const y1 = (seg.y1 * scale + offsetY).toFixed(1);
    const x2 = (seg.x2 * scale + offsetX).toFixed(1);
    const y2 = (seg.y2 * scale + offsetY).toFixed(1);
    const w = Math.max(0.5, seg.width * scale * 0.3).toFixed(2);
    parts.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke-width="${w}"/>`);
  }
  parts.push('</g>');

  // Leaves
  parts.push(`<g fill="${ink}">`);
  for (const leaf of leaves) {
    const lx = (leaf.x * scale + offsetX).toFixed(1);
    const ly = (leaf.y * scale + offsetY).toFixed(1);
    const r = (leaf.size * scale * 0.3).toFixed(1);
    parts.push(`<ellipse cx="${lx}" cy="${ly}" rx="${r}" ry="${(r * 0.6).toFixed(1)}" transform="rotate(${leaf.angle.toFixed(1)} ${lx} ${ly})"/>`);
  }
  parts.push('</g>');
  parts.push('</svg>');
  return parts.join('\n');
}

/**
 * Export epicycles as SVG (path + optional rings).
 * @param {{ points: Array<{x,y}>, epicycles: Array, bounds: object }} ep
 * @param {number} width
 * @param {number} height
 * @param {object} options
 * @returns {string}
 */
export function epicyclesToSvg(ep, width, height, options = {}) {
  const { showRings = true, ringColor = [80, 80, 120], traceColor = [255, 220, 100], bgColor = [10, 10, 25] } = options;
  const cx = width / 2;
  const cy = height / 2;
  const bw = ep.bounds.maxX - ep.bounds.minX || 1;
  const bh = ep.bounds.maxY - ep.bounds.minY || 1;
  const scale = Math.min((width - 60) / bw, (height - 60) / bh);
  const bg = rgbToHex(bgColor[0], bgColor[1], bgColor[2]);
  const ring = rgbToHex(ringColor[0], ringColor[1], ringColor[2]);
  const trace = rgbToHex(traceColor[0], traceColor[1], traceColor[2]);

  const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`);
  parts.push(`<rect width="${width}" height="${height}" fill="${bg}"/>`);

  if (showRings) {
    parts.push(`<g stroke="${ring}" stroke-width="0.5" fill="none" opacity="0.5">`);
    let rx = cx, ry = cy;
    for (const e of ep.epicycles) {
      const r = e.amp * scale;
      parts.push(`<circle cx="${rx.toFixed(1)}" cy="${ry.toFixed(1)}" r="${r.toFixed(1)}"/>`);
      // Move to edge of this circle (at phase angle) for next ring center
      rx += Math.cos(e.phase) * r;
      ry += Math.sin(e.phase) * r;
    }
    parts.push('</g>');
  }

  // Trace path
  const d = ep.points.map((p, i) => {
    const x = (cx + p.x * scale).toFixed(1);
    const y = (cy + p.y * scale).toFixed(1);
    return (i === 0 ? 'M' : 'L') + x + ' ' + y;
  }).join(' ');
  parts.push(`<path d="${d} Z" stroke="${trace}" stroke-width="1.5" fill="none" stroke-linejoin="round"/>`);
  parts.push('</svg>');
  return parts.join('\n');
}

function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('');
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

// ---------------------------------------------------------------------------
// Composition JSON Export
// ---------------------------------------------------------------------------

/**
 * Build a deterministic Composition JSON object.
 * @param {object} params
 * @param {string} params.presetId
 * @param {string} params.engine
 * @param {object} params.engineParams
 * @param {object} params.telemetry
 * @param {Array} params.notes
 * @param {string} params.scaleName
 * @param {number} params.tempo
 * @param {number} params.rootMidi
 * @returns {object}
 */
export function buildCompositionJson(params) {
  const {
    presetId,
    engine,
    engineParams,
    telemetry,
    notes,
    scaleName,
    tempo,
    rootMidi,
  } = params;

  const composition = {
    format: 'chromafugue-composition',
    version: 1,
    presetId,
    engine,
    engineParams,
    music: {
      scaleName,
      tempo,
      rootMidi,
      noteCount: notes.length,
      notes: notes.map((n) => ({
        voice: n.voice,
        midi: n.midi,
        velocity: n.velocity,
        startBeat: n.startBeat,
        durationBeats: n.durationBeats,
        channel: n.channel,
      })),
    },
    telemetry,
  };

  // Add deterministic hash of the composition itself
  composition.compositionHash = fnv1a(stableStringify(composition));
  return composition;
}

// ---------------------------------------------------------------------------
// PNG Export (browser only, uses canvas)
// ---------------------------------------------------------------------------

/**
 * Convert RGBA pixels to a PNG data URL (browser only).
 * In Node, this throws. Use pixel data directly for Node-side tests.
 * @param {Uint8ClampedArray} pixels
 * @param {number} width
 * @param {number} height
 * @returns {string} data URL
 */
export function pixelsToPngDataUrl(pixels, width, height) {
  if (typeof document === 'undefined') {
    throw new Error('pixelsToPngDataUrl requires a browser environment (document.createElement)');
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const imageData = new ImageData(pixels, width, height);
  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL('image/png');
}

/**
 * Upscale pixels by an integer factor using nearest-neighbor.
 * Useful for high-resolution PNG export.
 * @param {Uint8ClampedArray} pixels
 * @param {number} width
 * @param {number} height
 * @param {number} factor
 * @returns {{ pixels: Uint8ClampedArray, width: number, height: number }}
 */
export function upscalePixels(pixels, width, height, factor) {
  const newWidth = width * factor;
  const newHeight = height * factor;
  const out = new Uint8ClampedArray(newWidth * newHeight * 4);
  for (let y = 0; y < newHeight; y++) {
    const srcY = Math.floor(y / factor);
    for (let x = 0; x < newWidth; x++) {
      const srcX = Math.floor(x / factor);
      const srcO = (srcY * width + srcX) * 4;
      const dstO = (y * newWidth + x) * 4;
      out[dstO] = pixels[srcO];
      out[dstO + 1] = pixels[srcO + 1];
      out[dstO + 2] = pixels[srcO + 2];
      out[dstO + 3] = pixels[srcO + 3];
    }
  }
  return { pixels: out, width: newWidth, height: newHeight };
}
