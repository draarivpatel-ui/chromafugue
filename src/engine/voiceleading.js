/**
 * ChromaFugue Counterpoint Voice Leading Inspector
 * Pure computation module: analyzes voice leading motion between
 * consecutive beats across all 6 SATB voice pairs. Classifies each
 * pair's motion as parallel, similar, contrary, oblique, or static,
 * detects cadence resolutions, and computes a counterpoint quality
 * score. Builds a structured model for SVG overlay rendering on the
 * score strip and a text readout for the inspector panel.
 *
 * Zero dependencies. Fully deterministic. No DOM access. Additive only:
 * reads the canonical score without altering a single note.
 *
 * Motion taxonomy (species counterpoint):
 *   parallel:  both voices move same direction, same interval size
 *   similar:   both voices move same direction, different interval sizes
 *   contrary:  voices move in opposite directions
 *   oblique:   one voice static, the other moves
 *   static:    both voices hold the same pitch
 */

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** SATB voice ids in low-to-high order for deterministic pair iteration. */
export const VL_VOICE_ORDER = ['bass', 'pad', 'melody', 'bell'];

/** All 6 unique voice pairs in deterministic order. */
export const VL_VOICE_PAIRS = [
  { a: 'bass',   b: 'pad' },
  { a: 'bass',   b: 'melody' },
  { a: 'bass',   b: 'bell' },
  { a: 'pad',    b: 'melody' },
  { a: 'pad',    b: 'bell' },
  { a: 'melody', b: 'bell' },
];

/** Motion type identifiers. */
export const MOTION_TYPES = {
  PARALLEL: 'parallel',
  SIMILAR: 'similar',
  CONTRARY: 'contrary',
  OBLIQUE: 'oblique',
  STATIC: 'static',
};

/** Display metadata per motion type (label + semantic quality). */
export const MOTION_META = {
  parallel: { label: 'Parallel',  quality: 'warn',    description: 'Same direction, same interval' },
  similar:  { label: 'Similar',   quality: 'caution', description: 'Same direction, different interval' },
  contrary: { label: 'Contrary',  quality: 'good',    description: 'Opposite directions' },
  oblique:  { label: 'Oblique',   quality: 'good',    description: 'One voice holds, one moves' },
  static:   { label: 'Static',    quality: 'neutral', description: 'Both voices hold' },
};

/** Consonant interval classes (semitones mod 12), matching audit.js. */
const CONSONANT_INTERVALS = new Set([0, 3, 4, 5, 7, 8, 9]);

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
 * @param {number} b0 - voice B MIDI at beat t1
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
function soundingMidisAtBeat(notes, beat) {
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
function intervalClass(lower, higher) {
  return Math.abs(higher - lower) % 12;
}

// ---------------------------------------------------------------------------
// Voice leading analysis
// ---------------------------------------------------------------------------

/**
 * Analyze voice leading motion across all beat transitions.
 * For each transition (beat b -> b+1), classifies the motion of all 6
 * voice pairs and records the harmonic intervals at both beats.
 *
 * @param {Array} notes - note events with { voice, midi, startBeat, durationBeats }
 * @param {number} totalBeats - number of beats in the score
 * @returns {Array<object>} per-transition analysis entries
 */
export function analyzeVoiceLeading(notes, totalBeats) {
  const safeNotes = Array.isArray(notes) ? notes : [];
  const beats = Math.max(1, Math.floor(totalBeats) || 1);
  const transitions = [];

  for (let b = 0; b < beats - 1; b++) {
    const at0 = soundingMidisAtBeat(safeNotes, b + 0.001);
    const at1 = soundingMidisAtBeat(safeNotes, b + 1 + 0.001);

    const pairs = [];
    for (const { a, b: bVoice } of VL_VOICE_PAIRS) {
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
      const isConsonant0 = CONSONANT_INTERVALS.has(ic0);
      const isConsonant1 = CONSONANT_INTERVALS.has(ic1);

      // Parallel perfect: both beats form the same perfect interval class
      // AND the motion is parallel or similar (direct/parallel motion into
      // a perfect consonance is the classic counterpoint error).
      const isParallelPerfect =
        (motion === MOTION_TYPES.PARALLEL || motion === MOTION_TYPES.SIMILAR) &&
        isPerfect0 && isPerfect1 && ic0 === ic1;

      // Hidden/direct perfect: similar motion into a perfect interval
      // from a non-perfect interval (outer voices only matters in strict
      // counterpoint, but we flag all pairs for the inspector).
      const isHiddenPerfect =
        motion === MOTION_TYPES.SIMILAR &&
        !isPerfect0 && isPerfect1;

      pairs.push({
        voiceA: a,
        voiceB: bVoice,
        motion,
        motionLabel: MOTION_META[motion].label,
        midiA0: a0,
        midiA1: a1,
        midiB0: b0,
        midiB1: b1,
        intervalClass0: ic0,
        intervalClass1: ic1,
        isConsonant0,
        isConsonant1,
        isParallelPerfect,
        isHiddenPerfect,
        resolvesToConsonance: !isConsonant0 && isConsonant1,
        leavesConsonance: isConsonant0 && !isConsonant1,
      });
    }

    // Count motion types across all pairs at this transition
    const motionCounts = { parallel: 0, similar: 0, contrary: 0, oblique: 0, static: 0 };
    let parallelPerfectCount = 0;
    let hiddenPerfectCount = 0;
    let resolutionCount = 0;
    for (const p of pairs) {
      motionCounts[p.motion]++;
      if (p.isParallelPerfect) parallelPerfectCount++;
      if (p.isHiddenPerfect) hiddenPerfectCount++;
      if (p.resolvesToConsonance) resolutionCount++;
    }

    // Cadence detection: a transition where dissonance resolves to
    // consonance in at least one voice pair AND the destination beat
    // is a barline or the final beat.
    const isBarline = (b + 1) % 4 === 0;
    const isFinal = b + 1 === beats - 1;
    const isCadence = resolutionCount > 0 && (isBarline || isFinal);

    transitions.push({
      fromBeat: b,
      toBeat: b + 1,
      fromLabel: String(b + 1),
      toLabel: String(b + 2),
      pairs,
      pairCount: pairs.length,
      motionCounts,
      parallelPerfectCount,
      hiddenPerfectCount,
      resolutionCount,
      isCadence,
      isBarline,
      isFinal,
    });
  }

  return transitions;
}

// ---------------------------------------------------------------------------
// Voice leading model builder
// ---------------------------------------------------------------------------

/**
 * Build the complete voice leading model from a score.
 * Pure function: same score always produces the same model.
 *
 * @param {{notes: Array, beats: number, fugal?: boolean}} score
 * @param {object} [options]
 * @returns {object} voice leading model
 */
export function buildVoiceLeadingModel(score, options = {}) {
  const notes = score && Array.isArray(score.notes) ? score.notes : [];
  const totalBeats = Math.max(
    score?.beats || 0,
    ...notes.map((n) => Math.ceil(n.startBeat + n.durationBeats)),
    1
  );

  const transitions = analyzeVoiceLeading(notes, totalBeats);

  // Aggregate motion counts across all transitions
  const totalMotionCounts = { parallel: 0, similar: 0, contrary: 0, oblique: 0, static: 0 };
  let totalPairs = 0;
  let totalParallelPerfect = 0;
  let totalHiddenPerfect = 0;
  let totalResolutions = 0;
  let cadenceCount = 0;

  for (const t of transitions) {
    for (const key of Object.keys(totalMotionCounts)) {
      totalMotionCounts[key] += t.motionCounts[key];
    }
    totalPairs += t.pairCount;
    totalParallelPerfect += t.parallelPerfectCount;
    totalHiddenPerfect += t.hiddenPerfectCount;
    totalResolutions += t.resolutionCount;
    if (t.isCadence) cadenceCount++;
  }

  // Counterpoint quality score (0-100):
  //   +3 for each contrary motion pair
  //   +2 for each oblique motion pair
  //   +1 for each static pair
  //   +0 for similar motion
  //   -3 for each parallel motion pair
  //   -5 additional for each parallel perfect
  //   -2 additional for each hidden perfect
  //   +2 for each dissonance resolution
  // Normalized to 0-100.
  let rawScore = 0;
  rawScore += totalMotionCounts.contrary * 3;
  rawScore += totalMotionCounts.oblique * 2;
  rawScore += totalMotionCounts.static * 1;
  rawScore += totalMotionCounts.similar * 0;
  rawScore -= totalMotionCounts.parallel * 3;
  rawScore -= totalParallelPerfect * 5;
  rawScore -= totalHiddenPerfect * 2;
  rawScore += totalResolutions * 2;

  // Normalize: best possible is all contrary (3 per pair), worst is all
  // parallel perfect (-8 per pair). Map to 0-100.
  const maxPossible = totalPairs * 3;
  const minPossible = totalPairs * -8;
  let qualityScore = 50; // neutral default
  if (totalPairs > 0 && maxPossible > minPossible) {
    qualityScore = Math.round(
      ((rawScore - minPossible) / (maxPossible - minPossible)) * 100
    );
    qualityScore = Math.max(0, Math.min(100, qualityScore));
  }

  // Dominant motion type
  let dominantMotion = 'static';
  let dominantCount = 0;
  for (const [key, count] of Object.entries(totalMotionCounts)) {
    if (count > dominantCount) {
      dominantCount = count;
      dominantMotion = key;
    }
  }

  return {
    transitions,
    totalBeats,
    transitionCount: transitions.length,
    totalPairs,
    totalMotionCounts,
    totalParallelPerfect,
    totalHiddenPerfect,
    totalResolutions,
    cadenceCount,
    qualityScore,
    dominantMotion,
    dominantMotionLabel: MOTION_META[dominantMotion]?.label || dominantMotion,
    fugal: !!score?.fugal,
    noteCount: notes.length,
    scaleName: score?.scaleName || 'Pentatonic Major',
    rootMidi: score?.rootMidi ?? 60,
    tempo: score?.tempo ?? 120,
  };
}

// ---------------------------------------------------------------------------
// Text readout formatting
// ---------------------------------------------------------------------------

/**
 * Format a voice leading readout for a specific beat transition.
 * Pure ASCII, zero em/en dashes.
 *
 * @param {object} model - output of buildVoiceLeadingModel
 * @param {number} beatIdx - zero-based index of the transition (fromBeat)
 * @returns {string} single-line readout
 */
export function formatVoiceLeadingReadout(model, beatIdx) {
  if (!model || !model.transitions || model.transitions.length === 0) {
    return 'No voice leading data. Generate artwork first.';
  }

  const idx = Math.max(0, Math.min(Math.floor(beatIdx), model.transitions.length - 1));
  const t = model.transitions[idx];
  if (!t) {
    return `Transition ${idx + 1}: no data`;
  }

  const parts = [];
  parts.push(`Beats ${t.fromLabel} to ${t.toLabel}`);

  // Motion summary
  const motionParts = [];
  for (const [key, count] of Object.entries(t.motionCounts)) {
    if (count > 0) {
      motionParts.push(`${MOTION_META[key].label} ${count}`);
    }
  }
  if (motionParts.length > 0) {
    parts.push(motionParts.join(' | '));
  }

  // Warnings
  if (t.parallelPerfectCount > 0) {
    parts.push(`Parallel perfect ${t.parallelPerfectCount}`);
  }
  if (t.hiddenPerfectCount > 0) {
    parts.push(`Hidden perfect ${t.hiddenPerfectCount}`);
  }
  if (t.resolutionCount > 0) {
    parts.push(`Resolutions ${t.resolutionCount}`);
  }
  if (t.isCadence) {
    parts.push('Cadence');
  }

  return parts.join(' | ');
}

/**
 * Format the overall voice leading summary readout.
 * Pure ASCII, zero em/en dashes.
 *
 * @param {object} model - output of buildVoiceLeadingModel
 * @returns {string} single-line summary
 */
export function formatVoiceLeadingSummary(model) {
  if (!model || model.totalPairs === 0) {
    return 'No voice leading data. Generate artwork first.';
  }

  const parts = [];
  parts.push(`Quality ${model.qualityScore}/100`);
  parts.push(`Dominant ${model.dominantMotionLabel}`);

  const motionParts = [];
  for (const [key, count] of Object.entries(model.totalMotionCounts)) {
    if (count > 0) {
      motionParts.push(`${MOTION_META[key].label} ${count}`);
    }
  }
  if (motionParts.length > 0) {
    parts.push(motionParts.join(' | '));
  }

  if (model.totalParallelPerfect > 0) {
    parts.push(`Parallel perfect ${model.totalParallelPerfect}`);
  }
  if (model.cadenceCount > 0) {
    parts.push(`Cadences ${model.cadenceCount}`);
  }

  return parts.join(' | ');
}

// ---------------------------------------------------------------------------
// SVG overlay serializer
// ---------------------------------------------------------------------------

/**
 * Escape a string for safe inclusion in SVG/XML.
 * @param {string} str
 * @returns {string}
 */
export function escapeVoiceLeadingXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Build an SVG overlay group string showing voice leading motion lines
 * between consecutive beats on the score strip. Each motion line connects
 * the note rectangle positions of two voices across a beat transition,
 * color-coded by motion type.
 *
 * @param {object} vlModel - output of buildVoiceLeadingModel
 * @param {object} stripModel - output of buildScoreStripModel (for geometry)
 * @param {object} [options]
 * @param {number} [options.activeTransition=-1] - transition index to highlight
 * @param {string} [options.theme='dark'] - 'dark' | 'light'
 * @param {{muted: Record<string, boolean>, soloed: Record<string, boolean>}} [options.mixerState] - mixer state for filtering
 * @returns {string} SVG group markup
 */
export function voiceLeadingOverlaySvg(vlModel, stripModel, options = {}) {
  const {
    activeTransition = -1,
    theme = 'dark',
    mixerState = null,
  } = options;

  if (!vlModel || !stripModel || !vlModel.transitions) return '';

  const isLight = theme === 'light';

  // Motion type colors (WCAG AA verified against both themes)
  const colors = isLight
    ? {
        parallel: '#a82e3a',  // dark red
        similar:  '#7a5a05',  // dark gold
        contrary: '#1e6b3a',  // dark green
        oblique:  '#24558a',  // dark blue
        static:   '#625878',  // gray
      }
    : {
        parallel: '#e06c75',  // red
        similar:  '#e8b04b',  // gold
        contrary: '#5ec98a',  // green
        oblique:  '#5b8ec4',  // blue
        static:   '#9a8cb8',  // gray
      };

  // Build audibility filter from mixer state
  const audible = {};
  for (const v of VL_VOICE_ORDER) {
    if (!mixerState) {
      audible[v] = true;
    } else {
      const anySolo = VL_VOICE_ORDER.some((id) => mixerState.soloed?.[id]);
      if (anySolo) {
        audible[v] = !!mixerState.soloed?.[v];
      } else {
        audible[v] = !mixerState.muted?.[v];
      }
    }
  }

  // Build a per-beat position lookup: for each voice at each beat, compute
  // the (x, y) center of the sounding note within its lane on the strip.
  // A note sounds at beat b if startBeat <= b < startBeat + durationBeats.
  // We need the score's notes to know which note sounds at each beat, so
  // we reconstruct from the strip model's noteRects (which carry startBeat
  // and durationBeats) and lane geometry.
  const notePosByVoiceBeat = {};

  // Index noteRects by voice for quick lookup
  const rectsByVoice = {};
  for (const rect of stripModel.noteRects) {
    if (!rectsByVoice[rect.voice]) rectsByVoice[rect.voice] = [];
    rectsByVoice[rect.voice].push(rect);
  }

  // Lane lookup by voice id
  const laneByVoice = {};
  for (const lane of stripModel.lanes) {
    laneByVoice[lane.id] = lane;
  }

  const totalBeats = stripModel.totalBeats;
  for (let beat = 0; beat < totalBeats; beat++) {
    for (const voiceId of VL_VOICE_ORDER) {
      const rects = rectsByVoice[voiceId];
      if (!rects) continue;
      const lane = laneByVoice[voiceId];
      if (!lane) continue;

      // Find the note rect sounding at this beat
      const sounding = rects.find(
        (r) => r.startBeat <= beat && beat < r.startBeat + r.durationBeats
      );
      if (!sounding) continue;

      // x: center of the beat column
      const cx = stripModel.leftPad + (beat + 0.5) * stripModel.beatW;

      // y: center of the note within its lane, using the same pitch
      // positioning formula as the strip model
      const range = lane.pitchRange;
      const span = range.max - range.min;
      const pitchT = span > 0 ? (sounding.midi - range.min) / span : 0.5;
      const noteH = Math.max(3, lane.height - 6);
      const noteY = lane.y + 3 + (1 - pitchT) * (lane.height - 6 - noteH);
      const cy = noteY + noteH / 2;

      notePosByVoiceBeat[`${voiceId}:${beat}`] = { cx, cy };
    }
  }

  const parts = [];
  parts.push('<g id="voice-leading-overlay">');

  for (let ti = 0; ti < vlModel.transitions.length; ti++) {
    const t = vlModel.transitions[ti];
    const isActive = ti === activeTransition;
    const opacity = isActive ? 0.95 : 0.45;
    const strokeWidth = isActive ? 2.5 : 1.5;

    for (const pair of t.pairs) {
      // Skip pairs where either voice is muted/soloed-out
      if (!audible[pair.voiceA] || !audible[pair.voiceB]) continue;

      const keyA0 = `${pair.voiceA}:${t.fromBeat}`;
      const keyA1 = `${pair.voiceA}:${t.toBeat}`;
      const keyB0 = `${pair.voiceB}:${t.fromBeat}`;
      const keyB1 = `${pair.voiceB}:${t.toBeat}`;

      const posA0 = notePosByVoiceBeat[keyA0];
      const posA1 = notePosByVoiceBeat[keyA1];
      const posB0 = notePosByVoiceBeat[keyB0];
      const posB1 = notePosByVoiceBeat[keyB1];

      if (!posA0 || !posA1 || !posB0 || !posB1) continue;

      const color = colors[pair.motion] || colors.static;
      const dash = pair.motion === 'static' ? ' stroke-dasharray="2 2"' : '';

      // Draw motion line for voice A
      parts.push(
        `<line x1="${posA0.cx.toFixed(1)}" y1="${posA0.cy.toFixed(1)}" x2="${posA1.cx.toFixed(1)}" y2="${posA1.cy.toFixed(1)}" stroke="${color}" stroke-width="${strokeWidth}" opacity="${opacity}"${dash}/>`
      );
      // Draw motion line for voice B
      parts.push(
        `<line x1="${posB0.cx.toFixed(1)}" y1="${posB0.cy.toFixed(1)}" x2="${posB1.cx.toFixed(1)}" y2="${posB1.cy.toFixed(1)}" stroke="${color}" stroke-width="${strokeWidth}" opacity="${opacity}"${dash}/>`
      );

      // For parallel perfect, add a warning marker at the midpoint
      if (pair.isParallelPerfect) {
        const midX = (posA0.cx + posA1.cx + posB0.cx + posB1.cx) / 4;
        const midY = (posA0.cy + posA1.cy + posB0.cy + posB1.cy) / 4;
        parts.push(
          `<circle cx="${midX.toFixed(1)}" cy="${midY.toFixed(1)}" r="4" fill="${color}" opacity="${opacity}"/>`
        );
      }
    }
  }

  parts.push('</g>');
  return parts.join('\n');
}
