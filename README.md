# ChromaFugue

What does a stained glass window sound like? Pick one, press Play, and hear its colors become four voices.

What does a stained glass window sound like?

Try it. Open https://aariv.xyz/chromafugue/, choose Cathedral Stained Glass Fugue and press Play. The app reads the picture ring by ring, starting in the middle. The colors and contrast in each ring become the first notes, and then the other three voices come in one after another.

Now change only the Scale, from Baroque Minor to Pentatonic Major. The picture stays the same, but the share of notes that sound smooth together goes from 52% to 86%. You can see it change in the Counterpoint Audit, and you can hear it.

The pictures are drawn by formulas from a seed number, not painted. The percentage only counts note pairs. Whether it sounds beautiful is up to you.

Built for **InnovArt 2027: Art and Technology Hack Day**.

Live at: https://aariv.xyz/chromafugue/

Repo: https://github.com/draarivpatel-ui/chromafugue

Demo video: https://youtu.be/SKWR8u6oNAc

Devpost: https://innovart2027.devpost.com/

## Features

### Four Mathematical Generative Art Engines

| Engine | Description |
|---|---|
| **Reaction-Diffusion** | Gray-Scott PDE simulating chemical morphogenesis. Coral, mitosis, and labyrinth patterns. Click canvas to paint chemical seeds. |
| **Voronoi Stained Glass** | Lloyd-relaxed Voronoi tessellation with leaded-glass borders and jewel-tone palettes. Click canvas to drop focal seeds. |
| **L-System Ink** | Deterministic Lindenmayer grammar engine rendering botanical ink compositions with organic curl and stroke taper. |
| **Fourier Epicycles** | Rotating phasor chains summing N harmonic frequencies into luminous closed rose/orbit artwork with optional visible rings. |

### Optical-to-Harmonic Polyphonic Synthesizer

- Scans artwork radially or along scanlines to extract luminance, contrast, symmetry, and hue per beat
- Maps visual features to 4 voices: **bass**, **pad**, **melody**, **bell**
- 5 musical scales: Pentatonic Major, Dorian, Lydian, Hirajoshi, Baroque Minor
- Web Audio API playback with filtered triangle/sine/FM bell synths and stereo delay
- Audio starts only on user click, never autoplays
- Select **Hear a ring** on Cathedral and tap the center, then a corner. Each tap stops playback and previews the corresponding beat without editing the picture. Select **Add a cell** to draw again. Coral uses **Plant a seed**. Kyoto and Celestial listen on every tap. Kyoto reads horizontal bands from the top.

### Fugal Imitative Counterpoint (default ON)

The sonifier defaults to a deterministic algorithmic four-voice fugal exposition rather than parallel voice mapping:

- **Subject**: built from the hue (60%) and contrast (40%) of the first four scan bands (rings from the middle; rows in Kyoto and Bauhaus) (Voice 1, melody, beats 0-3)
- **Answer**: Voice 2 (pad) enters at beat 2 with the subject transposed up a perfect fifth. The tonic moves an exact 7 semitones (+4 scale degrees in 7-note scales, +3 in 5-note scales); individual notes follow diatonic (tonal) transposition within the active scale, preserving scale membership.
- **Countersubject**: Voice 1 continues with inverted melodic contour while Voice 2 states the answer
- **Staggered entries**: Voice 3 (bass) enters at beat 4 with the subject octave-displaced; Voice 4 (bell) enters at beat 6 with the answer octave-displaced
- Toggle **Fugal Imitation** off in the Music panel for parallel voice mapping

The answer is a diatonic (tonal) transposition: the tonic moves an exact 7-semitone perfect fifth (+4 scale degrees in 7-note scales, +3 in 5-note scales), while individual subject notes move by scale degrees within the active scale, so their semitone intervals vary (standard tonal-answer practice). Voice entry offsets (0, 2, 4, 6 beats), the exact tonic fifth, and in-scale membership are verified by unit tests.

Counterpoint guarantee: a deterministic rule-based avoidance pass (in composeFugalScore) nudges generative countersubject and free-counterpoint notes by scale degrees until zero parallel perfect fifths or octaves remain on the shared integer beat grid. The subject, tonal answer, and octave-displaced entries are never altered. All 6 default presets verify at zero parallel perfects. The live Counterpoint Audit and Voice Leading Inspector both consume the same detection helper (src/engine/counterpoint.js) on a shared integer beat grid, so their parallel-perfect counts always agree at zero.

### Aesthetics Telemetry

- **Shannon Color Entropy** (bits): measures color diversity
- **Palette Harmony Score** (0-100): detects complementary, triadic, analogous, split-complementary relationships
- **Symmetry Index** (0-100): bilateral (mirror) and radial (point-reflection) symmetry
- **Rule-of-Thirds Balance** (0-100): visual weight distribution
- **Harmonic Consonance Ratio** (%): fraction of simultaneous note pairs forming consonant intervals. Onset-aligned: notes are grouped by start beat at half-beat resolution, so a pair is counted when both notes begin on the same beat slice, not for every overlapping sustain
- **FNV-1a Fingerprint**: 32-bit hash proving exact seeded reproducibility

### Six Curated Presets

1. **Cathedral Stained Glass Fugue** (Voronoi + Baroque Minor)
2. **Coral Reef Pulse** (Reaction-Diffusion + Lydian)
3. **Kyoto Ink Botanical Etude** (L-System + Hirajoshi)
4. **Celestial Epicycle Waltz** (Fourier Epicycles + Pentatonic Major)
5. **Aurora Labyrinth Nocturne** (Reaction-Diffusion + Dorian)
6. **Bauhaus Geometric Canon** (Voronoi + Pentatonic Major)

### Interactive 4-Voice Counterpoint Score Strip

A crisp, color-coded SVG piano-roll strip that renders the deterministic 4-voice polyphonic score (Bass, Pad, Melody, Bell) generated from the active canvas artwork. Judges immediately see HOW luminance, hue, contrast, and symmetry map into real 4-voice counterpoint:

- **Voice legend**: color-coded Bass, Pad, Melody, Bell labels
- **Scale name + mode**: live readout of scale, root pitch, tempo, fugal/parallel mode, note count
- **Note pitch/beat grid**: bar lines every 4 beats, per-beat columns, pitch position within each voice lane
- During playback or beat inspection, a gold outline marks the sampled ring or horizontal band. The transport shows its hue and contrast alongside the resulting melody pitch. Reduced motion keeps the text and skips the overlay.
- **Pitch contours** use a separate range for each voice. Higher notes sit higher in their lane. Motion lines follow the lowest sounding pitch when notes overlap in one voice.
- **Click-to-inspect**: clicking any beat column shows exact note pitches plus luminance/hue/contrast/symmetry readout in pure `textContent`, and auditions that beat's notes
- **Export Score SVG**: one-click download of the score strip as a standalone, XML-escaped SVG file
- Built with safe `createElementNS` DOM APIs (zero raw `innerHTML`), works fully offline, degrades cleanly with `prefers-reduced-motion`

### 4-Voice Mute/Solo Mixer + Live Counterpoint Audit

Per-voice mute and solo toggles (SATB labels: Soprano, Alto, Tenor, Bass) with a live counterpoint audit readout showing consonance percentage, parallel fifth/octave counts, voice range spans, and unique pitch-class count. The audit samples the shared integer beat grid and reports real parallel fifth/octave counts (zero across all 6 default presets thanks to the rule-based avoidance pass). Mixer state respects playback and audit but never alters the canonical score or MIDI export.

### Interactive Tonnetz / Pitch-Class Harmonic Orbit

A 12-pitch-class Circle-of-Fifths SVG that analyzes the active fugue score in real time. Active pitch classes light up on the orbit, and chord polygon edges connect concurrent SATB voices at the selected beat. Five harmonic-highlight filter buttons (all >= 44x44px) let judges isolate specific musical moments:

- **All Beats**: shows the complete harmonic trajectory
- **Strong Consonances (P5/3rd)**: highlights beats with perfect fifths or thirds between voices
- **Cadence Beats**: highlights bar-end and final beats
- **Dissonant Tension**: highlights beats with seconds, tritones, or sevenths
- **Subject Entries**: highlights beats where fugal subject/answer entries occur

Each filter shows real computed percentages and a voice interval breakdown. Clicking any beat on the score strip updates the orbit to show that beat's chord polygon. Built with pure `createElementNS` (zero `innerHTML`), WCAG AA contrast in both light and dark themes, and included in the 1-page print colophon (Letter and A4).

### Live SATB Playhead Sync across Score Strip and Tonnetz Orbit

When playing or manually scrubbing, the active beat column on the score strip and the active pitch-class nodes on the Tonnetz harmonic orbit update simultaneously. A clean, accessible beat scrubber (Prev/Next buttons, all >= 44x44px tap targets) lets judges step through beats one at a time. The sync respects the v7 SATB Mute/Solo mixer (muted or soloed-out voices do not illuminate their pitch classes) and honors `prefers-reduced-motion: reduce`. Built with pure safe DOM and `createElementNS` SVG updates, zero `Math.random()`, zero external URLs, WCAG AA contrast in light and dark.

### Counterpoint Voice Leading Inspector

A toggleable motion overlay on the score strip that visualizes how each SATB voice pair moves between consecutive beats. Six voice pairs (Bass-Tenor, Bass-Alto, Bass-Soprano, Tenor-Alto, Tenor-Soprano, Alto-Soprano) are classified per beat transition into five species-counterpoint motion types, each color-coded on the score strip:

- **Contrary** (green): voices move in opposite directions, the gold standard of counterpoint
- **Oblique** (blue): one voice holds while the other moves
- **Similar** (gold): both voices move in the same direction by different intervals
- **Parallel** (red): both voices move in the same direction by the same interval, with automatic detection of parallel perfect fifths and octaves
- **Static** (gray, dashed): both voices hold the same pitch

The inspector computes a counterpoint quality score (0-100) weighting contrary and oblique motion positively and parallel motion negatively, detects cadence resolutions where dissonance resolves to consonance at barlines, and shows a per-transition readout plus an overall summary. Its parallel-perfect detection shares the single helper in src/engine/counterpoint.js with the Counterpoint Audit, so both panels report identical counts on every preset. The overlay respects the SATB mixer (muted voices show no motion lines), syncs with the live playhead, and is built with safe DOM APIs. Toggle it with the Voice Leading button in the score strip header.

### 4-Voice Choir Solo/Mute Strip + Live Stained-Glass Voice Spotlight

An interactive color-coded choir control strip placed directly under the transport bar. Four tactile voice pills (Soprano, Alto, Tenor, Bass), each filled with its stained-glass pigment color, plus an All-voices restore pill. Every pill is a minimum 44x44px tap target with WCAG AA contrast in both light and dark themes.

- **Click to solo** (default mode) or **click to mute** (toggle the Mode button). Shift+click always performs the opposite action.
- **Keyboard shortcuts**: keys 1, 2, 3, 4 toggle Soprano, Alto, Tenor, Bass respectively; key 0 restores all four voices. Shortcuts are ignored while typing in form fields.
- **Click-free Web Audio gain routing**: each voice routes through its own GainNode with a smooth 15ms linear ramp on every solo/mute change, so there are zero clicks or pops during live playback.
- **Live Stained-Glass Spotlight**: muted or soloed-out voices dim the canvas (CSS filter, zero pixel writes to the canonical artwork) while soloed/active voices trigger a warm golden bloom glow around the canvas frame.
- **Live interval/consonance readout**: computed directly from the real active note pitches at the playhead across all sounding voice pairs. Reports the dissonant voice pair whenever any sounding pair is dissonant, or the outer-voice span when all pairs are consonant, for example "P5 · Consonant | Bass-Soprano" or "m7 · Tension | Bass-Alto". Consonant intervals: P1, m3, M3, P4, P5, m6, M6, P8. Dissonant intervals: m2, M2, TT, m7, M7. Non-zero octaves report P8 and compound intervals fold to their simple equivalent.
- **Fully additive**: solo/mute affects only live playback gain and canvas highlight. The canonical score, exported MIDI bytes, and all 6 FNV-1a composition fingerprints remain 100% bit-exact identical. The choir strip shares the same underlying mixer state as the existing Voice Mixer panel, so the score strip, Tonnetz orbit, counterpoint audit, and voice leading inspector all stay in sync.

### Exhibition Plate SVG Export

One-click download of a museum-grade 1200x1600 SVG plate pairing the generative artwork geometry, Tonnetz harmonic orbit fingerprint, preset title (standing alone, no eyebrow, no tagline), counterpoint consonance ratio, voice-range summary, and seed FNV-1a fingerprint. Strictly pure-ASCII output with zero em/en dashes, XML-escaped text, and zero external references.

### Exports

- **PNG**: high-resolution (2x upscaled) artwork image
- **SVG**: vector export for Voronoi, L-System, and Epicycles engines
- **MIDI**: standard Type-0 binary `.mid` file built purely in JS, with stuck-note prevention at the serialization boundary (same-start duplicates deduplicated, overlapping same-channel same-pitch notes clamped so at most one note sounds per channel and pitch)
- **JSON**: deterministic composition with params, note events, telemetry, and hash
- **Gallery Poster**: 1200x1600 framed exhibition poster SVG with exact Voronoi vector geometry and a typographic colophon strip (palette, engine, polygon count, scale, root, tempo, fugal mode, answer interval, seed, fingerprint). Fully self-contained vector, XML-escaped text, zero external fonts.
- **Score SVG**: standalone export of the interactive 4-voice counterpoint score strip with voice legend, scale info, beat grid, and optional active-beat highlight. XML-escaped, zero external references.
- **Harmonic Analysis JSON**: deterministic export of the full Tonnetz analysis including pitch-class counts, interval spectrum, filter statistics, and beat-by-beat chord trajectory.
- **Exhibition Plate**: museum-grade 1200x1600 SVG plate pairing artwork geometry, Tonnetz orbit fingerprint, preset title (standing alone), consonance ratio, voice-range summary, and seed FNV-1a fingerprint. Strictly pure-ASCII, zero em/en dashes.
- **Copy Link**: zero-backend shareable `#fugue=...` URL hash encoding the artwork and score settings, including up to 128 taps on the glass or reaction-diffusion canvas. Larger drawings remain editable and exportable. Copy Link reports the limit instead of copying an incomplete link. Strict whitelist parsing, clean numeric clamping, silent malformed-hash dismissal, engine params scoped to the declared engine, lsystem ink/paper/wash render options included. L-system iterations are clamped to the engine safe range 1..7 at decode, again to slider bounds in the app before generation, and hard-capped in the expander (7 iterations, 262144 expanded chars), so a crafted link cannot freeze or crash a visitor's tab.

## Architecture

```
index.html              Studio UI shell
styles.css              Gallery dark/light theme, WCAG AA, reduced-motion
sw.js                   Service worker (chromafugue-v22-static, scoped chromafugue- cleanup)
manifest.webmanifest    PWA manifest
.nojekyll               0-byte file for static hosting
src/
  app.js                Main UI controller, Web Audio playback, exports
  engine/
    prng.js             mulberry32 PRNG, FNV-1a hash, stable stringify
    generators.js       4 generative art engines + color utilities
    sonifier.js         Feature extraction, scale quantization, fugal/parallel score composition
    harmony.js          Entropy, harmony, symmetry, rule-of-thirds telemetry
    presets.js          6 curated art-music presets
    export.js           MIDI binary, SVG vector, gallery poster, composition JSON, PNG upscale
    share.js            #fugue= hash encode/decode for zero-backend shareable links
    scorestrip.js       Interactive 4-voice counterpoint score strip model + SVG serializer
    mixer.js            4-voice mute/solo mixer state machine (SATB labels)
    audit.js            Live counterpoint audit: consonance, parallel 5ths/8ves, ranges
    tonnetz.js          Tonnetz pitch-class harmonic orbit: analysis, model, SVG serializer
    playhead.js         Live SATB playhead sync: beat resolution, mixer-aware pitch-class illumination, scrubber model
    exhibition.js       Exhibition plate SVG export: pure-ASCII museum-grade plate builder
    voiceleading.js     Counterpoint voice leading inspector: motion classification, quality score, SVG overlay
    counterpoint.js     Shared integer-beat-grid sampling and perfect-interval detection used by audit.js and voiceleading.js
    envelope.js         Pure ADSR envelope event timing for Web Audio scheduling
    choir.js            4-voice choir solo/mute strip: state machine, keyboard shortcuts, live interval classifier, stained-glass spotlight model
tests/                  1431 deterministic Node unit tests
scripts/
  check.mjs             Static analysis: syntax, URLs, determinism, dashes, docs parity
  serve.mjs             Zero-dependency dev server
  measure.mjs           Telemetry measurement for all 6 presets
```

## Quick Start

```bash
# Run tests (1431 tests)
npm test

# Run static checks
npm run check

# Start dev server
npm run serve
# Open http://localhost:8080
```

`npm test` runs 1431 unit tests and `npm run check` runs 247 static checks (0 errors, 0 warnings).

No build step. No dependencies. Open `index.html` directly or serve the folder.

## Determinism

All randomness flows from a seeded mulberry32 PRNG. The same seed and parameters always produce byte-identical artwork, identical note events, and the same FNV-1a fingerprint. This is verified by 1431 unit tests.

## Browser Support

Requires ES modules, Canvas 2D, and Web Audio API. Works in all modern browsers. Service worker enables offline use after first visit.

## AI Disclosure

AI coding tools wrote most of the code and tests. The full disclosure lives in DEVPOST_SUBMISSION_PACK.md.

## License

MIT. See [LICENSE](LICENSE).
