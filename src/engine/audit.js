/**
 * ChromaFugue Live Counterpoint Audit
 * Pure computation module: analyzes a 4-voice score for counterpoint
 * rule compliance and harmonic interval statistics.
 *
 * Metrics:
 *   - Consonance ratio (%): fraction of simultaneous note pairs forming
 *     consonant intervals (unison, 3rd, 4th, 5th, 6th, octave)
 *   - Parallel fifth/octave count: consecutive perfect fifths or octaves
 *     between the same voice pair moving in the same direction
 *   - Voice range span (semitones): per-voice min-to-max MIDI span
 *   - Unique pitch-class count: distinct pitch classes (0-11) used
 *
 * Zero dependencies. Fully deterministic. No DOM access.
 */

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Consonant interval classes (semitones mod 12). */
const CONSONANT_INTERVALS = new Set([0, 3, 4, 5, 7, 8, 9]);

/** Perfect consonances that must not be approached in parallel. */
const PERFECT_INTERVALS = new Set([0, 7]); // unison/octave (0), perfect fifth (7)

/** Voice ids in low-to-high order for pair analysis. */
const VOICE_ORDER = ['bass', 'pad', 'melody', 'bell'];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Group notes by their start beat (half-beat resolution).
 * @param {Array} notes
 * @returns {Map<number, Array>}
 */
function groupByBeat(notes) {
  const byBeat = new Map();
  for (const n of notes) {
    const key = Math.floor(n.startBeat * 2) / 2;
    if (!byBeat.has(key)) byBeat.set(key, []);
    byBeat.get(key).push(n);
  }
  return byBeat;
}

/**
 * Get the sounding notes per voice at a given beat slice.
 * A note sounds at beat b if startBeat <= b < startBeat + durationBeats.
 * @param {Array} notes
 * @param {number} beat
 * @returns {Record<string, number[]>} voiceId -> array of MIDI notes sounding
 */
function soundingByVoice(notes, beat) {
  const result = {};
  for (const n of notes) {
    if (n.startBeat <= beat && beat < n.startBeat + n.durationBeats) {
      if (!result[n.voice]) result[n.voice] = [];
      result[n.voice].push(n.midi);
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Consonance ratio
// ---------------------------------------------------------------------------

/**
 * Compute the consonance ratio (%) of a note set.
 * Measures what fraction of simultaneous note pairs form consonant intervals.
 * Uses half-beat resolution grouping, same as the telemetry consonance metric.
 *
 * @param {Array} notes - note events with { midi, startBeat, durationBeats }
 * @returns {number} 0-100 integer percentage
 */
export function auditConsonanceRatio(notes) {
  if (!notes || notes.length < 2) return 100;

  const byBeat = groupByBeat(notes);
  let consonantPairs = 0;
  let totalPairs = 0;

  for (const beatNotes of byBeat.values()) {
    const midis = beatNotes.map((n) => n.midi);
    for (let i = 0; i < midis.length; i++) {
      for (let j = i + 1; j < midis.length; j++) {
        const interval = Math.abs(midis[i] - midis[j]) % 12;
        totalPairs++;
        if (CONSONANT_INTERVALS.has(interval)) {
          consonantPairs++;
        }
      }
    }
  }

  return totalPairs === 0 ? 100 : Math.round((consonantPairs / totalPairs) * 100);
}

// ---------------------------------------------------------------------------
// Parallel fifth / octave detection
// ---------------------------------------------------------------------------

/**
 * Count parallel perfect fifths and octaves between voice pairs.
 * A parallel perfect interval occurs when two voices form a perfect fifth
 * (7 semitones mod 12) or octave/unison (0 semitones mod 12) at two
 * consecutive beat slices AND both voices move in the same direction.
 *
 * @param {Array} notes - note events with { voice, midi, startBeat, durationBeats }
 * @returns {{ parallelFifths: number, parallelOctaves: number, total: number, details: Array }}
 */
export function auditParallelPerfect(notes) {
  if (!notes || notes.length < 2) {
    return { parallelFifths: 0, parallelOctaves: 0, total: 0, details: [] };
  }

  // Collect all distinct beat boundaries where the sounding set can change.
  const beatSet = new Set();
  for (const n of notes) {
    beatSet.add(n.startBeat);
    beatSet.add(n.startBeat + n.durationBeats);
  }
  const beats = [...beatSet].sort((a, b) => a - b);

  // For each consecutive pair of beat slices, check each voice pair.
  let parallelFifths = 0;
  let parallelOctaves = 0;
  const details = [];

  for (let bi = 0; bi < beats.length - 1; bi++) {
    const t0 = beats[bi];
    const t1 = beats[bi + 1];
    // Sample just after each boundary to get the sounding set in that slice.
    const slice0 = soundingByVoice(notes, t0 + 0.001);
    const slice1 = soundingByVoice(notes, t1 + 0.001);

    for (let vi = 0; vi < VOICE_ORDER.length; vi++) {
      for (let vj = vi + 1; vj < VOICE_ORDER.length; vj++) {
        const vLow = VOICE_ORDER[vi];
        const vHigh = VOICE_ORDER[vj];
        const low0 = slice0[vLow];
        const high0 = slice0[vHigh];
        const low1 = slice1[vLow];
        const high1 = slice1[vHigh];
        if (!low0 || !high0 || !low1 || !high1) continue;
        if (low0.length === 0 || high0.length === 0 || low1.length === 0 || high1.length === 0) continue;

        // Use the first (lowest) note per voice for interval analysis.
        const l0 = Math.min(...low0);
        const h0 = Math.min(...high0);
        const l1 = Math.min(...low1);
        const h1 = Math.min(...high1);

        const interval0 = Math.abs(h0 - l0) % 12;
        const interval1 = Math.abs(h1 - l1) % 12;

        // Both slices must form the same perfect interval class.
        const isFifth0 = interval0 === 7;
        const isFifth1 = interval1 === 7;
        const isOctave0 = interval0 === 0;
        const isOctave1 = interval1 === 0;

        if (!(isFifth0 && isFifth1) && !(isOctave0 && isOctave1)) continue;

        // Check similar motion: both voices move in the same direction.
        const lowMotion = Math.sign(l1 - l0);
        const highMotion = Math.sign(h1 - h0);
        if (lowMotion === 0 || highMotion === 0) continue; // oblique/static, not parallel
        if (lowMotion !== highMotion) continue; // contrary motion, not parallel

        const pairKey = `${vLow}-${vHigh}`;
        if (isFifth0 && isFifth1) {
          parallelFifths++;
          details.push({ type: 'fifth', pair: pairKey, fromBeat: t0, toBeat: t1 });
        } else {
          parallelOctaves++;
          details.push({ type: 'octave', pair: pairKey, fromBeat: t0, toBeat: t1 });
        }
      }
    }
  }

  return {
    parallelFifths,
    parallelOctaves,
    total: parallelFifths + parallelOctaves,
    details,
  };
}

// ---------------------------------------------------------------------------
// Voice range span
// ---------------------------------------------------------------------------

/**
 * Compute the pitch range span in semitones for each voice.
 * @param {Array} notes - note events with { voice, midi }
 * @returns {Record<string, { min: number, max: number, span: number, count: number }>}
 */
export function auditVoiceRanges(notes) {
  const ranges = {};
  for (const id of VOICE_ORDER) {
    ranges[id] = { min: null, max: null, span: 0, count: 0 };
  }
  if (!notes) return ranges;

  for (const n of notes) {
    if (!ranges[n.voice]) continue;
    const r = ranges[n.voice];
    r.count++;
    if (r.min === null || n.midi < r.min) r.min = n.midi;
    if (r.max === null || n.midi > r.max) r.max = n.midi;
  }

  for (const id of VOICE_ORDER) {
    const r = ranges[id];
    r.span = r.min !== null && r.max !== null ? r.max - r.min : 0;
  }

  return ranges;
}

/**
 * Compute the overall range span in semitones across all voices.
 * @param {Array} notes
 * @returns {number} semitone span from lowest to highest note
 */
export function auditTotalRangeSpan(notes) {
  if (!notes || notes.length === 0) return 0;
  let min = Infinity;
  let max = -Infinity;
  for (const n of notes) {
    if (n.midi < min) min = n.midi;
    if (n.midi > max) max = n.midi;
  }
  return max - min;
}

// ---------------------------------------------------------------------------
// Unique pitch-class count
// ---------------------------------------------------------------------------

/**
 * Count distinct pitch classes (0-11) used across all notes.
 * @param {Array} notes - note events with { midi }
 * @returns {number} 0-12
 */
export function auditUniquePitchClasses(notes) {
  if (!notes || notes.length === 0) return 0;
  const classes = new Set();
  for (const n of notes) {
    classes.add(((n.midi % 12) + 12) % 12);
  }
  return classes.size;
}

// ---------------------------------------------------------------------------
// Full audit report
// ---------------------------------------------------------------------------

/**
 * Compute the complete counterpoint audit report for a score.
 * Pure function: same notes always produce the same report.
 *
 * @param {Array} notes - note events
 * @returns {{
 *   consonancePercent: number,
 *   parallelFifths: number,
 *   parallelOctaves: number,
 *   parallelTotal: number,
 *   voiceRanges: Record<string, { min: number|null, max: number|null, span: number, count: number }>,
 *   totalRangeSemitones: number,
 *   uniquePitchClasses: number,
 *   noteCount: number
 * }}
 */
export function computeCounterpointAudit(notes) {
  const safeNotes = Array.isArray(notes) ? notes : [];
  const parallel = auditParallelPerfect(safeNotes);
  return {
    consonancePercent: auditConsonanceRatio(safeNotes),
    parallelFifths: parallel.parallelFifths,
    parallelOctaves: parallel.parallelOctaves,
    parallelTotal: parallel.total,
    voiceRanges: auditVoiceRanges(safeNotes),
    totalRangeSemitones: auditTotalRangeSpan(safeNotes),
    uniquePitchClasses: auditUniquePitchClasses(safeNotes),
    noteCount: safeNotes.length,
  };
}

/**
 * Format the audit report as a compact single-line string for the readout.
 * Uses only ASCII characters (no em/en dashes).
 * @param {object} audit - output of computeCounterpointAudit
 * @returns {string}
 */
export function formatAuditReadout(audit) {
  const parts = [
    `Consonance ${audit.consonancePercent}%`,
    `Parallel 5ths ${audit.parallelFifths}`,
    `Parallel 8ves ${audit.parallelOctaves}`,
    `Range ${audit.totalRangeSemitones} st`,
    `Pitch classes ${audit.uniquePitchClasses}/12`,
    `Notes ${audit.noteCount}`,
  ];
  return parts.join(' | ');
}
