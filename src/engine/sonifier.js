/**
 * ChromaFugue Optical-to-Harmonic Polyphonic Synthesizer
 * Scans generated artwork to extract visual features and maps them
 * to a 4-voice polyphonic musical score quantized to musical scales.
 *
 * Two composition modes:
 *   - Fugal Imitation (default): staggered subject/answer exposition
 *     with diatonic fifth transposition and countersubject
 *   - Parallel Voices: simultaneous feature-driven voice mapping
 *
 * Voices: bass, pad, melody, bell
 * Scales: Pentatonic Major, Dorian, Lydian, Hirajoshi, Baroque Minor
 *
 * Pure computation module. Web Audio playback lives in app.js.
 */

import { createRng, clamp, lerp } from './prng.js';
import { luminance, rgbToHsl } from './generators.js';
import { samplePerfectIntervalTransitions } from './counterpoint.js';

// ---------------------------------------------------------------------------
// Musical scales (semitone offsets from root)
// ---------------------------------------------------------------------------

export const SCALES = {
  'Pentatonic Major': [0, 2, 4, 7, 9],
  'Dorian': [0, 2, 3, 5, 7, 9, 10],
  'Lydian': [0, 2, 4, 6, 7, 9, 11],
  'Hirajoshi': [0, 2, 3, 7, 8],
  'Baroque Minor': [0, 2, 3, 5, 7, 8, 11],
};

export const SCALE_NAMES = Object.keys(SCALES);

/** Voice definitions with MIDI range and role. */
export const VOICES = {
  bass: { minMidi: 28, maxMidi: 52, channel: 0, waveform: 'triangle' },
  pad: { minMidi: 48, maxMidi: 72, channel: 1, waveform: 'sine' },
  melody: { minMidi: 60, maxMidi: 84, channel: 2, waveform: 'triangle' },
  bell: { minMidi: 72, maxMidi: 96, channel: 3, waveform: 'fm' },
};

/** Consonance ratios relative to root (just intonation approximations). */
export const CONSONANCE_RATIOS = {
  unison: 1.0,
  octave: 2.0,
  fifth: 3.0 / 2.0,
  fourth: 4.0 / 3.0,
  majorThird: 5.0 / 4.0,
  minorThird: 6.0 / 5.0,
  majorSixth: 5.0 / 3.0,
  minorSixth: 8.0 / 5.0,
};

/**
 * Hard upper bound on sonification beats (P2-1 guard). Sits above every
 * valid value: built-in presets use 12 or 16 beats and share-hash links
 * clamp beats to 1..64. Non-finite, non-positive, or larger counts are
 * treated as zero beats so hostile direct calls terminate instantly
 * instead of looping forever.
 */
export const MAX_SONIFY_BEATS = 256;

// ---------------------------------------------------------------------------
// Feature extraction from pixels
// ---------------------------------------------------------------------------

/**
 * Shared by the pixel sampler and the playback overlay. Radial distances
 * run to the farthest corner. Horizontal bands start on whole pixel rows.
 * A sustained tail can outlast the last optical sample.
 */
export function scanBand(width, height, beats, scanMode, beat) {
  if (!Number.isInteger(beat) || beat < 0 || beat >= beats) return null;
  if (scanMode === 'radial') {
    const extent = Math.sqrt((width / 2) ** 2 + (height / 2) ** 2);
    return { start: (beat / beats) * extent, end: ((beat + 1) / beats) * extent, extent };
  }
  // Multiply first so a fractional row count cannot drop the last row.
  return { start: Math.floor(beat * height / beats), end: Math.floor((beat + 1) * height / beats), extent: height };
}

// Invert the sampler at an artwork pixel. The corner itself belongs to
// the last ring. Row boundaries must use the sampler's integer rounding.
export function beatAtPixel(width, height, beats, scanMode, x, y) {
  if (!Number.isInteger(beats) || beats < 1 || !Number.isFinite(x) || !Number.isFinite(y) ||
      x < 0 || y < 0 || x >= width || y >= height) return null;
  const distance = scanMode === 'radial' ? Math.hypot(x - width / 2, y - height / 2) : y;
  for (let beat = 0; beat < beats; beat++) {
    const band = scanBand(width, height, beats, scanMode, beat);
    if (distance < band.end || beat === beats - 1) return beat;
  }
  return null;
}

/**
 * Extract per-beat visual features from pixel data.
 * Scans either radially (from center) or along horizontal scanlines.
 *
 * @param {Uint8ClampedArray} pixels - RGBA pixel data
 * @param {number} width
 * @param {number} height
 * @param {object} options
 * @param {number} [options.beats=16] - number of beats to extract
 * @param {string} [options.scanMode='radial'] - 'radial' | 'scanline'
 * @returns {Array<{beat, luminance, contrast, symmetry, hue, saturation}>}
 */
export function extractFeatures(pixels, width, height, options = {}) {
  const { scanMode = 'radial' } = options;
  // P2-1 guard: sanitize the beat count before any loop uses it.
  let beats = options.beats === undefined ? 16 : options.beats;
  if (!Number.isFinite(beats) || beats <= 0 || beats > MAX_SONIFY_BEATS) beats = 0;
  const features = [];

  for (let beat = 0; beat < beats; beat++) {
    const { start, end } = scanBand(width, height, beats, scanMode, beat);
    const samples = scanMode === 'radial'
      ? sampleRing(pixels, width, height, width / 2, height / 2, start, end)
      : sampleRows(pixels, width, height, start, end);
    features.push(analyzeSamples(samples, beat));
  }

  // Compute symmetry: compare each beat with its mirror
  for (let i = 0; i < beats; i++) {
    const mirror = features[beats - 1 - i];
    const sym = 1 - Math.abs(features[i].luminance - mirror.luminance);
    features[i].symmetry = clamp(sym, 0, 1);
  }

  return features;
}

function sampleRing(pixels, width, height, cx, cy, r0, r1) {
  const samples = [];
  const steps = Math.max(8, Math.floor((r1 - r0) * 2));
  const angles = 32;
  for (let s = 0; s < steps; s++) {
    const r = lerp(r0, r1, s / steps);
    for (let a = 0; a < angles; a++) {
      const angle = (a / angles) * Math.PI * 2;
      const x = Math.round(cx + Math.cos(angle) * r);
      const y = Math.round(cy + Math.sin(angle) * r);
      if (x >= 0 && x < width && y >= 0 && y < height) {
        const o = (y * width + x) * 4;
        samples.push([pixels[o], pixels[o + 1], pixels[o + 2]]);
      }
    }
  }
  return samples;
}

function sampleRows(pixels, width, height, y0, y1) {
  const samples = [];
  const xStep = Math.max(1, Math.floor(width / 64));
  for (let y = y0; y < y1; y++) {
    for (let x = 0; x < width; x += xStep) {
      const o = (y * width + x) * 4;
      samples.push([pixels[o], pixels[o + 1], pixels[o + 2]]);
    }
  }
  return samples;
}

function analyzeSamples(samples, beat) {
  if (samples.length === 0) {
    return { beat, luminance: 0, contrast: 0, symmetry: 0, hue: 0, saturation: 0 };
  }
  let totalLum = 0;
  let totalHue = 0;
  let totalSat = 0;
  const lums = [];
  for (const [r, g, b] of samples) {
    const lum = luminance(r, g, b);
    totalLum += lum;
    lums.push(lum);
    const [h, s] = rgbToHsl(r, g, b);
    totalHue += h;
    totalSat += s;
  }
  const avgLum = totalLum / samples.length;
  // Contrast: stddev of luminance
  let variance = 0;
  for (const l of lums) {
    variance += (l - avgLum) * (l - avgLum);
  }
  const contrast = Math.sqrt(variance / samples.length);

  // Circular mean for hue
  let sinSum = 0, cosSum = 0;
  for (const [r, g, b] of samples) {
    const [h] = rgbToHsl(r, g, b);
    const rad = (h * Math.PI) / 180;
    sinSum += Math.sin(rad);
    cosSum += Math.cos(rad);
  }
  const avgHue = ((Math.atan2(sinSum, cosSum) * 180) / Math.PI + 360) % 360;

  return {
    beat,
    luminance: avgLum,
    contrast,
    symmetry: 0, // filled in later
    hue: avgHue,
    saturation: totalSat / samples.length,
  };
}

// ---------------------------------------------------------------------------
// Feature to note mapping
// ---------------------------------------------------------------------------

/**
 * Map a value in [0,1] to a scale degree, then to a MIDI note.
 * @param {number} value - [0,1]
 * @param {number[]} scale - semitone offsets
 * @param {number} rootMidi - root note MIDI number
 * @param {number} minMidi
 * @param {number} maxMidi
 * @returns {number} MIDI note number
 */
export function quantizeToScale(value, scale, rootMidi, minMidi, maxMidi) {
  const v = clamp(value, 0, 0.9999);

  // Find the lowest scale degree whose MIDI note is >= minMidi
  // and the highest scale degree whose MIDI note is <= maxMidi.
  // A "degree" d maps to: rootMidi + floor(d/n)*12 + scale[d%n] where n = scale.length.
  const n = scale.length;

  // Compute MIDI for a given degree
  const degreeToMidi = (d) => {
    const octave = Math.floor(d / n);
    const scaleIndex = ((d % n) + n) % n;
    return rootMidi + octave * 12 + scale[scaleIndex];
  };

  // Find min and max valid degrees by scanning outward from degree 0
  let minDegree = 0;
  let maxDegree = 0;

  // Scan downward to find lowest degree within range
  for (let d = 0; d > -256; d--) {
    if (degreeToMidi(d) >= minMidi) {
      minDegree = d;
    } else {
      break;
    }
  }
  // Scan upward to find highest degree within range
  for (let d = 0; d < 256; d++) {
    if (degreeToMidi(d) <= maxMidi) {
      maxDegree = d;
    } else {
      break;
    }
  }

  // If no valid degree found (range too narrow), return closest scale tone to minMidi
  if (maxDegree < minDegree) {
    // Find the scale tone closest to the midpoint of [minMidi, maxMidi]
    const target = (minMidi + maxMidi) / 2;
    let best = minMidi;
    let bestDist = Infinity;
    for (let d = -256; d < 256; d++) {
      const m = degreeToMidi(d);
      const dist = Math.abs(m - target);
      if (dist < bestDist && m >= minMidi && m <= maxMidi) {
        bestDist = dist;
        best = m;
      }
    }
    return best;
  }

  const totalDegrees = maxDegree - minDegree + 1;
  const degree = minDegree + Math.floor(v * totalDegrees);
  return degreeToMidi(degree);
}

/**
 * Check if a MIDI note belongs to a given scale (in any octave).
 * @param {number} midi
 * @param {number[]} scale - semitone offsets
 * @param {number} rootMidi
 * @returns {boolean}
 */
export function isNoteInScale(midi, scale, rootMidi) {
  const interval = ((midi - rootMidi) % 12 + 12) % 12;
  return scale.includes(interval);
}

/**
 * Transpose a MIDI note by a number of scale degrees (diatonic transposition).
 * From the tonic, +4 scale degrees in a 7-note scale (C-D-E-F-G) or +3 in a
 * 5-note scale lands an exact perfect fifth (7 semitones) up. Other scale
 * degrees move by their diatonic interval, so individual notes can span a
 * different number of semitones while staying in scale (a tonal answer).
 * The result is always a member of the given scale.
 *
 * @param {number} midi - source MIDI note
 * @param {number[]} scale - semitone offsets from root
 * @param {number} rootMidi - root note MIDI number
 * @param {number} degrees - scale degrees to transpose (positive = up)
 * @returns {number} transposed MIDI note, guaranteed in-scale
 */
export function transposeDiatonic(midi, scale, rootMidi, degrees) {
  const n = scale.length;
  const interval = midi - rootMidi;
  const octave = Math.floor(interval / 12);
  const semitoneInOctave = ((interval % 12) + 12) % 12;

  // Find the scale degree index for this semitone (nearest if not exact)
  let scaleIndex = 0;
  let bestDist = Infinity;
  for (let i = 0; i < n; i++) {
    const dist = Math.abs(scale[i] - semitoneInOctave);
    if (dist < bestDist) {
      bestDist = dist;
      scaleIndex = i;
    }
  }

  const currentDegree = octave * n + scaleIndex;
  const newDegree = currentDegree + degrees;
  const newOctave = Math.floor(newDegree / n);
  const newScaleIndex = ((newDegree % n) + n) % n;
  return rootMidi + newOctave * 12 + scale[newScaleIndex];
}

/**
 * Adjust a MIDI note by octaves until it fits within [minMidi, maxMidi].
 * Octave shifts preserve scale membership. All voice ranges span at least
 * one octave so this always converges.
 *
 * @param {number} midi
 * @param {number} minMidi
 * @param {number} maxMidi
 * @returns {number} MIDI note within range, same pitch class
 */
export function fitToVoiceRange(midi, minMidi, maxMidi) {
  // P2-2 guard: a non-finite pitch or range bound would spin the
  // octave-shift loops forever (Infinity never crosses a finite bound).
  // Bail out immediately with a finite fallback instead of looping.
  if (!Number.isFinite(midi) || !Number.isFinite(minMidi) || !Number.isFinite(maxMidi)) {
    return Number.isFinite(minMidi) && Number.isFinite(maxMidi)
      ? Math.round((minMidi + maxMidi) / 2)
      : 0;
  }
  let result = midi;
  while (result < minMidi) result += 12;
  while (result > maxMidi) result -= 12;
  return result;
}

/**
 * Generate a 4-voice polyphonic score from visual features.
 *
 * @param {Array} features - output of extractFeatures
 * @param {object} options
 * @param {string} [options.scaleName='Pentatonic Major']
 * @param {number} [options.rootMidi=60] - middle C
 * @param {number} [options.tempo=120] - BPM
 * @param {number} [options.seed=1]
 * @returns {{ notes: Array<NoteEvent>, tempo, scaleName, rootMidi, beats }}
 *
 * NoteEvent: { voice, midi, velocity, startBeat, durationBeats, channel }
 */
export function composeScore(features, options = {}) {
  const {
    scaleName = 'Pentatonic Major',
    rootMidi = 60,
    tempo = 120,
    seed = 1,
  } = options;

  const scale = SCALES[scaleName] || SCALES['Pentatonic Major'];
  const rng = createRng(seed);
  const notes = [];
  const beats = features.length;

  for (let i = 0; i < features.length; i++) {
    const f = features[i];

    // Bass: low luminance -> low notes, plays on strong beats
    if (i % 4 === 0 || f.luminance > 0.6) {
      const bassMidi = quantizeToScale(
        1 - f.luminance, // darker = lower
        scale,
        rootMidi - 24,
        VOICES.bass.minMidi,
        VOICES.bass.maxMidi
      );
      notes.push({
        voice: 'bass',
        midi: bassMidi,
        velocity: Math.round(clamp(0.4 + f.contrast * 2, 0.3, 1) * 127),
        startBeat: i,
        durationBeats: i % 4 === 0 ? 3.5 : 1,
        channel: VOICES.bass.channel,
      });
    }

    // Pad: sustained chord tones from hue and symmetry
    if (i % 2 === 0) {
      const padMidi = quantizeToScale(
        f.symmetry * 0.7 + f.saturation * 0.3,
        scale,
        rootMidi - 12,
        VOICES.pad.minMidi,
        VOICES.pad.maxMidi
      );
      notes.push({
        voice: 'pad',
        midi: padMidi,
        velocity: Math.round(clamp(0.3 + f.luminance * 0.5, 0.2, 0.8) * 127),
        startBeat: i,
        durationBeats: 2,
        channel: VOICES.pad.channel,
      });
      // Add a fifth above for harmony on high-symmetry beats
      if (f.symmetry > 0.7) {
        const fifthMidi = quantizeToScale(
          f.symmetry * 0.7 + f.saturation * 0.3 + 0.15,
          scale,
          rootMidi - 12,
          VOICES.pad.minMidi,
          VOICES.pad.maxMidi
        );
        notes.push({
          voice: 'pad',
          midi: fifthMidi,
          velocity: Math.round(clamp(0.25 + f.luminance * 0.4, 0.15, 0.7) * 127),
          startBeat: i,
          durationBeats: 2,
          channel: VOICES.pad.channel,
        });
      }
    }

    // Melody: contrast and hue drive the melodic contour
    if (f.contrast > 0.05 || i % 2 === 1) {
      const melodicValue = (f.hue / 360) * 0.6 + f.contrast * 2 * 0.4;
      const melodyMidi = quantizeToScale(
        melodicValue,
        scale,
        rootMidi,
        VOICES.melody.minMidi,
        VOICES.melody.maxMidi
      );
      notes.push({
        voice: 'melody',
        midi: melodyMidi,
        velocity: Math.round(clamp(0.5 + f.contrast * 3, 0.3, 1) * 127),
        startBeat: i,
        durationBeats: rng.chance(0.3) ? 0.5 : 1,
        channel: VOICES.melody.channel,
      });
    }

    // Bell: high luminance + high symmetry triggers bell accents
    if (f.luminance > 0.5 && f.symmetry > 0.6 && rng.chance(0.4)) {
      const bellMidi = quantizeToScale(
        f.luminance * 0.5 + f.symmetry * 0.5,
        scale,
        rootMidi + 12,
        VOICES.bell.minMidi,
        VOICES.bell.maxMidi
      );
      notes.push({
        voice: 'bell',
        midi: bellMidi,
        velocity: Math.round(clamp(0.3 + f.luminance * 0.5, 0.2, 0.9) * 127),
        startBeat: i,
        durationBeats: 2,
        channel: VOICES.bell.channel,
      });
    }
  }

  // Sort by startBeat then voice
  notes.sort((a, b) => a.startBeat - b.startBeat || a.channel - b.channel);

  return { notes, tempo, scaleName, rootMidi, beats };
}

// ---------------------------------------------------------------------------
// Fugal imitative counterpoint
// ---------------------------------------------------------------------------

/**
 * Deterministic rule-based parallel-perfect avoidance.
 *
 * Scans the composed score on the shared integer beat grid (via
 * samplePerfectIntervalTransitions from counterpoint.js) and, whenever a
 * parallel perfect fifth or octave is found, nudges the adjustable voice's
 * note at the destination beat by one scale degree (trying upward first,
 * then downward, then wider intervals) until the parallel is broken.
 *
 * Only the generative voices are adjustable: the melody countersubject
 * (startBeat >= subjectLength) and the pad free-counterpoint section
 * (startBeat >= entries.pad + subjectLength). The subject, the tonal
 * answer, and the octave-displaced entries are never altered, so the
 * tonic answer stays at an exact perfect fifth and all staggered entries
 * remain intact. Every adjustment uses transposeDiatonic, so all notes
 * stay strictly in scale and within their voice range.
 *
 * The scan-and-nudge loop repeats until no parallel perfects remain or a
 * deterministic iteration cap is reached. Same input always produces the
 * same output.
 *
 * @param {Array} notes - note events (mutated in place)
 * @param {number[]} scale - semitone offsets from root
 * @param {number} rootMidi - root note MIDI number
 * @param {number} subjectLength - length of the fugal subject in beats
 * @param {{melody: number, pad: number, bass: number, bell: number}} entries - voice entry beats
 */
function avoidParallelPerfects(notes, scale, rootMidi, subjectLength, entries) {
  const MAX_ITERATIONS = 64;
  const padFreeStart = entries.pad + subjectLength;

  for (let iter = 0; iter < MAX_ITERATIONS; iter++) {
    const transitions = samplePerfectIntervalTransitions(notes);

    // Find the first parallel perfect in deterministic scan order.
    let found = null;
    for (const t of transitions) {
      for (const p of t.pairs) {
        if (p.isParallelPerfect) {
          found = { fromBeat: t.fromBeat, toBeat: t.toBeat, pair: p };
          break;
        }
      }
      if (found) break;
    }
    if (!found) return; // Score is clean.

    const sampleTime = found.toBeat + 0.001;

    // Pick the note to adjust: prefer the melody countersubject note
    // sounding at the destination beat, then the pad free-counterpoint
    // note. Subject, answer, and octave-displaced entries are untouchable.
    let target = null;
    for (const n of notes) {
      if (n.voice !== 'melody') continue;
      if (n.startBeat < subjectLength) continue;
      if (n.startBeat <= sampleTime && sampleTime < n.startBeat + n.durationBeats) {
        target = n;
        break;
      }
    }
    if (!target) {
      for (const n of notes) {
        if (n.voice !== 'pad') continue;
        if (n.startBeat < padFreeStart) continue;
        if (n.startBeat <= sampleTime && sampleTime < n.startBeat + n.durationBeats) {
          target = n;
          break;
        }
      }
    }
    if (!target) return; // No adjustable note; leave the score as-is.

    const range = target.voice === 'melody' ? VOICES.melody : VOICES.pad;
    const originalMidi = target.midi;
    const offsets = [1, -1, 2, -2, 3, -3, 4, -4];
    let resolved = false;

    for (const offset of offsets) {
      const candidate = transposeDiatonic(originalMidi, scale, rootMidi, offset);
      if (candidate === originalMidi) continue;
      if (candidate < range.minMidi || candidate > range.maxMidi) continue;

      target.midi = candidate;

      // Verify this specific parallel is broken.
      const recheck = samplePerfectIntervalTransitions(notes);
      const stillThere = recheck.some(
        (t) =>
          t.fromBeat === found.fromBeat &&
          t.pairs.some(
            (p) =>
              p.isParallelPerfect &&
              p.voiceA === found.pair.voiceA &&
              p.voiceB === found.pair.voiceB
          )
      );
      if (!stillThere) {
        resolved = true;
        break;
      }
    }

    if (!resolved) {
      target.midi = originalMidi;
      return; // Cannot resolve without violating constraints; stop.
    }
  }
}

/**
 * Generate a 4-voice fugal exposition from visual features.
 *
 * Structure (16-beat default, 4/4 time):
 *   Voice 1 (melody): subject alone at beat 0, then countersubject
 *   Voice 2 (pad):    answer (subject up a perfect fifth, diatonic/tonal) at beat 2
 *   Voice 3 (bass):   subject octave-displaced at beat 4
 *   Voice 4 (bell):   answer octave-displaced at beat 6
 *
 * Each voice enters staggered by `entryStagger` beats, creating proper
 * imitative counterpoint with subject/answer alternation.
 *
 * @param {Array} features - output of extractFeatures
 * @param {object} options
 * @param {string} [options.scaleName='Pentatonic Major']
 * @param {number} [options.rootMidi=60]
 * @param {number} [options.tempo=120]
 * @param {number} [options.seed=1]
 * @returns {{ notes, tempo, scaleName, rootMidi, beats, fugal, fugue }}
 */
export function composeFugalScore(features, options = {}) {
  const {
    scaleName = 'Pentatonic Major',
    rootMidi = 60,
    tempo = 120,
    seed = 1,
  } = options;

  const scale = SCALES[scaleName] || SCALES['Pentatonic Major'];
  const rng = createRng(seed);
  const notes = [];
  const beats = features.length;

  // Fugue geometry: subject spans one bar (4 beats), voices enter every 2 beats
  const subjectLength = Math.min(4, beats);
  const entryStagger = 2;
  // Answer transposes up by scale degrees: +4 in 7-note scales, +3 in 5-note
  // scales. From the tonic this lands an exact perfect fifth (7 semitones);
  // other notes move by their diatonic interval (a tonal answer).
  const answerDegrees = scale.length === 5 ? 3 : 4;

  const entries = {
    melody: 0,
    pad: entryStagger,
    bass: entryStagger * 2,
    bell: entryStagger * 3,
  };

  // --- Build the subject from hue (60%) and contrast (40%) of the first four scan bands (beats 0..subjectLength-1) ---
  const subjectRaw = [];
  for (let i = 0; i < subjectLength; i++) {
    const f = features[i];
    const melodicValue = (f.hue / 360) * 0.6 + Math.min(f.contrast * 2, 1) * 0.4;
    const midi = quantizeToScale(melodicValue, scale, rootMidi, VOICES.melody.minMidi, VOICES.melody.maxMidi);
    subjectRaw.push(midi);
  }

  // Diatonic (tonal) answer: each subject note transposed up by answerDegrees
  // scale degrees, preserving scale membership. The tonic moves exactly 7
  // semitones; individual notes move by their diatonic interval.
  const answerRaw = subjectRaw.map((m) => transposeDiatonic(m, scale, rootMidi, answerDegrees));

  // --- Voice 1 (melody): subject at beat 0, then complementary countersubject ---
  for (let i = 0; i < subjectLength; i++) {
    const f = features[i];
    notes.push({
      voice: 'melody',
      midi: subjectRaw[i],
      velocity: Math.round(clamp(0.5 + f.contrast * 3, 0.3, 1) * 127),
      startBeat: entries.melody + i,
      durationBeats: 1,
      channel: VOICES.melody.channel,
    });
  }
  for (let i = subjectLength; i < beats; i++) {
    const f = features[i];
    // Countersubject: inverted contour provides complementary motion
    const melodicValue = 1 - ((f.hue / 360) * 0.6 + Math.min(f.contrast * 2, 1) * 0.4);
    const midi = quantizeToScale(melodicValue, scale, rootMidi, VOICES.melody.minMidi, VOICES.melody.maxMidi);
    notes.push({
      voice: 'melody',
      midi,
      velocity: Math.round(clamp(0.4 + f.contrast * 2, 0.3, 0.9) * 127),
      startBeat: i,
      durationBeats: rng.chance(0.3) ? 0.5 : 1,
      channel: VOICES.melody.channel,
    });
  }

  // --- Voice 2 (pad): answer at beat `entries.pad`, then free counterpoint ---
  for (let i = 0; i < subjectLength && entries.pad + i < beats; i++) {
    const fitted = fitToVoiceRange(answerRaw[i], VOICES.pad.minMidi, VOICES.pad.maxMidi);
    notes.push({
      voice: 'pad',
      midi: fitted,
      velocity: Math.round(clamp(0.35 + features[i].luminance * 0.4, 0.2, 0.8) * 127),
      startBeat: entries.pad + i,
      durationBeats: 1,
      channel: VOICES.pad.channel,
    });
  }
  for (let i = entries.pad + subjectLength; i < beats; i++) {
    const f = features[i];
    if (i % 2 === 0) {
      const padValue = f.symmetry * 0.7 + f.saturation * 0.3;
      const midi = quantizeToScale(padValue, scale, rootMidi - 12, VOICES.pad.minMidi, VOICES.pad.maxMidi);
      notes.push({
        voice: 'pad',
        midi,
        velocity: Math.round(clamp(0.3 + f.luminance * 0.5, 0.2, 0.8) * 127),
        startBeat: i,
        durationBeats: 2,
        channel: VOICES.pad.channel,
      });
    }
  }

  // --- Voice 3 (bass): subject octave-displaced at beat `entries.bass` ---
  for (let i = 0; i < subjectLength && entries.bass + i < beats; i++) {
    const fitted = fitToVoiceRange(subjectRaw[i] - 12, VOICES.bass.minMidi, VOICES.bass.maxMidi);
    notes.push({
      voice: 'bass',
      midi: fitted,
      velocity: Math.round(clamp(0.4 + features[i].contrast * 2, 0.3, 1) * 127),
      startBeat: entries.bass + i,
      durationBeats: 1,
      channel: VOICES.bass.channel,
    });
  }
  for (let i = entries.bass + subjectLength; i < beats; i++) {
    const f = features[i];
    if (i % 4 === 0 || f.luminance > 0.6) {
      const bassMidi = quantizeToScale(1 - f.luminance, scale, rootMidi - 24, VOICES.bass.minMidi, VOICES.bass.maxMidi);
      notes.push({
        voice: 'bass',
        midi: bassMidi,
        velocity: Math.round(clamp(0.4 + f.contrast * 2, 0.3, 1) * 127),
        startBeat: i,
        durationBeats: i % 4 === 0 ? 3.5 : 1,
        channel: VOICES.bass.channel,
      });
    }
  }

  // --- Voice 4 (bell): answer octave-displaced at beat `entries.bell` ---
  for (let i = 0; i < subjectLength && entries.bell + i < beats; i++) {
    const fitted = fitToVoiceRange(answerRaw[i] + 12, VOICES.bell.minMidi, VOICES.bell.maxMidi);
    notes.push({
      voice: 'bell',
      midi: fitted,
      velocity: Math.round(clamp(0.3 + features[i].luminance * 0.5, 0.2, 0.9) * 127),
      startBeat: entries.bell + i,
      durationBeats: 2,
      channel: VOICES.bell.channel,
    });
  }
  for (let i = entries.bell + subjectLength; i < beats; i++) {
    const f = features[i];
    if (f.luminance > 0.5 && f.symmetry > 0.6 && rng.chance(0.4)) {
      const bellMidi = quantizeToScale(f.luminance * 0.5 + f.symmetry * 0.5, scale, rootMidi + 12, VOICES.bell.minMidi, VOICES.bell.maxMidi);
      notes.push({
        voice: 'bell',
        midi: bellMidi,
        velocity: Math.round(clamp(0.3 + f.luminance * 0.5, 0.2, 0.9) * 127),
        startBeat: i,
        durationBeats: 2,
        channel: VOICES.bell.channel,
      });
    }
  }

  // Rule-based parallel-perfect avoidance: nudge generative countersubject
  // and free-counterpoint notes by scale degrees until no parallel perfect
  // fifths or octaves remain on the shared integer beat grid. The subject,
  // tonal answer, and octave-displaced entries are never altered.
  avoidParallelPerfects(notes, scale, rootMidi, subjectLength, entries);

  notes.sort((a, b) => a.startBeat - b.startBeat || a.channel - b.channel);

  return {
    notes,
    tempo,
    scaleName,
    rootMidi,
    beats,
    fugal: true,
    fugue: {
      subjectRaw,
      answerRaw,
      entries,
      subjectLength,
      answerDegrees,
      entryStagger,
    },
  };
}

// ---------------------------------------------------------------------------
// Consonance analysis
// ---------------------------------------------------------------------------

/**
 * Compute harmonic consonance ratio (%) of a score.
 * Measures what fraction of simultaneous note pairs form consonant intervals.
 * @param {Array} notes - note events
 * @returns {number} 0-100
 */
export function consonanceRatio(notes) {
  if (notes.length < 2) return 100;

  // Group notes by startBeat
  const byBeat = new Map();
  for (const n of notes) {
    const key = Math.floor(n.startBeat * 2) / 2; // half-beat resolution
    if (!byBeat.has(key)) byBeat.set(key, []);
    byBeat.get(key).push(n.midi);
  }

  let consonantPairs = 0;
  let totalPairs = 0;

  for (const midiNotes of byBeat.values()) {
    for (let i = 0; i < midiNotes.length; i++) {
      for (let j = i + 1; j < midiNotes.length; j++) {
        const interval = Math.abs(midiNotes[i] - midiNotes[j]) % 12;
        totalPairs++;
        // Consonant intervals: unison, minor/major third, fourth, fifth, minor/major sixth, octave
        if ([0, 3, 4, 5, 7, 8, 9].includes(interval)) {
          consonantPairs++;
        }
      }
    }
  }

  return totalPairs === 0 ? 100 : Math.round((consonantPairs / totalPairs) * 100);
}

/**
 * Full sonification pipeline: pixels -> features -> score.
 * Defaults to fugal imitative counterpoint; pass `fugalMode: false`
 * for parallel voice mapping.
 */
export function sonify(pixels, width, height, options = {}) {
  const features = extractFeatures(pixels, width, height, options);
  const score = options.fugalMode === false
    ? composeScore(features, options)
    : composeFugalScore(features, options);
  return { features, score };
}
