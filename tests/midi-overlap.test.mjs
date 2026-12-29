/**
 * ChromaFugue MIDI stuck-note regression tests.
 *
 * The parser below is an independent binary MIDI reader: it shares no
 * code with buildMidi() in src/engine/export.js. It walks the raw event
 * stream of every exported file and asserts, per (channel, pitch):
 *   - the sounding note count never exceeds 1 at any instant,
 *   - every Note On has a matching Note Off (zero unclosed notes),
 *   - every Note Off matches a Note On (zero unmatched offs),
 *   - zero overlapping same-channel same-pitch note pairs.
 *
 * Coverage: all 6 presets in BOTH fugal and parallel modes, at the
 * preset default seed plus seeds 62 and 158 (36 exported files), plus
 * synthetic edge cases for the serialization-boundary dedup/clamp rules.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS } from '../src/engine/presets.js';
import { generateArtwork } from '../src/engine/generators.js';
import { sonify } from '../src/engine/sonifier.js';
import { buildMidi } from '../src/engine/export.js';

// ---------------------------------------------------------------------------
// Independent binary MIDI parser (no shared code with the exporter)
// ---------------------------------------------------------------------------

function readU32(bytes, pos) {
  return (bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3];
}

function readVLQ(bytes, pos) {
  let value = 0;
  let b;
  do {
    if (pos >= bytes.length) throw new Error('truncated VLQ');
    b = bytes[pos++];
    value = (value << 7) | (b & 0x7f);
  } while (b & 0x80);
  return { value, pos };
}

/**
 * Parse a Type-0 MIDI file into a flat list of note events in file order.
 * @param {Uint8Array} bytes
 * @returns {Array<{tick:number, type:'on'|'off', channel:number, midi:number, velocity:number}>}
 */
function parseMidiEvents(bytes) {
  if (bytes.length < 14) throw new Error('file too short for MThd');
  if (bytes[0] !== 0x4d || bytes[1] !== 0x54 || bytes[2] !== 0x68 || bytes[3] !== 0x64) {
    throw new Error('missing MThd header');
  }
  const headerLen = readU32(bytes, 4);
  let pos = 8 + headerLen;
  if (pos + 8 > bytes.length) throw new Error('missing MTrk chunk');
  if (bytes[pos] !== 0x4d || bytes[pos + 1] !== 0x54 || bytes[pos + 2] !== 0x72 || bytes[pos + 3] !== 0x6b) {
    throw new Error('missing MTrk chunk');
  }
  const trackLen = readU32(bytes, pos + 4);
  pos += 8;
  const end = pos + trackLen;
  if (end > bytes.length) throw new Error('MTrk length exceeds file size');

  const events = [];
  let tick = 0;
  let runningStatus = 0;
  while (pos < end) {
    const delta = readVLQ(bytes, pos);
    pos = delta.pos;
    tick += delta.value;

    let status = bytes[pos];
    if (status < 0x80) {
      if (!runningStatus) throw new Error('data byte without running status');
      status = runningStatus;
    } else {
      pos++;
      if (status < 0xf0) runningStatus = status;
    }

    if (status === 0xff) {
      // Meta event: FF type VLQ-len data
      const type = bytes[pos++];
      const len = readVLQ(bytes, pos);
      pos = len.pos + len.value;
      if (type === 0x2f) break; // end of track
      continue;
    }
    if (status === 0xf0 || status === 0xf7) {
      // SysEx: F0/F7 VLQ-len data
      const len = readVLQ(bytes, pos);
      pos = len.pos + len.value;
      continue;
    }

    const hi = status & 0xf0;
    const channel = status & 0x0f;
    let data1 = 0;
    let data2 = 0;
    if (hi === 0x80 || hi === 0x90 || hi === 0xa0 || hi === 0xb0 || hi === 0xe0) {
      data1 = bytes[pos];
      data2 = bytes[pos + 1];
      pos += 2;
    } else if (hi === 0xc0 || hi === 0xd0) {
      data1 = bytes[pos];
      pos += 1;
    } else {
      throw new Error(`unsupported status byte 0x${status.toString(16)}`);
    }

    if (hi === 0x90 && data2 > 0) {
      events.push({ tick, type: 'on', channel, midi: data1, velocity: data2 });
    } else if (hi === 0x80 || (hi === 0x90 && data2 === 0)) {
      // 0x80 Note Off, or Note On with velocity 0 (standard Note Off)
      events.push({ tick, type: 'off', channel, midi: data1, velocity: 0 });
    }
  }
  return events;
}

/**
 * Walk a parsed event stream and verify monophonic per-(channel, pitch)
 * playback with fully matched note pairs.
 * @returns {{maxActive:number, unmatchedOffs:number, unclosed:number, overlaps:number, noteCount:number}}
 */
function analyzeNoteStream(events) {
  const openOns = new Map(); // key -> FIFO queue of unmatched Note On ticks
  const paired = new Map(); // key -> [{start, end}]
  let maxActive = 0;
  let unmatchedOffs = 0;

  for (const ev of events) {
    const key = ev.channel * 128 + ev.midi;
    if (ev.type === 'on') {
      const q = openOns.get(key) || [];
      q.push(ev.tick);
      openOns.set(key, q);
      if (q.length > maxActive) maxActive = q.length;
    } else {
      const q = openOns.get(key) || [];
      if (q.length === 0) {
        unmatchedOffs++;
      } else {
        const start = q.shift();
        const arr = paired.get(key) || [];
        arr.push({ start, end: ev.tick });
        paired.set(key, arr);
      }
    }
  }

  let unclosed = 0;
  for (const q of openOns.values()) unclosed += q.length;

  let overlaps = 0;
  let noteCount = 0;
  for (const arr of paired.values()) {
    noteCount += arr.length;
    arr.sort((a, b) => a.start - b.start || a.end - b.end);
    for (let i = 0; i + 1 < arr.length; i++) {
      if (arr[i].end > arr[i + 1].start) overlaps++;
    }
  }

  return { maxActive, unmatchedOffs, unclosed, overlaps, noteCount };
}

// ---------------------------------------------------------------------------
// Preset score construction (mirrors the app pipeline)
// ---------------------------------------------------------------------------

const artCache = new Map();

function presetArtwork(preset, seed) {
  const key = `${preset.id}:${seed}`;
  if (!artCache.has(key)) {
    const isRD = preset.engine === 'reaction-diffusion';
    const w = isRD ? 240 : 480;
    const h = isRD ? 240 : 480;
    const art = generateArtwork(
      preset.engine,
      { ...preset.engineParams, seed, width: w, height: h },
      preset.renderOptions
    );
    artCache.set(key, art);
  }
  return artCache.get(key);
}

function presetScore(preset, seed, fugalMode) {
  const art = presetArtwork(preset, seed);
  const { score } = sonify(art.pixels, art.width, art.height, {
    beats: preset.beats,
    scanMode: preset.scanMode,
    scaleName: preset.scaleName,
    rootMidi: preset.rootMidi,
    tempo: preset.tempo,
    seed,
    fugalMode,
  });
  return score;
}

function assertCleanMiddleware(label, notes, tempo) {
  const snapshot = JSON.stringify(notes);
  const midi = buildMidi(notes, { tempo });
  // The canonical score must never be mutated by MIDI export.
  assert.equal(JSON.stringify(notes), snapshot, `${label}: buildMidi mutated the input notes`);
  const events = parseMidiEvents(midi);
  const report = analyzeNoteStream(events);
  assert.equal(report.maxActive, 1, `${label}: more than one sounding note on a (channel, pitch)`);
  assert.equal(report.unmatchedOffs, 0, `${label}: Note Off without a matching Note On`);
  assert.equal(report.unclosed, 0, `${label}: Note On without a matching Note Off`);
  assert.equal(report.overlaps, 0, `${label}: overlapping same-channel same-pitch pair`);
  return { midi, events, report };
}

// ---------------------------------------------------------------------------
// Parser self-validation
// ---------------------------------------------------------------------------

test('midi-overlap: independent parser reads a single known note exactly', () => {
  const midi = buildMidi([
    { midi: 64, velocity: 100, startBeat: 1, durationBeats: 2, channel: 3 },
  ], { tempo: 120 });
  const events = parseMidiEvents(midi);
  const ons = events.filter((e) => e.type === 'on');
  const offs = events.filter((e) => e.type === 'off');
  assert.equal(ons.length, 1);
  assert.equal(offs.length, 1);
  assert.deepEqual(ons[0], { tick: 480, type: 'on', channel: 3, midi: 64, velocity: 100 });
  assert.deepEqual(offs[0], { tick: 1440, type: 'off', channel: 3, midi: 64, velocity: 0 });
});

test('midi-overlap: independent parser rejects malformed input', () => {
  assert.throws(() => parseMidiEvents(new Uint8Array([1, 2, 3])));
  assert.throws(() => parseMidiEvents(new Uint8Array(14)));
});

// ---------------------------------------------------------------------------
// Preset matrix: 6 presets x 2 modes x 3 seeds (default, 62, 158)
// ---------------------------------------------------------------------------

for (const preset of PRESETS) {
  for (const fugalMode of [true, false]) {
    const mode = fugalMode ? 'fugal' : 'parallel';
    test(`midi-overlap: ${preset.id} ${mode} export has zero stuck or overlapping notes (default seed, 62, 158)`, () => {
      const seeds = [preset.engineParams.seed, 62, 158];
      for (const seed of seeds) {
        const label = `${preset.id} ${mode} seed=${seed}`;
        const score = presetScore(preset, seed, fugalMode);
        assert.ok(score.notes.length > 0, `${label}: score produced no notes`);
        const { report } = assertCleanMiddleware(label, score.notes, preset.tempo);
        assert.ok(report.noteCount > 0, `${label}: MIDI contained no notes`);
      }
    });
  }
}

// ---------------------------------------------------------------------------
// Serialization-boundary edge cases
// ---------------------------------------------------------------------------

test('midi-overlap: exact same-start duplicates are deduplicated keeping the longer note', () => {
  const notes = [
    { midi: 60, velocity: 100, startBeat: 0, durationBeats: 1, channel: 0 },
    { midi: 60, velocity: 90, startBeat: 0, durationBeats: 2, channel: 0 },
  ];
  const { events, report } = assertCleanMiddleware('dedup-longer', notes, 120);
  assert.equal(report.noteCount, 1, 'duplicate pair collapses to one note');
  const offs = events.filter((e) => e.type === 'off');
  assert.equal(offs.length, 1);
  assert.equal(offs[0].tick, 960, 'kept note keeps the longer 2-beat duration');
});

test('midi-overlap: identical duplicates collapse to a single note', () => {
  const notes = [
    { midi: 72, velocity: 80, startBeat: 14, durationBeats: 2, channel: 1 },
    { midi: 72, velocity: 80, startBeat: 14, durationBeats: 2, channel: 1 },
  ];
  const { report } = assertCleanMiddleware('dedup-identical', notes, 120);
  assert.equal(report.noteCount, 1);
});

test('midi-overlap: an earlier note overlapping a later same-pitch note is clamped', () => {
  // 3.5-beat bass note at beat 0 followed by a 1-beat note at beat 1.
  const notes = [
    { midi: 32, velocity: 100, startBeat: 0, durationBeats: 3.5, channel: 0 },
    { midi: 32, velocity: 100, startBeat: 1, durationBeats: 1, channel: 0 },
  ];
  const { events, report } = assertCleanMiddleware('clamp-overlap', notes, 120);
  assert.equal(report.noteCount, 2);
  const offs = events.filter((e) => e.type === 'off');
  assert.equal(offs[0].tick, 479, 'earlier note releases one tick before the next begins');
  assert.equal(offs[1].tick, 960, 'later note keeps its full duration');
});

test('midi-overlap: clamp never shortens a note below one tick and orders off before on', () => {
  // Earlier note is 1 tick long; the next same-pitch note starts 1 tick later.
  const notes = [
    { midi: 40, velocity: 100, startBeat: 0, durationBeats: 1 / 480, channel: 0 },
    { midi: 40, velocity: 100, startBeat: 1 / 480, durationBeats: 1, channel: 0 },
  ];
  const { events, report } = assertCleanMiddleware('clamp-min-tick', notes, 120);
  assert.equal(report.noteCount, 2);
  // At tick 1 the Note Off must appear strictly before the Note On.
  const atTick1 = events.filter((e) => e.tick === 1);
  assert.equal(atTick1.length, 2);
  assert.equal(atTick1[0].type, 'off', 'Note Off is serialized before Note On at the same tick');
  assert.equal(atTick1[1].type, 'on');
});

test('midi-overlap: chained overlaps are fully resolved', () => {
  const notes = [
    { midi: 50, velocity: 100, startBeat: 0, durationBeats: 4, channel: 2 },
    { midi: 50, velocity: 100, startBeat: 1, durationBeats: 1, channel: 2 },
    { midi: 50, velocity: 100, startBeat: 1.5, durationBeats: 1.5, channel: 2 },
  ];
  const { report } = assertCleanMiddleware('chained-overlaps', notes, 120);
  assert.equal(report.noteCount, 3);
});

test('midi-overlap: zero-duration notes still get a Note Off after the Note On', () => {
  const notes = [
    { midi: 60, velocity: 100, startBeat: 2, durationBeats: 0, channel: 0 },
  ];
  const { events, report } = assertCleanMiddleware('zero-duration', notes, 120);
  assert.equal(report.noteCount, 1);
  const on = events.find((e) => e.type === 'on');
  const off = events.find((e) => e.type === 'off');
  assert.ok(off.tick > on.tick, 'Note Off lands strictly after the Note On');
});

test('midi-overlap: different pitches on one channel keep their full timing', () => {
  const notes = [
    { midi: 60, velocity: 100, startBeat: 0, durationBeats: 4, channel: 0 },
    { midi: 67, velocity: 100, startBeat: 1, durationBeats: 2, channel: 0 },
  ];
  const { events, report } = assertCleanMiddleware('distinct-pitches', notes, 120);
  assert.equal(report.noteCount, 2);
  const offs = events.filter((e) => e.type === 'off').map((e) => e.tick).sort((a, b) => a - b);
  assert.deepEqual(offs, [1440, 1920], 'no clamping across different pitches');
});

test('midi-overlap: the same pitch on different channels keeps its full timing', () => {
  const notes = [
    { midi: 60, velocity: 100, startBeat: 0, durationBeats: 4, channel: 0 },
    { midi: 60, velocity: 100, startBeat: 1, durationBeats: 2, channel: 1 },
  ];
  const { events, report } = assertCleanMiddleware('distinct-channels', notes, 120);
  assert.equal(report.noteCount, 2);
  const offs = events.filter((e) => e.type === 'off').map((e) => e.tick).sort((a, b) => a - b);
  assert.deepEqual(offs, [1440, 1920], 'no clamping across different channels');
});

test('midi-overlap: clean scores serialize with untouched timing', () => {
  const notes = [
    { midi: 60, velocity: 100, startBeat: 0, durationBeats: 1, channel: 0 },
    { midi: 64, velocity: 90, startBeat: 2, durationBeats: 0.5, channel: 1 },
    { midi: 67, velocity: 80, startBeat: 4, durationBeats: 2, channel: 2 },
  ];
  const { events, report } = assertCleanMiddleware('clean-passthrough', notes, 120);
  assert.equal(report.noteCount, 3);
  const ons = events.filter((e) => e.type === 'on').map((e) => e.tick);
  const offs = events.filter((e) => e.type === 'off').map((e) => e.tick);
  assert.deepEqual(ons, [0, 960, 1920]);
  assert.deepEqual(offs, [480, 1200, 2880]);
});
