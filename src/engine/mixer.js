/**
 * ChromaFugue 4-Voice Mute/Solo Mixer
 * Pure state machine for per-voice mute and solo toggles.
 * Maps the internal voice ids (bass, pad, melody, bell) to the
 * classical SATB labels (Bass, Tenor, Alto, Soprano) used in the mixer UI.
 *
 * Zero dependencies. Fully deterministic. No DOM access.
 *
 * Voice mapping (low to high):
 *   bass   -> Bass    (--voice-bass-label)
 *   pad    -> Tenor   (--voice-pad-label)
 *   melody -> Alto    (--voice-melody-label)
 *   bell   -> Soprano (--voice-bell-label)
 */

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Mixer voice descriptors in SATB order (top to bottom in the UI). */
export const MIXER_VOICES = [
  { id: 'bell',   satb: 'Soprano', label: 'Soprano', colorVar: '--voice-bell-label',   stripLabel: 'Bell' },
  { id: 'melody', satb: 'Alto',    label: 'Alto',    colorVar: '--voice-melody-label', stripLabel: 'Melody' },
  { id: 'pad',    satb: 'Tenor',   label: 'Tenor',   colorVar: '--voice-pad-label',    stripLabel: 'Pad' },
  { id: 'bass',   satb: 'Bass',    label: 'Bass',    colorVar: '--voice-bass-label',   stripLabel: 'Bass' },
];

/** All internal voice ids. */
export const VOICE_IDS = MIXER_VOICES.map((v) => v.id);

// ---------------------------------------------------------------------------
// State machine
// ---------------------------------------------------------------------------

/**
 * Create the initial mixer state: all voices unmuted, none soloed.
 * @returns {{ muted: Record<string, boolean>, soloed: Record<string, boolean> }}
 */
export function createMixerState() {
  const muted = {};
  const soloed = {};
  for (const id of VOICE_IDS) {
    muted[id] = false;
    soloed[id] = false;
  }
  return { muted, soloed };
}

/**
 * Toggle mute for a voice. Muting a soloed voice clears its solo.
 * Pure: returns a new state object, does not mutate the input.
 *
 * @param {{ muted: Record<string, boolean>, soloed: Record<string, boolean> }} state
 * @param {string} voiceId
 * @returns {{ muted: Record<string, boolean>, soloed: Record<string, boolean> }}
 */
export function toggleMute(state, voiceId) {
  if (!VOICE_IDS.includes(voiceId)) return state;
  const muted = { ...state.muted, [voiceId]: !state.muted[voiceId] };
  const soloed = { ...state.soloed };
  // Muting a voice that is soloed clears the solo (cannot hear a muted solo).
  if (muted[voiceId] && soloed[voiceId]) {
    soloed[voiceId] = false;
  }
  return { muted, soloed };
}

/**
 * Toggle solo for a voice. Soloing a muted voice unmutes it first.
 * Pure: returns a new state object, does not mutate the input.
 *
 * @param {{ muted: Record<string, boolean>, soloed: Record<string, boolean> }} state
 * @param {string} voiceId
 * @returns {{ muted: Record<string, boolean>, soloed: Record<string, boolean> }}
 */
export function toggleSolo(state, voiceId) {
  if (!VOICE_IDS.includes(voiceId)) return state;
  const soloed = { ...state.soloed, [voiceId]: !state.soloed[voiceId] };
  const muted = { ...state.muted };
  // Soloing a muted voice unmutes it (a solo must be audible).
  if (soloed[voiceId] && muted[voiceId]) {
    muted[voiceId] = false;
  }
  return { muted, soloed };
}

/**
 * Reset all mutes and solos.
 * @returns {{ muted: Record<string, boolean>, soloed: Record<string, boolean> }}
 */
export function resetMixer() {
  return createMixerState();
}

// ---------------------------------------------------------------------------
// Effective audibility
// ---------------------------------------------------------------------------

/**
 * Compute whether a voice is effectively audible given the mixer state.
 * Rules:
 *   - If any voice is soloed, only soloed voices are audible.
 *   - Otherwise, a voice is audible unless it is muted.
 *
 * @param {{ muted: Record<string, boolean>, soloed: Record<string, boolean> }} state
 * @param {string} voiceId
 * @returns {boolean}
 */
export function isVoiceAudible(state, voiceId) {
  const anySolo = VOICE_IDS.some((id) => state.soloed[id]);
  if (anySolo) {
    return !!state.soloed[voiceId];
  }
  return !state.muted[voiceId];
}

/**
 * Compute the effective audibility map for all voices.
 * @param {{ muted: Record<string, boolean>, soloed: Record<string, boolean> }} state
 * @returns {Record<string, boolean>}
 */
export function audibilityMap(state) {
  const map = {};
  for (const id of VOICE_IDS) {
    map[id] = isVoiceAudible(state, id);
  }
  return map;
}

/**
 * Filter a score's notes to only those from audible voices.
 * Used for playback and for the live audit readout.
 * Does NOT affect MIDI export (which always uses the full score).
 *
 * @param {Array} notes - note events with a `voice` field
 * @param {{ muted: Record<string, boolean>, soloed: Record<string, boolean> }} state
 * @returns {Array} filtered notes
 */
export function filterAudibleNotes(notes, state) {
  const audible = audibilityMap(state);
  return notes.filter((n) => audible[n.voice]);
}

/**
 * Check whether the mixer is in its default state (nothing muted, nothing soloed).
 * @param {{ muted: Record<string, boolean>, soloed: Record<string, boolean> }} state
 * @returns {boolean}
 */
export function isMixerDefault(state) {
  return VOICE_IDS.every((id) => !state.muted[id] && !state.soloed[id]);
}

/**
 * Serialize mixer state to a compact string for share links.
 * Format: 4 chars for mute (1/0) + 4 chars for solo (1/0), in VOICE_IDS order.
 * @param {{ muted: Record<string, boolean>, soloed: Record<string, boolean> }} state
 * @returns {string} 8-character string
 */
export function serializeMixerState(state) {
  const m = VOICE_IDS.map((id) => (state.muted[id] ? '1' : '0')).join('');
  const s = VOICE_IDS.map((id) => (state.soloed[id] ? '1' : '0')).join('');
  return m + s;
}

/**
 * Parse a serialized mixer state string back into a state object.
 * Returns the default state if the string is malformed.
 * @param {string} str
 * @returns {{ muted: Record<string, boolean>, soloed: Record<string, boolean> }}
 */
export function parseMixerState(str) {
  const state = createMixerState();
  if (typeof str !== 'string' || str.length !== 8 || !/^[01]{8}$/.test(str)) {
    return state;
  }
  for (let i = 0; i < VOICE_IDS.length; i++) {
    state.muted[VOICE_IDS[i]] = str[i] === '1';
    state.soloed[VOICE_IDS[i]] = str[4 + i] === '1';
  }
  return state;
}
