/**
 * ChromaFugue ADSR Envelope Timing
 * Pure computation module: computes Web Audio gain-envelope event times
 * for a note. Zero dependencies. Fully deterministic. No DOM access.
 *
 * The release ramp spans exactly `release` seconds and ends at the
 * note's notated end whenever the note is long enough to hold a sustain
 * phase. Very short notes compress the release ramp but keep every
 * automation event strictly ordered, so scheduling never goes backwards
 * in time and the stop stays click-free.
 */

/** Minimum release ramp span in seconds; guarantees ordered events. */
const MIN_RELEASE_SPAN = 0.005;

/**
 * Compute ADSR envelope event times as offsets (seconds) from note start.
 *
 * @param {number} duration - notated note duration in seconds
 * @param {number} attack - attack ramp time in seconds
 * @param {number} release - release ramp time in seconds
 * @returns {{attackEnd: number, releaseStart: number, releaseEnd: number}}
 *   attackEnd:   offset where the attack ramp reaches peak gain
 *   releaseStart: offset where the peak hold ends and the release begins
 *   releaseEnd:  offset where the release ramp reaches zero
 *   Always satisfies 0 <= attackEnd <= releaseStart < releaseEnd.
 */
export function computeAdsrTimes(duration, attack, release) {
  const d = Number.isFinite(duration) ? Math.max(0, duration) : 0;
  const a = Number.isFinite(attack) ? Math.max(0, attack) : 0;
  const r = Number.isFinite(release) ? Math.max(0, release) : 0;

  const attackEnd = a;
  // Hold the peak until `release` seconds before the notated end, but
  // never before the attack completes.
  const releaseStart = Math.max(a, d - r);
  // End the release at the notated end whenever possible, so a
  // full-length note releases for exactly `release` seconds (older
  // code ramped for 2 * release and ended at duration + release).
  // Very short notes fall back to a minimal ordered ramp.
  const releaseEnd = Math.max(d, releaseStart + MIN_RELEASE_SPAN);

  return { attackEnd, releaseStart, releaseEnd };
}
