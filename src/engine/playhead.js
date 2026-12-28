/**
 * ChromaFugue Live SATB Playhead Sync
 * Pure computation module: given a float beat position and the current
 * mixer state, computes which beat column to highlight on the score strip
 * and which pitch-class nodes to illuminate on the Tonnetz harmonic orbit.
 *
 * Zero dependencies. Fully deterministic. No DOM access. Additive only:
 * reads the canonical score and mixer state without altering either.
 *
 * Respects the v7 SATB Mute/Solo mixer: muted or soloed-out voices do not
 * contribute pitch classes to the orbit illumination.
 */

import { midiToPitchClass } from './tonnetz.js';
import { audibilityMap, VOICE_IDS } from './mixer.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Voice ids in low-to-high SATB order for deterministic iteration. */
export const PLAYHEAD_VOICE_ORDER = ['bass', 'pad', 'melody', 'bell'];

// ---------------------------------------------------------------------------
// Beat resolution
// ---------------------------------------------------------------------------

/**
 * Resolve a float beat position to a zero-based integer beat index.
 * Clamps to [0, totalBeats - 1].
 *
 * @param {number} beat - float beat position (e.g. 3.7)
 * @param {number} totalBeats - total number of beats in the score
 * @returns {number} zero-based beat index
 */
export function resolveBeatIndex(beat, totalBeats) {
  const total = Math.max(1, Math.floor(totalBeats) || 1);
  let b;
  if (Number.isNaN(beat)) {
    b = 0;
  } else if (beat === Infinity) {
    b = total - 1;
  } else if (beat === -Infinity) {
    b = 0;
  } else {
    b = Math.floor(beat);
  }
  return Math.max(0, Math.min(b, total - 1));
}

/**
 * Compute the previous beat index for step-back scrubbing.
 * Clamps at 0 (does not wrap).
 *
 * @param {number} currentBeat - current zero-based beat index
 * @returns {number} previous beat index
 */
export function prevBeatIndex(currentBeat) {
  return Math.max(0, Math.floor(currentBeat) - 1);
}

/**
 * Compute the next beat index for step-forward scrubbing.
 * Clamps at totalBeats - 1 (does not wrap).
 *
 * @param {number} currentBeat - current zero-based beat index
 * @param {number} totalBeats - total number of beats
 * @returns {number} next beat index
 */
export function nextBeatIndex(currentBeat, totalBeats) {
  const total = Math.max(1, Math.floor(totalBeats) || 1);
  return Math.min(total - 1, Math.floor(currentBeat) + 1);
}

/**
 * Clamp a preserved playhead beat into the valid range of a rebuilt score
 * strip. Returns -1 when no beat was selected (or the score has no beats),
 * otherwise the beat clamped to [0, totalBeats - 1]. Used when a re-render
 * must not reset the playhead (mixer mute/solo/reset toggles, voice leading
 * toggle) but the beat count may have changed since the beat was selected.
 *
 * @param {number} beat - previously selected beat index, or -1 for none
 * @param {number} totalBeats - beat count of the current score
 * @returns {number} preserved beat index, or -1 when there is nothing to preserve
 */
export function clampPreservedBeat(beat, totalBeats) {
  const total = Math.floor(totalBeats);
  if (!Number.isFinite(beat) || beat < 0 || !Number.isFinite(total) || total <= 0) {
    return -1;
  }
  return Math.min(Math.floor(beat), total - 1);
}

// ---------------------------------------------------------------------------
// Pitch-class illumination (mixer-aware)
// ---------------------------------------------------------------------------

/**
 * Compute the set of pitch classes sounding at a given beat, considering
 * only audible voices per the mixer state. Returns a sorted array of
 * unique pitch-class integers (0-11).
 *
 * A note sounds at beat b if startBeat <= b < startBeat + durationBeats.
 *
 * @param {Array} notes - note events with { voice, midi, startBeat, durationBeats }
 * @param {number} beat - zero-based beat index
 * @param {{ muted: Record<string, boolean>, soloed: Record<string, boolean> }} mixerState
 * @returns {number[]} sorted unique pitch classes sounding at this beat
 */
export function soundingPitchClassesAtBeat(notes, beat, mixerState) {
  const safeNotes = Array.isArray(notes) ? notes : [];
  const audible = audibilityMap(mixerState);
  const b = Math.floor(beat);
  const pcs = new Set();

  for (const n of safeNotes) {
    if (!audible[n.voice]) continue;
    if (n.startBeat <= b && b < n.startBeat + n.durationBeats) {
      pcs.add(midiToPitchClass(n.midi));
    }
  }

  return [...pcs].sort((a, b2) => a - b2);
}

/**
 * Compute per-voice pitch classes sounding at a given beat, considering
 * only audible voices. Returns a map of voiceId -> sorted pitch-class array.
 * Voices with no sounding notes are omitted.
 *
 * @param {Array} notes - note events
 * @param {number} beat - zero-based beat index
 * @param {{ muted: Record<string, boolean>, soloed: Record<string, boolean> }} mixerState
 * @returns {Record<string, number[]>} voiceId -> sorted pitch classes
 */
export function soundingVoicePitchClassesAtBeat(notes, beat, mixerState) {
  const safeNotes = Array.isArray(notes) ? notes : [];
  const audible = audibilityMap(mixerState);
  const b = Math.floor(beat);
  const result = {};

  for (const voiceId of PLAYHEAD_VOICE_ORDER) {
    if (!audible[voiceId]) continue;
    const pcs = new Set();
    for (const n of safeNotes) {
      if (n.voice !== voiceId) continue;
      if (n.startBeat <= b && b < n.startBeat + n.durationBeats) {
        pcs.add(midiToPitchClass(n.midi));
      }
    }
    if (pcs.size > 0) {
      result[voiceId] = [...pcs].sort((a, b2) => a - b2);
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// Unified playhead state
// ---------------------------------------------------------------------------

/**
 * Compute the complete playhead sync state for a given float beat position.
 * This is the single entry point used by app.js during both playback
 * animation and manual scrubbing. Pure and deterministic.
 *
 * @param {object} params
 * @param {number} params.beat - float beat position
 * @param {number} params.totalBeats - total beats in the score
 * @param {Array} params.notes - note events from the canonical score
 * @param {{ muted: Record<string, boolean>, soloed: Record<string, boolean> }} params.mixerState
 * @returns {{
 *   beatIndex: number,
 *   beatLabel: string,
 *   pitchClasses: number[],
 *   voicePitchClasses: Record<string, number[]>,
 *   activeVoiceCount: number,
 *   isFirstBeat: boolean,
 *   isLastBeat: boolean,
 * }} playhead sync state
 */
export function computePlayheadState({ beat, totalBeats, notes, mixerState }) {
  const beatIndex = resolveBeatIndex(beat, totalBeats);
  const total = Math.max(1, Math.floor(totalBeats) || 1);
  const pitchClasses = soundingPitchClassesAtBeat(notes, beatIndex, mixerState);
  const voicePitchClasses = soundingVoicePitchClassesAtBeat(notes, beatIndex, mixerState);

  return {
    beatIndex,
    beatLabel: String(beatIndex + 1),
    pitchClasses,
    voicePitchClasses,
    activeVoiceCount: Object.keys(voicePitchClasses).length,
    isFirstBeat: beatIndex === 0,
    isLastBeat: beatIndex === total - 1,
  };
}

// ---------------------------------------------------------------------------
// Scrubber model
// ---------------------------------------------------------------------------

/**
 * Build a scrubber model describing the step-control state for the UI.
 * Pure function: given the current beat and total, returns whether the
 * prev/next buttons should be disabled and what their target beats are.
 *
 * @param {number} currentBeat - current zero-based beat index
 * @param {number} totalBeats - total number of beats
 * @returns {{
 *   currentBeat: number,
 *   totalBeats: number,
 *   prevTarget: number,
 *   nextTarget: number,
 *   prevDisabled: boolean,
 *   nextDisabled: boolean,
 *   positionLabel: string,
 * }} scrubber model
 */
export function buildScrubberModel(currentBeat, totalBeats) {
  const total = Math.max(1, Math.floor(totalBeats) || 1);
  const current = resolveBeatIndex(currentBeat, total);
  const prevTarget = prevBeatIndex(current);
  const nextTarget = nextBeatIndex(current, total);

  return {
    currentBeat: current,
    totalBeats: total,
    prevTarget,
    nextTarget,
    prevDisabled: current === 0,
    nextDisabled: current === total - 1,
    positionLabel: `Beat ${current + 1} / ${total}`,
  };
}
