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

  // Resolve note events in tick space before emitting anything. Per
  // (channel, pitch) the serialized stream must never contain two
  // simultaneously sounding notes: exact same-start duplicates are
  // deduplicated (keeping the longer note) and any earlier note that
  // would still be sounding when the next same-pitch note begins is
  // clamped to release first. This happens only at the MIDI
  // serialization boundary; the canonical score is never mutated.
  const records = notes.map((note, index) => {
    const startTick = Math.round(note.startBeat * ticksPerBeat);
    const endTick = Math.round((note.startBeat + note.durationBeats) * ticksPerBeat);
    return {
      index,
      startTick,
      // Every Note On gets a matching Note Off at a strictly later tick,
      // even for zero or negative duration input.
      endTick: Math.max(endTick, startTick + 1),
      channel: note.channel & 0x0f,
      midi: note.midi & 0x7f,
      vel: Math.max(1, Math.min(127, note.velocity)) & 0x7f,
      dropped: false,
    };
  });

  // Group by (channel, pitch) and make each group strictly monophonic.
  const groups = new Map();
  for (const rec of records) {
    const key = rec.channel * 128 + rec.midi;
    const group = groups.get(key);
    if (group) group.push(rec);
    else groups.set(key, [rec]);
  }

  for (const group of groups.values()) {
    // Sort by start tick; the index tiebreak keeps equal starts in
    // original score order on every JS engine.
    group.sort((a, b) => a.startTick - b.startTick || a.index - b.index);

    // Deduplicate exact same-start duplicates, keeping the longer note.
    const kept = [];
    for (const rec of group) {
      const prev = kept[kept.length - 1];
      if (prev && prev.startTick === rec.startTick) {
        if (rec.endTick > prev.endTick) {
          prev.dropped = true;
          kept[kept.length - 1] = rec;
        } else {
          rec.dropped = true;
        }
        continue;
      }
      kept.push(rec);
    }

    // Clamp overlaps: an earlier note must release before the next
    // same-pitch note begins, and never shorter than one tick. When the
    // clamp lands exactly on the next start tick, the event ordering
    // below (Note Off strictly before Note On at the same tick) still
    // keeps the active count at most one.
    for (let i = 0; i < kept.length - 1; i++) {
      const earlier = kept[i];
      const next = kept[i + 1];
      if (earlier.endTick > next.startTick) {
        earlier.endTick = Math.max(earlier.startTick + 1, next.startTick - 1);
      }
    }
  }

  // Note events, emitted in original score order so scores without
  // duplicates or overlaps serialize byte-identically to before.
  for (const rec of records) {
    if (rec.dropped) continue;
    // Note On: 0x90 | channel, midi, velocity
    events.push({ tick: rec.startTick, bytes: [0x90 | rec.channel, rec.midi, rec.vel] });
    // Note Off: 0x80 | channel, midi, 0
    events.push({ tick: rec.endTick, bytes: [0x80 | rec.channel, rec.midi, 0] });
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
 * Export Voronoi artwork as SVG with exact half-plane clipped polygon cells.
 * Each cell starts as the canvas bounding box and is clipped via Sutherland-Hodgman
 * against the perpendicular bisector of every other seed. Exact, deterministic, O(N^2).
 *
 * @param {{ labels: Int32Array, seeds: Array<{x,y}>, width: number, height: number }} vor
 * @param {Array<[number,number,number]>} cellColors - RGB per cell
 * @returns {string} SVG markup
 */
export function voronoiToSvg(vor, cellColors) {
  const { seeds, width, height } = vor;

  const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`);
  parts.push(`<rect width="${width}" height="${height}" fill="#1a1622"/>`);

  for (let i = 0; i < seeds.length; i++) {
    const c = cellColors[i] || [100, 100, 100];
    const hex = rgbToHex(c[0], c[1], c[2]);
    const polygon = voronoiCellPolygon(seeds, i, width, height);
    if (polygon.length < 3) continue;
    const points = polygon.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
    parts.push(`<polygon points="${points}" fill="${hex}" stroke="#1a1622" stroke-width="2" stroke-linejoin="round"/>`);
  }

  parts.push('</svg>');
  return parts.join('\n');
}

/**
 * Compute the exact Voronoi cell polygon for seed at index `idx` by clipping
 * the canvas bounding box against the perpendicular bisector of every other seed.
 * Uses Sutherland-Hodgman half-plane clipping. O(N) per cell, O(N^2) total.
 *
 * @param {Array<{x,y}>} seeds
 * @param {number} idx - index of the seed whose cell to compute
 * @param {number} width - canvas width
 * @param {number} height - canvas height
 * @returns {Array<{x,y}>} polygon vertices in order
 */
export function voronoiCellPolygon(seeds, idx, width, height) {
  // Start with the canvas bounding box as the initial polygon
  let polygon = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ];

  const si = seeds[idx];

  for (let j = 0; j < seeds.length; j++) {
    if (j === idx) continue;
    const sj = seeds[j];
    // Perpendicular bisector: points closer to si than sj satisfy:
    // (p - midpoint) . (sj - si) <= 0
    // Equivalently: p . (sj - si) <= (|sj|^2 - |si|^2) / 2
    const nx = sj.x - si.x;
    const ny = sj.y - si.y;
    const c = (sj.x * sj.x + sj.y * sj.y - si.x * si.x - si.y * si.y) / 2;
    // Half-plane: nx * x + ny * y <= c (keep side closer to si)
    polygon = clipPolygonHalfPlane(polygon, nx, ny, c);
    if (polygon.length === 0) break;
  }

  return polygon;
}

/**
 * Sutherland-Hodgman clip of a polygon against the half-plane nx*x + ny*y <= c.
 * @param {Array<{x,y}>} polygon
 * @param {number} nx - half-plane normal x
 * @param {number} ny - half-plane normal y
 * @param {number} c - half-plane constant
 * @returns {Array<{x,y}>} clipped polygon
 */
function clipPolygonHalfPlane(polygon, nx, ny, c) {
  const result = [];
  const n = polygon.length;
  if (n === 0) return result;

  const inside = (p) => nx * p.x + ny * p.y <= c + 1e-10;
  const intersect = (p1, p2) => {
    const d1 = nx * p1.x + ny * p1.y - c;
    const d2 = nx * p2.x + ny * p2.y - c;
    const t = d1 / (d1 - d2);
    return {
      x: p1.x + t * (p2.x - p1.x),
      y: p1.y + t * (p2.y - p1.y),
    };
  };

  for (let i = 0; i < n; i++) {
    const curr = polygon[i];
    const next = polygon[(i + 1) % n];
    const currIn = inside(curr);
    const nextIn = inside(next);

    if (currIn) {
      result.push(curr);
      if (!nextIn) {
        result.push(intersect(curr, next));
      }
    } else if (nextIn) {
      result.push(intersect(curr, next));
    }
  }

  return result;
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
// Gallery Poster SVG Export (1200x1600 framed poster)
// ---------------------------------------------------------------------------

/**
 * Escape a string for safe inclusion in SVG/XML text content and attributes.
 * Escapes &, <, >, ", and ' to prevent XSS and ensure valid XML.
 *
 * @param {string} str
 * @returns {string}
 */
export function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Build an exhibition-grade 1200x1600 framed gallery poster SVG.
 * The top 1200x1200 area frames the exact Sutherland-Hodgman Voronoi
 * artwork (scaled to fit with a matte border). The bottom 1200x400
 * colophon strip lists palette, engine, polygon count, scale, root,
 * tempo, fugal mode, answer interval, seed, and fingerprint.
 * 100% self-contained vector: no external fonts, no raster images.
 * All text is XML-escaped.
 *
 * @param {{ seeds: Array<{x,y}>, width: number, height: number }} vor
 * @param {Array<[number,number,number]>} cellColors - RGB per cell
 * @param {object} colophon
 * @param {string} colophon.paletteName
 * @param {string} colophon.engineName
 * @param {number} colophon.polygonCount
 * @param {string} colophon.scaleName
 * @param {number} colophon.rootMidi
 * @param {number} colophon.tempo
 * @param {boolean} colophon.fugalMode
 * @param {string} colophon.answerInterval
 * @param {number} colophon.seed
 * @param {string} colophon.fingerprint
 * @returns {string} SVG markup (1200x1600)
 */
export function galleryPosterSvg(vor, cellColors, colophon) {
  const POSTER_W = 1200;
  const POSTER_H = 1600;
  const ART_SIZE = 1200;
  const FRAME = 40;          // outer frame thickness
  const MATTE = 24;          // matte border between frame and art
  const COLOPHON_H = POSTER_H - ART_SIZE; // 400

  const frameColor = '#1a1622';
  const matteColor = '#2d2540';
  const colophonBg = '#12101a';
  const textPrimary = '#f0ecf7';
  const textDim = '#b0a8c4';
  const goldAccent = '#e8b04b';

  const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${POSTER_W}" height="${POSTER_H}" viewBox="0 0 ${POSTER_W} ${POSTER_H}">`);

  // --- Background ---
  parts.push(`<rect width="${POSTER_W}" height="${POSTER_H}" fill="${colophonBg}"/>`);

  // --- Artwork area (top 1200x1200) ---
  // Outer frame
  parts.push(`<rect x="0" y="0" width="${ART_SIZE}" height="${ART_SIZE}" fill="${frameColor}"/>`);
  // Matte
  parts.push(`<rect x="${FRAME}" y="${FRAME}" width="${ART_SIZE - 2 * FRAME}" height="${ART_SIZE - 2 * FRAME}" fill="${matteColor}"/>`);

  // Inner art region
  const artX = FRAME + MATTE;
  const artY = FRAME + MATTE;
  const artW = ART_SIZE - 2 * (FRAME + MATTE);
  const artH = artW; // square

  // Scale Voronoi cells from source dimensions to the art region
  const srcW = vor.width;
  const srcH = vor.height;
  const scaleX = artW / srcW;
  const scaleY = artH / srcH;

  // Clip path to keep polygons inside the art region
  parts.push(`<defs><clipPath id="art-clip"><rect x="${artX}" y="${artY}" width="${artW}" height="${artH}"/></clipPath></defs>`);
  parts.push(`<g clip-path="url(#art-clip)">`);
  // Art background
  parts.push(`<rect x="${artX}" y="${artY}" width="${artW}" height="${artH}" fill="#1a1622"/>`);

  for (let i = 0; i < vor.seeds.length; i++) {
    const c = cellColors[i] || [100, 100, 100];
    const hex = rgbToHex(c[0], c[1], c[2]);
    const polygon = voronoiCellPolygon(vor.seeds, i, srcW, srcH);
    if (polygon.length < 3) continue;
    const points = polygon
      .map((p) => `${(artX + p.x * scaleX).toFixed(2)},${(artY + p.y * scaleY).toFixed(2)}`)
      .join(' ');
    parts.push(`<polygon points="${points}" fill="${hex}" stroke="#1a1622" stroke-width="3" stroke-linejoin="round"/>`);
  }
  parts.push('</g>');

  // Inner frame line around art
  parts.push(`<rect x="${artX}" y="${artY}" width="${artW}" height="${artH}" fill="none" stroke="${goldAccent}" stroke-width="2"/>`);

  // --- Colophon strip (bottom 400px) ---
  const colY = ART_SIZE;
  parts.push(`<rect x="0" y="${colY}" width="${POSTER_W}" height="${COLOPHON_H}" fill="${colophonBg}"/>`);
  // Gold divider line
  parts.push(`<line x1="${FRAME}" y1="${colY}" x2="${POSTER_W - FRAME}" y2="${colY}" stroke="${goldAccent}" stroke-width="2"/>`);

  const cx = POSTER_W / 2;
  const leftX = FRAME + 20;
  let ty = colY + 50;

  // Title
  parts.push(`<text x="${cx}" y="${ty}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="42" font-weight="bold" fill="${goldAccent}" letter-spacing="4">ChromaFugue</text>`);
  ty += 20;
  parts.push(`<text x="${cx}" y="${ty}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="16" fill="${textDim}" letter-spacing="6">GALLERY POSTER</text>`);
  ty += 50;

  // Colophon entries (two columns)
  const colW = (POSTER_W - 2 * leftX) / 2;
  const lineH = 34;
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
    const [label, value] = entries[i];
    parts.push(`<text x="${ex}" y="${ey}" font-family="'SFMono-Regular', Consolas, monospace" font-size="15" fill="${textDim}">${escapeXml(label)}</text>`);
    parts.push(`<text x="${ex + 130}" y="${ey}" font-family="'SFMono-Regular', Consolas, monospace" font-size="15" font-weight="bold" fill="${textPrimary}">${escapeXml(value)}</text>`);
  }

  // Footer line
  const footerY = POSTER_H - 24;
  parts.push(`<text x="${cx}" y="${footerY}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="13" fill="${textDim}" letter-spacing="2">InnovArt 2027 | Generative Art Sonifier | Zero Backend</text>`);

  parts.push('</svg>');
  return parts.join('\n');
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

/**
 * Serialize a composition object to a JSON string that is safe to embed in an
 * HTML script block: every less-than sign is escaped as \u003c and every
 * greater-than sign as \u003e. The output is still valid JSON, and JSON.parse
 * round-trips back to the original object because \u003c and \u003e are
 * standard JSON string escapes. Escaping happens at serialization time (not
 * inside buildCompositionJson, which returns a live object) so parsed values
 * are unchanged.
 *
 * @param {object} composition - object returned by buildCompositionJson
 * @returns {string} safe, valid JSON text
 */
export function stringifyCompositionJson(composition) {
  return JSON.stringify(composition, null, 2)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e');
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
