/**
 * ChromaFugue Interactive Tonnetz / Pitch-Class Harmonic Orbit
 * Pure computation module: analyzes the active 4-voice fugue score for
 * pitch-class sets, harmonic interval spectrum, and beat-by-beat chord
 * trajectory. Builds a structured model for a 12-pitch-class Circle-of-
 * Fifths Harmonic Orbit SVG with chord polygons connecting concurrent
 * SATB voices at each beat.
 *
 * Zero dependencies. Fully deterministic. No DOM access. Additive only:
 * reads the canonical score without altering a single note.
 *
 * Interval spectrum categories (semitones mod 12):
 *   unison/octave: 0
 *   perfect fifth: 7
 *   major/minor third: 3, 4
 *   perfect fourth: 5
 *   major/minor second: 1, 2
 *   tritone: 6
 *   (6ths 8,9 and 7ths 10,11 fold into their inversions for the spectrum)
 */

import { SCALES } from './sonifier.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Pitch-class names (0=C, 1=C#, ... 11=B). */
export const PITCH_CLASS_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** Circle-of-fifths order: each step is +7 semitones (mod 12). */
export const CIRCLE_OF_FIFTHS_ORDER = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5];

/** SATB voice order (low to high) matching the mixer labels. */
export const SATB_VOICES = [
  { id: 'bass',   satb: 'Bass',     color: '#9b7ede', lightColor: '#56389e' },
  { id: 'pad',    satb: 'Tenor',    color: '#5b8ec4', lightColor: '#24558a' },
  { id: 'melody', satb: 'Alto',     color: '#e8b04b', lightColor: '#7a5a05' },
  { id: 'bell',   satb: 'Soprano',  color: '#e06c75', lightColor: '#a62d38' },
];

/** Interval spectrum category definitions. */
export const INTERVAL_CATEGORIES = {
  unison:    { label: 'Unison/Octave', semitones: [0],    consonant: true,  strong: true },
  fifth:     { label: 'Perfect 5th',   semitones: [7],    consonant: true,  strong: true },
  third:     { label: '3rd (M/m)',     semitones: [3, 4], consonant: true,  strong: true },
  fourth:    { label: 'Perfect 4th',   semitones: [5],    consonant: true,  strong: false },
  sixth:     { label: '6th (M/m)',     semitones: [8, 9], consonant: true,  strong: false },
  second:    { label: '2nd (M/m)',     semitones: [1, 2], consonant: false, strong: false },
  tritone:   { label: 'Tritone',       semitones: [6],    consonant: false, strong: false },
  seventh:   { label: '7th (M/m)',     semitones: [10, 11], consonant: false, strong: false },
};

/** Filter button categories for the harmonic-highlight controls. */
export const FILTER_CATEGORIES = [
  { id: 'all',       label: 'All Beats' },
  { id: 'consonant', label: 'Strong Consonances (P5/3rd)' },
  { id: 'cadence',   label: 'Cadence Beats' },
  { id: 'dissonant', label: 'Dissonant Tension' },
  { id: 'subject',   label: 'Subject Entries' },
];

/** Consonant interval classes (semitones mod 12), matching audit.js. */
const CONSONANT_INTERVALS = new Set([0, 3, 4, 5, 7, 8, 9]);

/** Strong consonances: perfect fifth and thirds. */
const STRONG_CONSONANT_INTERVALS = new Set([3, 4, 7]);

/** Dissonant interval classes. */
const DISSONANT_INTERVALS = new Set([1, 2, 6, 10, 11]);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Normalize a MIDI note to its pitch class (0-11).
 * @param {number} midi
 * @returns {number}
 */
export function midiToPitchClass(midi) {
  return ((Math.round(midi) % 12) + 12) % 12;
}

/**
 * Get the pitch-class name for a MIDI note.
 * @param {number} midi
 * @returns {string}
 */
export function midiToPitchClassName(midi) {
  return PITCH_CLASS_NAMES[midiToPitchClass(midi)];
}

/**
 * Classify a harmonic interval (semitones mod 12) into a spectrum category.
 * @param {number} semitonesMod12
 * @returns {string} category key from INTERVAL_CATEGORIES
 */
export function classifyInterval(semitonesMod12) {
  const s = ((semitonesMod12 % 12) + 12) % 12;
  for (const [key, def] of Object.entries(INTERVAL_CATEGORIES)) {
    if (def.semitones.includes(s)) return key;
  }
  return 'second'; // fallback (should not happen)
}

/**
 * Get the sounding notes per voice at a given beat.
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

/**
 * Compute all pairwise harmonic intervals among a set of MIDI notes.
 * @param {number[]} midis
 * @returns {Array<{a: number, b: number, semitones: number, intervalClass: number, category: string}>}
 */
function pairwiseIntervals(midis) {
  const pairs = [];
  for (let i = 0; i < midis.length; i++) {
    for (let j = i + 1; j < midis.length; j++) {
      const semitones = Math.abs(midis[i] - midis[j]);
      const ic = semitones % 12;
      pairs.push({
        a: midis[i],
        b: midis[j],
        semitones,
        intervalClass: ic,
        category: classifyInterval(ic),
      });
    }
  }
  return pairs;
}

// ---------------------------------------------------------------------------
// Pitch-class set analysis
// ---------------------------------------------------------------------------

/**
 * Analyze the pitch-class set used across all notes.
 * @param {Array} notes - note events with { midi }
 * @returns {{ pitchClasses: number[], counts: Record<number, number>, uniqueCount: number, totalNotes: number }}
 */
export function analyzePitchClasses(notes) {
  const safeNotes = Array.isArray(notes) ? notes : [];
  const counts = {};
  for (let i = 0; i < 12; i++) counts[i] = 0;
  for (const n of safeNotes) {
    const pc = midiToPitchClass(n.midi);
    counts[pc]++;
  }
  const pitchClasses = Object.keys(counts)
    .map(Number)
    .filter((pc) => counts[pc] > 0)
    .sort((a, b) => a - b);
  return {
    pitchClasses,
    counts,
    uniqueCount: pitchClasses.length,
    totalNotes: safeNotes.length,
  };
}

// ---------------------------------------------------------------------------
// Harmonic interval spectrum
// ---------------------------------------------------------------------------

/**
 * Analyze the harmonic interval spectrum across all simultaneous note pairs.
 * Groups notes by half-beat resolution (same as consonanceRatio in sonifier.js).
 * @param {Array} notes - note events with { midi, startBeat }
 * @returns {{ spectrum: Record<string, number>, totalPairs: number, consonantPairs: number, dissonantPairs: number, consonantPercent: number }}
 */
export function analyzeIntervalSpectrum(notes) {
  const safeNotes = Array.isArray(notes) ? notes : [];
  const spectrum = {};
  for (const key of Object.keys(INTERVAL_CATEGORIES)) spectrum[key] = 0;

  if (safeNotes.length < 2) {
    return { spectrum, totalPairs: 0, consonantPairs: 0, dissonantPairs: 0, consonantPercent: 100 };
  }

  // Group by half-beat resolution
  const byBeat = new Map();
  for (const n of safeNotes) {
    const key = Math.floor(n.startBeat * 2) / 2;
    if (!byBeat.has(key)) byBeat.set(key, []);
    byBeat.get(key).push(n.midi);
  }

  let totalPairs = 0;
  let consonantPairs = 0;

  for (const midis of byBeat.values()) {
    const pairs = pairwiseIntervals(midis);
    for (const p of pairs) {
      totalPairs++;
      spectrum[p.category]++;
      if (CONSONANT_INTERVALS.has(p.intervalClass)) consonantPairs++;
    }
  }

  const dissonantPairs = totalPairs - consonantPairs;
  const consonantPercent = totalPairs === 0 ? 100 : Math.round((consonantPairs / totalPairs) * 100);

  return { spectrum, totalPairs, consonantPairs, dissonantPairs, consonantPercent };
}

// ---------------------------------------------------------------------------
// Beat-by-beat chord trajectory
// ---------------------------------------------------------------------------

/**
 * Analyze the chord at each beat: which pitch classes sound, which voices
 * are active, and what intervals form between concurrent voices.
 * @param {Array} notes - note events
 * @param {number} totalBeats - number of beats to analyze
 * @param {object} [fugue] - fugue structure info from composeFugalScore
 * @returns {Array<object>} per-beat chord analysis
 */
export function analyzeChordTrajectory(notes, totalBeats, fugue = null) {
  const safeNotes = Array.isArray(notes) ? notes : [];
  const beats = Math.max(1, totalBeats || 0);
  const trajectory = [];

  // Subject entry beats from fugue structure (if available)
  const subjectEntryBeats = new Set();
  if (fugue && fugue.entries) {
    for (const entryBeat of Object.values(fugue.entries)) {
      subjectEntryBeats.add(entryBeat);
    }
  }

  for (let b = 0; b < beats; b++) {
    const sounding = soundingByVoice(safeNotes, b + 0.001);
    const activeVoices = Object.keys(sounding).filter((v) => sounding[v].length > 0);
    const allMidis = [];
    const voicePcs = {};

    for (const v of activeVoices) {
      voicePcs[v] = sounding[v].map(midiToPitchClass);
      allMidis.push(...sounding[v]);
    }

    const uniquePcs = [...new Set(allMidis.map(midiToPitchClass))].sort((a, b2) => a - b2);
    const pairs = pairwiseIntervals(allMidis);

    // Classify this beat
    const hasStrongConsonance = pairs.some((p) => STRONG_CONSONANT_INTERVALS.has(p.intervalClass));
    const hasDissonance = pairs.some((p) => DISSONANT_INTERVALS.has(p.intervalClass));
    const isCadence = (b % 4 === 3) || (b === beats - 1); // last beat of each bar + final beat
    const isSubjectEntry = subjectEntryBeats.has(b);

    // Dominant interval category at this beat
    let dominantCategory = null;
    let dominantCount = 0;
    const catCounts = {};
    for (const p of pairs) {
      catCounts[p.category] = (catCounts[p.category] || 0) + 1;
      if (catCounts[p.category] > dominantCount) {
        dominantCount = catCounts[p.category];
        dominantCategory = p.category;
      }
    }

    trajectory.push({
      beat: b,
      label: String(b + 1),
      isBarLine: b % 4 === 0,
      activeVoices,
      voicePitchClasses: voicePcs,
      pitchClasses: uniquePcs,
      intervals: pairs,
      intervalCount: pairs.length,
      hasStrongConsonance,
      hasDissonance,
      isCadence,
      isSubjectEntry,
      dominantCategory,
      noteCount: allMidis.length,
    });
  }

  return trajectory;
}

// ---------------------------------------------------------------------------
// Filter helpers
// ---------------------------------------------------------------------------

/**
 * Check if a beat matches a filter category.
 * @param {object} beatAnalysis - one entry from analyzeChordTrajectory
 * @param {string} category - filter category id
 * @returns {boolean}
 */
export function beatMatchesFilter(beatAnalysis, category) {
  switch (category) {
    case 'all':
      return true;
    case 'consonant':
      return beatAnalysis.hasStrongConsonance;
    case 'cadence':
      return beatAnalysis.isCadence;
    case 'dissonant':
      return beatAnalysis.hasDissonance;
    case 'subject':
      return beatAnalysis.isSubjectEntry;
    default:
      return true;
  }
}

/**
 * Compute statistics for a filter category across the trajectory.
 * @param {Array} trajectory - output of analyzeChordTrajectory
 * @param {string} category - filter category id
 * @returns {{ matchedBeats: number[], totalBeats: number, percent: number, intervalBreakdown: Record<string, number>, voicePairBreakdown: Record<string, number> }}
 */
export function computeFilterStats(trajectory, category) {
  const matched = trajectory.filter((b) => beatMatchesFilter(b, category));
  const intervalBreakdown = {};
  const voicePairBreakdown = {};

  for (const key of Object.keys(INTERVAL_CATEGORIES)) intervalBreakdown[key] = 0;

  for (const beat of matched) {
    for (const p of beat.intervals) {
      intervalBreakdown[p.category]++;
      // Voice pair breakdown: which SATB pairs form this interval
      const pairKey = `${p.a}-${p.b}`;
      voicePairBreakdown[pairKey] = (voicePairBreakdown[pairKey] || 0) + 1;
    }
  }

  const totalBeats = trajectory.length;
  const percent = totalBeats === 0 ? 0 : Math.round((matched.length / totalBeats) * 100);

  return {
    matchedBeats: matched.map((b) => b.beat),
    totalBeats,
    percent,
    intervalBreakdown,
    voicePairBreakdown,
  };
}

// ---------------------------------------------------------------------------
// Tonnetz model builder
// ---------------------------------------------------------------------------

/**
 * Build the complete Tonnetz / Harmonic Orbit model from a score.
 * Pure function: same score always produces the same model.
 *
 * @param {{notes: Array, tempo: number, scaleName: string, rootMidi: number, beats: number, fugal?: boolean, fugue?: object}} score
 * @param {object} [options]
 * @param {number} [options.size=280] - SVG canvas size (square)
 * @returns {object} tonnetz model
 */
export function buildTonnetzModel(score, options = {}) {
  const size = options.size || 280;
  const notes = score && Array.isArray(score.notes) ? score.notes : [];
  const totalBeats = Math.max(
    score?.beats || 0,
    ...notes.map((n) => Math.ceil(n.startBeat + n.durationBeats)),
    1
  );

  const pitchClassAnalysis = analyzePitchClasses(notes);
  const intervalSpectrum = analyzeIntervalSpectrum(notes);
  const trajectory = analyzeChordTrajectory(notes, totalBeats, score?.fugue || null);

  // Circle of fifths geometry: 12 nodes arranged in a circle
  const cx = size / 2;
  const cy = size / 2;
  const radius = size * 0.38;
  const nodeRadius = size * 0.055;

  const nodes = CIRCLE_OF_FIFTHS_ORDER.map((pc, i) => {
    const angle = (i / 12) * Math.PI * 2 - Math.PI / 2; // start at top
    return {
      pitchClass: pc,
      name: PITCH_CLASS_NAMES[pc],
      angle,
      x: round1(cx + Math.cos(angle) * radius),
      y: round1(cy + Math.sin(angle) * radius),
      r: round1(nodeRadius),
      active: pitchClassAnalysis.counts[pc] > 0,
      noteCount: pitchClassAnalysis.counts[pc],
      index: i,
    };
  });

  // Map pitch class -> node for quick lookup
  const nodeByPc = {};
  for (const node of nodes) nodeByPc[node.pitchClass] = node;

  // Filter stats for all categories
  const filterStats = {};
  for (const cat of FILTER_CATEGORIES) {
    filterStats[cat.id] = computeFilterStats(trajectory, cat.id);
  }

  return {
    size,
    cx: round1(cx),
    cy: round1(cy),
    radius: round1(radius),
    nodeRadius: round1(nodeRadius),
    nodes,
    nodeByPc,
    pitchClassAnalysis,
    intervalSpectrum,
    trajectory,
    totalBeats,
    filterStats,
    scaleName: score?.scaleName || 'Pentatonic Major',
    rootMidi: score?.rootMidi ?? 60,
    rootPitchClass: midiToPitchClass(score?.rootMidi ?? 60),
    rootPitchName: PITCH_CLASS_NAMES[midiToPitchClass(score?.rootMidi ?? 60)],
    tempo: score?.tempo ?? 120,
    fugal: !!score?.fugal,
    noteCount: notes.length,
  };
}

/**
 * Get the chord polygon edges for a specific beat: lines connecting the
 * pitch-class nodes of concurrently sounding voices.
 * @param {object} model - output of buildTonnetzModel
 * @param {number} beat - zero-based beat index
 * @returns {Array<{x1: number, y1: number, x2: number, y2: number, voiceA: string, voiceB: string, category: string}>}
 */
export function chordEdgesAtBeat(model, beat) {
  const beatData = model.trajectory[beat];
  if (!beatData) return [];

  const edges = [];
  const voiceOrder = ['bass', 'pad', 'melody', 'bell'];
  const sounding = {};

  // Reconstruct which voice sings which pitch class at this beat
  for (const v of voiceOrder) {
    const pcs = beatData.voicePitchClasses[v];
    if (pcs && pcs.length > 0) {
      sounding[v] = pcs[0]; // first (lowest) note per voice
    }
  }

  const activeVoiceIds = Object.keys(sounding);
  for (let i = 0; i < activeVoiceIds.length; i++) {
    for (let j = i + 1; j < activeVoiceIds.length; j++) {
      const vA = activeVoiceIds[i];
      const vB = activeVoiceIds[j];
      const pcA = sounding[vA];
      const pcB = sounding[vB];
      const nodeA = model.nodeByPc[pcA];
      const nodeB = model.nodeByPc[pcB];
      if (!nodeA || !nodeB) continue;
      const ic = Math.abs(pcA - pcB) % 12;
      edges.push({
        x1: nodeA.x,
        y1: nodeA.y,
        x2: nodeB.x,
        y2: nodeB.y,
        voiceA: vA,
        voiceB: vB,
        pitchClassA: pcA,
        pitchClassB: pcB,
        intervalClass: ic,
        category: classifyInterval(ic),
      });
    }
  }

  return edges;
}

// ---------------------------------------------------------------------------
// SVG string serializer (for export and print)
// ---------------------------------------------------------------------------

/**
 * Escape a string for safe inclusion in SVG/XML.
 * @param {string} str
 * @returns {string}
 */
export function escapeTonnetzXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Serialize a tonnetz model to a standalone SVG string.
 * All text is XML-escaped. Zero external references. Deterministic output.
 *
 * @param {object} model - output of buildTonnetzModel
 * @param {object} [options]
 * @param {number} [options.selectedBeat=-1] - beat to highlight (-1 = none)
 * @param {string} [options.filterCategory='all'] - active filter category
 * @param {string} [options.theme='dark'] - 'dark' | 'light'
 * @returns {string} SVG markup
 */
export function tonnetzSvgString(model, options = {}) {
  const {
    selectedBeat = -1,
    filterCategory = 'all',
    theme = 'dark',
  } = options;

  const isLight = theme === 'light';
  const esc = escapeTonnetzXml;

  // Theme colors (WCAG AA verified)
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
  const highlightColor = isLight ? '#7a5a05' : '#e8b04b';

  const parts = [];
  const S = model.size;
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}" role="img" aria-label="ChromaFugue Tonnetz harmonic orbit">`);
  parts.push(`<rect width="${S}" height="${S}" fill="${bgColor}" rx="8"/>`);

  // Title
  parts.push(`<text x="${S / 2}" y="20" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="13" font-weight="bold" fill="${textColor}">Harmonic Orbit</text>`);
  const info = `${esc(model.scaleName)} on ${esc(model.rootPitchName)} | ${model.noteCount} notes | ${model.pitchClassAnalysis.uniqueCount}/12 pitch classes`;
  parts.push(`<text x="${S / 2}" y="34" text-anchor="middle" font-family="'SFMono-Regular', Consolas, monospace" font-size="8" fill="${dimColor}">${info}</text>`);

  const circleCy = model.cy + 8; // shift down slightly for header

  // Circle of fifths ring
  parts.push(`<circle cx="${model.cx}" cy="${circleCy}" r="${model.radius}" fill="none" stroke="${circleColor}" stroke-width="1" opacity="0.5"/>`);

  // Fifth connection lines (the circle itself)
  for (let i = 0; i < 12; i++) {
    const n1 = model.nodes[i];
    const n2 = model.nodes[(i + 1) % 12];
    parts.push(`<line x1="${n1.x}" y1="${n1.y + 8}" x2="${n2.x}" y2="${n2.y + 8}" stroke="${circleColor}" stroke-width="0.5" opacity="0.3"/>`);
  }

  // Chord edges for selected beat
  if (selectedBeat >= 0 && selectedBeat < model.trajectory.length) {
    const edges = chordEdgesAtBeat(model, selectedBeat);
    for (const edge of edges) {
      const isConsonant = CONSONANT_INTERVALS.has(edge.intervalClass);
      const stroke = isConsonant ? edgeColor : (isLight ? '#a82e3a' : '#e06c75');
      const width = isConsonant ? 2 : 1.5;
      const dash = isConsonant ? '' : ' stroke-dasharray="4 2"';
      parts.push(`<line x1="${edge.x1}" y1="${edge.y1 + 8}" x2="${edge.x2}" y2="${edge.y2 + 8}" stroke="${stroke}" stroke-width="${width}" opacity="0.85"${dash}/>`);
    }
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

  // Center readout: selected beat info
  const centerY = circleCy;
  if (selectedBeat >= 0 && selectedBeat < model.trajectory.length) {
    const beat = model.trajectory[selectedBeat];
    parts.push(`<text x="${model.cx}" y="${centerY - 8}" text-anchor="middle" font-family="'SFMono-Regular', Consolas, monospace" font-size="10" font-weight="bold" fill="${highlightColor}">Beat ${beat.label}</text>`);
    parts.push(`<text x="${model.cx}" y="${centerY + 4}" text-anchor="middle" font-family="'SFMono-Regular', Consolas, monospace" font-size="7" fill="${dimColor}">${beat.noteCount} notes | ${beat.intervalCount} intervals</text>`);
    if (beat.dominantCategory) {
      const catLabel = INTERVAL_CATEGORIES[beat.dominantCategory]?.label || beat.dominantCategory;
      parts.push(`<text x="${model.cx}" y="${centerY + 14}" text-anchor="middle" font-family="'SFMono-Regular', Consolas, monospace" font-size="7" fill="${dimColor}">${esc(catLabel)}</text>`);
    }
  } else {
    parts.push(`<text x="${model.cx}" y="${centerY}" text-anchor="middle" font-family="'SFMono-Regular', Consolas, monospace" font-size="8" fill="${faintColor}">Select a beat</text>`);
  }

  // Footer
  parts.push(`<text x="${S / 2}" y="${S - 6}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="7" fill="${faintColor}" letter-spacing="1">InnovArt 2027 | ChromaFugue | Zero Backend</text>`);

  parts.push('</svg>');
  return parts.join('\n');
}

// ---------------------------------------------------------------------------
// JSON harmonic-analysis export
// ---------------------------------------------------------------------------

/**
 * Build a deterministic JSON object with the full harmonic analysis.
 * @param {object} model - output of buildTonnetzModel
 * @param {object} [options]
 * @param {string} [options.presetId='custom']
 * @param {number} [options.seed=0]
 * @returns {object}
 */
export function buildHarmonicAnalysisJson(model, options = {}) {
  const { presetId = 'custom', seed = 0 } = options;

  return {
    format: 'chromafugue-harmonic-analysis',
    version: 1,
    presetId,
    seed,
    scaleName: model.scaleName,
    rootMidi: model.rootMidi,
    rootPitchName: model.rootPitchName,
    tempo: model.tempo,
    fugal: model.fugal,
    noteCount: model.noteCount,
    totalBeats: model.totalBeats,
    pitchClasses: {
      uniqueCount: model.pitchClassAnalysis.uniqueCount,
      totalNotes: model.pitchClassAnalysis.totalNotes,
      counts: model.pitchClassAnalysis.counts,
      active: model.pitchClassAnalysis.pitchClasses,
    },
    intervalSpectrum: {
      totalPairs: model.intervalSpectrum.totalPairs,
      consonantPairs: model.intervalSpectrum.consonantPairs,
      dissonantPairs: model.intervalSpectrum.dissonantPairs,
      consonantPercent: model.intervalSpectrum.consonantPercent,
      spectrum: model.intervalSpectrum.spectrum,
    },
    filterStats: Object.fromEntries(
      Object.entries(model.filterStats).map(([key, stats]) => [
        key,
        {
          matchedBeats: stats.matchedBeats,
          totalBeats: stats.totalBeats,
          percent: stats.percent,
          intervalBreakdown: stats.intervalBreakdown,
        },
      ])
    ),
    chordTrajectory: model.trajectory.map((b) => ({
      beat: b.beat,
      label: b.label,
      activeVoices: b.activeVoices,
      pitchClasses: b.pitchClasses,
      intervalCount: b.intervalCount,
      hasStrongConsonance: b.hasStrongConsonance,
      hasDissonance: b.hasDissonance,
      isCadence: b.isCadence,
      isSubjectEntry: b.isSubjectEntry,
      dominantCategory: b.dominantCategory,
    })),
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function round1(v) { return Math.round(v * 10) / 10; }
