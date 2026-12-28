/**
 * ChromaFugue Shared Counterpoint Sampling
 * Single source of truth for perfect-interval motion detection on the
 * shared integer beat grid. Both the Counterpoint Audit (audit.js) and
 * the Voice Leading Inspector (voiceleading.js) consume the records
 * produced here, so the two panels always report identical
 * parallel-perfect findings for the same score.
 *
 * Grid: transitions b -> b+1 for integer b, sampled at b + 0.001.
 * A note sounds at beat t when startBeat <= t < startBeat + durationBeats.
 * Sampling on the integer grid (instead of at note boundaries) keeps
 * half-beat note boundaries from fragmenting a two-voice motion into
 * two single-voice transitions, which previously made the Counterpoint
 * Audit miss parallel octaves that the Voice Leading Inspector caught.
 *
 * Zero dependencies. Fully deterministic. No DOM access.
 */

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** SATB voice ids in low-to-high order for deterministic pair iteration. */
export const CP_VOICE_ORDER = ['bass', 'pad', 'melody', 'bell'];

/** All 6 unique voice pairs in deterministic order (lower voice first). */
export const CP_VOICE_PAIRS = [
  { a: 'bass',   b: 'pad' },
  { a: 'bass',   b: 'melody' },
  { a: 'bass',   b: 'bell' },
  { a: 'pad',    b: 'melody' },
  { a: 'pad',    b: 'bell' },
  { a: 'melody', b: 'bell' },
];

/** Motion type identifiers (species counterpoint taxonomy). */
export const MOTION_TYPES = {
  PARALLEL: 'parallel',
  SIMILAR: 'similar',
  CONTRARY: 'contrary',
  OBLIQUE: 'oblique',
  STATIC: 'static',
};

/** Perfect consonances (unison/octave, perfect fifth). */
const PERFECT_INTERVALS = new Set([0, 7]);

// ---------------------------------------------------------------------------
// Motion classification
// ---------------------------------------------------------------------------

/**
 * Classify the motion between two voices from one beat to the next.
 *
 * @param {number} a0 - voice A MIDI at beat t0
 * @param {number} a1 - voice A MIDI at beat t1
 * @param {number} b0 - voice B MIDI at beat t0
 * @param {number} b1 - voice B MIDI at beat t1
 * @returns {string} one of MOTION_TYPES values
 */
export function classifyMotion(a0, a1, b0, b1) {
  const dirA = Math.sign(a1 - a0);
  const dirB = Math.sign(b1 - b0);

  if (dirA === 0 && dirB === 0) return MOTION_TYPES.STATIC;
  if (dirA === 0 || dirB === 0) return MOTION_TYPES.OBLIQUE;
  if (dirA !== dirB) return MOTION_TYPES.CONTRARY;

  // Same direction: parallel if same interval size, else similar
  const intervalA = Math.abs(a1 - a0);
  const intervalB = Math.abs(b1 - b0);
  if (intervalA === intervalB) return MOTION_TYPES.PARALLEL;
  return MOTION_TYPES.SIMILAR;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Get the sounding MIDI note per voice at a given beat.
 * A note sounds at beat b if startBeat <= b < startBeat + durationBeats.
 * Returns the first (lowest) sounding note per voice.
 *
 * @param {Array} notes
 * @param {number} beat
 * @returns {Record<string, number>} voiceId -> MIDI note (only voices with sounding notes)
 */
export function soundingMidisAtBeat(notes, beat) {
  const result = {};
  for (const n of notes) {
    if (n.startBeat <= beat && beat < n.startBeat + n.durationBeats) {
      if (!result[n.voice] || n.midi < result[n.voice]) {
        result[n.voice] = n.midi;
      }
    }
  }
  return result;
}

/**
 * Compute the harmonic interval class between two MIDI notes.
 * @param {number} lower
 * @param {number} higher
 * @returns {number} semitones mod 12
 */
export function intervalClass(lower, higher) {
  return Math.abs(higher - lower) % 12;
}

/**
 * Derive the beat-grid length from a note set: the smallest integer
 * number of beats that covers every note end.
 * @param {Array} notes
 * @returns {number} total beats (>= 1)
 */
function deriveTotalBeats(notes) {
  let maxEnd = 1;
  for (const n of notes) {
    const end = Math.ceil(n.startBeat + n.durationBeats);
    if (end > maxEnd) maxEnd = end;
  }
  return maxEnd;
}

// ---------------------------------------------------------------------------
// Shared perfect-interval sampling
// ---------------------------------------------------------------------------

/**
 * Sample the sounding texture on the shared integer beat grid and detect
 * perfect-interval motion for all 6 voice pairs at every transition.
 *
 * @param {Array} notes - note events with { voice, midi, startBeat, durationBeats }
 * @param {number} [totalBeats] - grid length; when omitted, derived from
 *   the note set (smallest integer beat count covering every note end)
 * @returns {Array<{fromBeat: number, toBeat: number, pairs: Array}>}
 *   One entry per transition. Each pair record carries:
 *   { voiceA, voiceB, midiA0, midiA1, midiB0, midiB1, intervalClass0,
 *     intervalClass1, motion, isParallelPerfect, perfectType, isHiddenPerfect }
 *   where perfectType is 'fifth' | 'octave' | null.
 */
export function samplePerfectIntervalTransitions(notes, totalBeats) {
  const safeNotes = Array.isArray(notes) ? notes : [];
  const gridBeats = totalBeats === undefined ? deriveTotalBeats(safeNotes) : totalBeats;
  const beats = Math.max(1, Math.floor(gridBeats) || 1);
  const transitions = [];

  for (let b = 0; b < beats - 1; b++) {
    const at0 = soundingMidisAtBeat(safeNotes, b + 0.001);
    const at1 = soundingMidisAtBeat(safeNotes, b + 1 + 0.001);

    const pairs = [];
    for (const { a, b: bVoice } of CP_VOICE_PAIRS) {
      const a0 = at0[a];
      const a1 = at1[a];
      const b0 = at0[bVoice];
      const b1 = at1[bVoice];

      // Both voices must sound at both beats for motion analysis
      if (a0 === undefined || a1 === undefined || b0 === undefined || b1 === undefined) {
        continue;
      }

      const motion = classifyMotion(a0, a1, b0, b1);
      const ic0 = intervalClass(Math.min(a0, b0), Math.max(a0, b0));
      const ic1 = intervalClass(Math.min(a1, b1), Math.max(a1, b1));
      const isPerfect0 = PERFECT_INTERVALS.has(ic0);
      const isPerfect1 = PERFECT_INTERVALS.has(ic1);

      // Parallel perfect: both beats form the same perfect interval class
      // AND the motion is parallel or similar (same direction, both moving).
      const isParallelPerfect =
        (motion === MOTION_TYPES.PARALLEL || motion === MOTION_TYPES.SIMILAR) &&
        isPerfect0 && isPerfect1 && ic0 === ic1;

      // Hidden/direct perfect: similar motion into a perfect interval
      // from a non-perfect interval.
      const isHiddenPerfect =
        motion === MOTION_TYPES.SIMILAR &&
        !isPerfect0 && isPerfect1;

      pairs.push({
        voiceA: a,
        voiceB: bVoice,
        midiA0: a0,
        midiA1: a1,
        midiB0: b0,
        midiB1: b1,
        intervalClass0: ic0,
        intervalClass1: ic1,
        motion,
        isParallelPerfect,
        perfectType: isParallelPerfect ? (ic0 === 7 ? 'fifth' : 'octave') : null,
        isHiddenPerfect,
      });
    }

    transitions.push({ fromBeat: b, toBeat: b + 1, pairs });
  }

  return transitions;
}
