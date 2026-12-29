/**
 * ChromaFugue 4-Voice Choir Solo/Mute Strip + Live Stained-Glass Spotlight
 * Pure computation module: per-voice solo/mute state machine with an
 * "All Voices" restore, keyboard shortcut mapping (1-4 toggle voice,
 * 0 restore all), a live harmonic-interval/consonance classifier computed
 * from the real active note pitches at the playhead, and a stained-glass
 * spotlight model that dims muted voices and blooms soloed/active voices.
 *
 * Zero dependencies. Fully deterministic. No DOM access. Additive only:
 * reads the canonical score and mixer state without altering either.
 * Solo/mute affects live playback gain and canvas highlight only; the
 * canonical score, MIDI export, and FNV-1a fingerprints are never touched.
 *
 * Voice mapping (internal id -> SATB label -> stained-glass pigment):
 *   bell   -> Soprano -> rose red
 *   melody -> Alto    -> gold amber
 *   pad    -> Tenor   -> sapphire blue
 *   bass   -> Bass    -> violet purple
 */

import { audibilityMap, VOICE_IDS, createMixerState, toggleMute, toggleSolo, resetMixer } from './mixer.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/**
 * Choir voice descriptors in SATB order (top to bottom in the strip UI).
 * Each voice carries its stained-glass pigment color for the pill and
 * spotlight, in both dark and light themes (WCAG AA verified).
 */
export const CHOIR_VOICES = [
  {
    id: 'bell',
    satb: 'Soprano',
    label: 'Soprano',
    shortcut: '1',
    pigment: '#e06c75',
    pigmentLight: '#a62d38',
    pillTextDark: '#1a1622',
    pillTextLight: '#ffffff',
  },
  {
    id: 'melody',
    satb: 'Alto',
    label: 'Alto',
    shortcut: '2',
    pigment: '#e8b04b',
    pigmentLight: '#7a5a05',
    pillTextDark: '#1a1622',
    pillTextLight: '#ffffff',
  },
  {
    id: 'pad',
    satb: 'Tenor',
    label: 'Tenor',
    shortcut: '3',
    pigment: '#5b8ec4',
    pigmentLight: '#24558a',
    pillTextDark: '#1a1622',
    pillTextLight: '#ffffff',
  },
  {
    id: 'bass',
    satb: 'Bass',
    label: 'Bass',
    shortcut: '4',
    pigment: '#9b7ede',
    pigmentLight: '#56389e',
    pillTextDark: '#1a1622',
    pillTextLight: '#ffffff',
  },
];

/** All choir voice ids in strip order. */
export const CHOIR_VOICE_IDS = CHOIR_VOICES.map((v) => v.id);

/** Keyboard shortcut map: key -> voice id (or 'all' for restore). */
export const CHOIR_SHORTCUTS = {
  '1': 'bell',
  '2': 'melody',
  '3': 'pad',
  '4': 'bass',
  '0': 'all',
};

/** Gain ramp time in seconds for click-free solo/mute transitions. */
export const CHOIR_GAIN_RAMP_SECONDS = 0.015;

// ---------------------------------------------------------------------------
// Interval names and consonance classification
// ---------------------------------------------------------------------------

/**
 * Interval name table indexed by semitones mod 12.
 * Uses standard music-theory abbreviations (P1, m2, M2, m3, M3, P4, TT,
 * P5, m6, M6, m7, M7, P8).
 */
export const INTERVAL_NAMES = [
  'P1',  // 0  unison
  'm2',  // 1  minor second
  'M2',  // 2  major second
  'm3',  // 3  minor third
  'M3',  // 4  major third
  'P4',  // 5  perfect fourth
  'TT',  // 6  tritone
  'P5',  // 7  perfect fifth
  'm6',  // 8  minor sixth
  'M6',  // 9  major sixth
  'm7',  // 10 minor seventh
  'M7',  // 11 major seventh
];

/** Consonant interval classes (semitones mod 12): P1, m3, M3, P4, P5, m6, M6, P8. */
export const CONSONANT_INTERVAL_CLASSES = new Set([0, 3, 4, 5, 7, 8, 9]);

/** Dissonant interval classes (semitones mod 12): m2, M2, TT, m7, M7. */
export const DISSONANT_INTERVAL_CLASSES = new Set([1, 2, 6, 10, 11]);

/**
 * Classify a harmonic interval (in semitones) by name and consonance.
 * The interval is normalized mod 12 so octave compound intervals fold
 * to their simple equivalent (e.g. 19 -> P5). Exact octaves (semis > 0
 * and semis % 12 === 0) are labeled P8 to distinguish them from true
 * unison (semis === 0 -> P1).
 *
 * @param {number} semitones - absolute semitone distance between two pitches
 * @returns {{ name: string, semitonesMod12: number, consonant: boolean, label: string }}
 */
export function classifyLiveInterval(semitones) {
  const rounded = Math.round(Math.abs(semitones));
  const s = ((rounded % 12) + 12) % 12;
  let name = INTERVAL_NAMES[s];
  // P2-3: distinguish exact octave (P8) from true unison (P1).
  if (rounded > 0 && rounded % 12 === 0) {
    name = 'P8';
  }
  const consonant = CONSONANT_INTERVAL_CLASSES.has(s);
  const label = consonant ? `${name} · Consonant` : `${name} · Tension`;
  return { name, semitonesMod12: s, consonant, label };
}

/**
 * Classify the live sonority at a beat across ALL active audible voice
 * pairs. Every sounding pair is classified; if any pair is dissonant the
 * overall sonority is honestly reported as Tension rather than falsely
 * Consonant (P2-4). When only one voice sounds, returns a single-voice
 * descriptor so the UI can show "Solo: <Voice> (single voice)" (P2-2).
 *
 * @param {Array} notes - note events with { voice, midi, startBeat, durationBeats }
 * @param {number} beat - zero-based beat index
 * @param {{ muted: Record<string, boolean>, soloed: Record<string, boolean> }} mixerState
 * @returns {{ name: string, consonant: boolean, label: string, pairVoices: string[], midiLow: number, midiHigh: number, singleVoice: string|null, allPairs: Array } | null}
 */
export function classifyLiveSonority(notes, beat, mixerState) {
  const safeNotes = Array.isArray(notes) ? notes : [];
  const audible = audibilityMap(mixerState);
  const b = Math.floor(beat);

  // Collect the sounding pitch per audible voice at this beat.
  const sounding = [];
  for (const n of safeNotes) {
    if (!audible[n.voice]) continue;
    if (n.startBeat <= b && b < n.startBeat + n.durationBeats) {
      sounding.push({ voice: n.voice, midi: n.midi });
    }
  }
  if (sounding.length === 0) return null;

  // P2-2: single audible voice -> return a descriptor for the solo readout.
  if (sounding.length === 1) {
    return {
      name: null,
      consonant: true,
      label: null,
      pairVoices: [sounding[0].voice],
      midiLow: sounding[0].midi,
      midiHigh: sounding[0].midi,
      singleVoice: sounding[0].voice,
      allPairs: [],
    };
  }

  // Sort by MIDI ascending so index 0 is lowest, last is highest.
  sounding.sort((a, b2) => a.midi - b2.midi);

  // P2-4: classify EVERY sounding pair, not just the outer voices.
  const allPairs = [];
  let anyDissonant = false;
  let worstPair = null;
  for (let i = 0; i < sounding.length; i++) {
    for (let j = i + 1; j < sounding.length; j++) {
      const low = sounding[i];
      const high = sounding[j];
      const semis = high.midi - low.midi;
      const classified = classifyLiveInterval(semis);
      allPairs.push({
        name: classified.name,
        consonant: classified.consonant,
        pairVoices: [low.voice, high.voice],
        midiLow: low.midi,
        midiHigh: high.midi,
        semitones: semis,
      });
      if (!classified.consonant) {
        anyDissonant = true;
        if (!worstPair) worstPair = allPairs[allPairs.length - 1];
      }
    }
  }

  // When any sounding pair is dissonant, report that dissonant pair directly
  // so the interval name and Tension verdict always agree (never "P8 · Tension").
  // When all pairs are consonant, report the outer-voice span.
  if (anyDissonant && worstPair) {
    return {
      name: worstPair.name,
      consonant: false,
      label: `${worstPair.name} · Tension`,
      pairVoices: worstPair.pairVoices,
      midiLow: worstPair.midiLow,
      midiHigh: worstPair.midiHigh,
      singleVoice: null,
      allPairs,
    };
  }

  const lowest = sounding[0];
  const highest = sounding[sounding.length - 1];
  const outerSemitones = highest.midi - lowest.midi;
  const outerClassified = classifyLiveInterval(outerSemitones);

  return {
    name: outerClassified.name,
    consonant: true,
    label: outerClassified.label,
    pairVoices: [lowest.voice, highest.voice],
    midiLow: lowest.midi,
    midiHigh: highest.midi,
    singleVoice: null,
    allPairs,
  };
}

// ---------------------------------------------------------------------------
// Choir strip state machine
// ---------------------------------------------------------------------------

/**
 * Create the initial choir strip state. Wraps the mixer state and adds
 * a mode flag: 'solo' means clicking a pill solos that voice, 'mute'
 * means clicking a pill mutes that voice. Shift+click always does the
 * opposite of the current mode.
 *
 * @param {string} [mode='solo'] - 'solo' | 'mute'
 * @returns {{ mixer: { muted: Record<string, boolean>, soloed: Record<string, boolean> }, mode: string }}
 */
export function createChoirState(mode = 'solo') {
  return {
    mixer: createMixerState(),
    mode: mode === 'mute' ? 'mute' : 'solo',
  };
}

/**
 * Handle a choir pill activation (click or keyboard shortcut).
 * In 'solo' mode a plain click toggles solo; Shift+click toggles mute.
 * In 'mute' mode a plain click toggles mute; Shift+click toggles solo.
 * The 'all' target restores every voice regardless of mode or shift.
 *
 * Pure: returns a new state object, does not mutate the input.
 *
 * @param {{ mixer: object, mode: string }} state
 * @param {string} target - voice id ('bell'|'melody'|'pad'|'bass') or 'all'
 * @param {boolean} [shiftKey=false] - whether Shift was held
 * @returns {{ mixer: object, mode: string }}
 */
export function activateChoirPill(state, target, shiftKey = false) {
  if (target === 'all') {
    return { ...state, mixer: resetMixer() };
  }
  if (!CHOIR_VOICE_IDS.includes(target)) return state;

  // Determine the effective action: shift inverts the current mode.
  const wantSolo = shiftKey ? state.mode === 'mute' : state.mode === 'solo';
  const mixer = wantSolo
    ? toggleSolo(state.mixer, target)
    : toggleMute(state.mixer, target);
  return { ...state, mixer };
}

/**
 * Toggle the choir strip mode between 'solo' and 'mute'.
 * @param {{ mixer: object, mode: string }} state
 * @returns {{ mixer: object, mode: string }}
 */
export function toggleChoirMode(state) {
  return { ...state, mode: state.mode === 'solo' ? 'mute' : 'solo' };
}

/**
 * Resolve a keyboard key to a choir target. Returns the voice id for
 * keys 1-4, 'all' for key 0, or null for unmapped keys.
 *
 * @param {string} key - the KeyboardEvent.key value
 * @returns {string | null}
 */
export function resolveChoirShortcut(key) {
  if (typeof key !== 'string') return null;
  return CHOIR_SHORTCUTS[key] || null;
}

// ---------------------------------------------------------------------------
// Stained-glass spotlight model
// ---------------------------------------------------------------------------

/**
 * Compute the stained-glass spotlight model for the canvas overlay.
 * For each voice: 'bloom' when audible (warm leading luminance), 'dim'
 * when muted or soloed-out. Also reports whether any solo is active and
 * the overall spotlight intensity (0-1) for the canvas glow overlay.
 *
 * @param {{ muted: Record<string, boolean>, soloed: Record<string, boolean> }} mixerState
 * @returns {{
 *   voices: Record<string, { state: 'bloom'|'dim', pigment: string, intensity: number }>,
 *   anySolo: boolean,
 *   activeCount: number,
 *   spotlightIntensity: number
 * }}
 */
export function computeSpotlightModel(mixerState) {
  const audible = audibilityMap(mixerState);
  const anySolo = VOICE_IDS.some((id) => mixerState.soloed[id]);
  const voices = {};
  let activeCount = 0;

  for (const v of CHOIR_VOICES) {
    const isAudible = audible[v.id];
    if (isAudible) activeCount++;
    voices[v.id] = {
      state: isAudible ? 'bloom' : 'dim',
      pigment: v.pigment,
      intensity: isAudible ? 1.0 : 0.15,
    };
  }

  // Overall spotlight: full when all 4 audible, scaled down as voices drop out.
  const spotlightIntensity = activeCount / CHOIR_VOICES.length;

  return { voices, anySolo, activeCount, spotlightIntensity };
}

/**
 * Format the live interval readout string for the choir strip.
 * Pure ASCII, no em/en dashes. Returns a placeholder when no sonority.
 * P2-1: dissonant sonorities are labeled honestly as "Tension" with no
 * blind "-> Resolving" suffix. P2-2: a single audible voice shows
 * "Solo: <VoiceName> (single voice)" instead of a generic placeholder.
 *
 * @param {{ name: string|null, consonant: boolean, label: string|null, pairVoices: string[], midiLow: number, midiHigh: number, singleVoice: string|null } | null} sonority
 * @returns {string}
 */
export function formatChoirIntervalReadout(sonority) {
  if (!sonority) return 'Play or scrub to hear the live interval.';

  // P2-2: single audible voice (e.g. one voice soloed during playback).
  if (sonority.singleVoice) {
    const voiceLabel = CHOIR_VOICES.find((v) => v.id === sonority.singleVoice)?.label || sonority.singleVoice;
    return `Solo: ${voiceLabel} (single voice)`;
  }

  const [low, high] = sonority.pairVoices;
  const lowLabel = CHOIR_VOICES.find((v) => v.id === low)?.label || low;
  const highLabel = CHOIR_VOICES.find((v) => v.id === high)?.label || high;
  // P2-1: no blind "-> Resolving"; dissonance is labeled honestly as Tension.
  return `${sonority.name} · ${sonority.consonant ? 'Consonant' : 'Tension'} | ${lowLabel}-${highLabel}`;
}
