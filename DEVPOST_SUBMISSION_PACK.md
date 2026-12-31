# ChromaFugue - InnovArt 2027 Submission Pack

**Hack Day:** InnovArt 2027: Art and Technology Hack Day
**Devpost:** https://innovart2027.devpost.com/
**Deadline:** January 2, 2027 at 11:00 AM CST
**Live Demo:** https://aariv.xyz/chromafugue/
**Repo:** https://github.com/draarivpatel-ui/chromafugue
**Demo Video:** https://youtu.be/SKWR8u6oNAc

What does a stained glass window sound like? Pick one, press Play, and hear its colors become four voices.

What does a stained glass window sound like?

Try it. Open https://aariv.xyz/chromafugue/, choose Cathedral Stained Glass Fugue and press Play. The app reads the picture ring by ring, starting in the middle. The colors and contrast in each ring become the first notes, and then the other three voices come in one after another.

Now change only the Scale, from Baroque Minor to Pentatonic Major. The picture stays the same, but the share of notes that sound smooth together goes from 52% to 86%. You can see it change in the Counterpoint Audit, and you can hear it.

The pictures are drawn by formulas from a seed number, not painted. The percentage only counts note pairs. Whether it sounds beautiful is up to you.

## Project Summary

ChromaFugue is a zero-backend, offline-first web application that generates mathematical art and sonifies it into polyphonic music. Four generative engines (Gray-Scott reaction-diffusion, Lloyd-relaxed Voronoi, L-system botany, Fourier epicycles) produce visuals from a seeded PRNG. An optical scanner reads luminance, contrast, symmetry, and hue from the artwork per beat, mapping them to a 4-voice score (bass, pad, melody, bell) quantized to five musical scales. The default fugal imitative counterpoint engine builds a melodic subject from the hue (60%) and contrast (40%) of the first four scan bands (rings from the middle; rows in Kyoto and Bauhaus), then brings in staggered voice entries (0, 2, 4, 6 beats) with a diatonic (tonal) answer at the perfect fifth, where the tonic transposes an exact 7 semitones (+4 scale degrees in 7-note scales, +3 in 5-note scales) and individual notes follow the active scale, plus a complementary countersubject. The exposition is deterministic and algorithmic. A rule-based parallel-perfect avoidance pass in composeFugalScore nudges generative countersubject and free-counterpoint notes by scale degrees until zero parallel perfect fifths or octaves remain on the shared integer beat grid, while the subject, tonal answer, and octave-displaced entries are never altered. All 6 default presets verify at zero parallel perfects. The live Counterpoint Audit and Voice Leading Inspector consume a single shared detection helper on a shared integer beat grid, so both panels always report identical parallel-perfect counts. Real-time telemetry computes Shannon color entropy, palette harmony, symmetry indices, rule-of-thirds balance, consonance ratio, and an FNV-1a fingerprint proving deterministic reproduction.

## Originality Statement

All code, algorithms, visual designs, and musical mappings in ChromaFugue are original work created for this hack day. No external libraries, frameworks, CDN resources, fonts, audio files, or image assets are used. Every visual is procedurally generated from mathematical algorithms. Every sound is synthesized in real time via the Web Audio API. The MIDI file encoder, SVG vector exporters, and telemetry algorithms are implemented from scratch in vanilla JavaScript.

The Gray-Scott reaction-diffusion model is a well-known mathematical system (published by Gray and Scott in 1984). Our implementation, rendering, color mapping, and interactive seed-painting are original. The Voronoi, L-system, and Fourier epicycle engines are standard mathematical concepts implemented originally for this project. The optical-to-harmonic mapping from visual features to musical notes is a novel design created for ChromaFugue.

## AI Disclosure

AI coding tools wrote most of the code and tests.

## Technical Highlights

- **Zero backend**: All computation happens client-side. No server, no database, no API calls.
- **Zero build step**: Plain HTML, CSS, and ES modules. No bundler, no transpiler, no npm dependencies.
- **Zero external URLs**: No CDN, no external fonts, no external images or audio. Fully self-contained.
- **Offline-first**: Service worker caches all assets for full offline functionality after first visit.
- **Fully deterministic**: Seeded mulberry32 PRNG ensures byte-identical reproduction. FNV-1a fingerprint proves it.
- **1431 unit tests**: Comprehensive test coverage of all engines, scales, exports, telemetry, fugal counterpoint, regression guards, WCAG 2.5.8 target size compliance, gallery poster SVG export, shareable link hash round-trip, interactive score strip model builder, beat-column inspection, XML escaping, preset-hash invariance, 4-voice mute/solo mixer, live counterpoint rule audit, Tonnetz harmonic orbit, live SATB playhead sync, exhibition plate SVG export, counterpoint voice leading inspector, pure-ASCII guards, playhead preservation across mixer and voice leading toggles, WCAG AA mute button contrast in both themes, Web Audio limiter gain staging, audition guard during playback, cross-module counterpoint agreement across both analysis panels, ADSR release envelope timing, demo video URL parity, rule-based parallel-perfect avoidance, honest music-theory copy, SW v22 scope, 4-voice choir solo/mute strip with live stained-glass spotlight, seamless pill-toggle playback continuity, modifier-key shortcut safety, P8/P1 octave-unison distinction, all-pairs consonance classification, distinct screen-reader state labels, share-link hardening against hostile lsystem iteration counts, sonify beats bounds, fitToVoiceRange non-finite guards, and post-hardening preset bit-exactness re-verification.
- **PWA**: Installable as a progressive web app with manifest and service worker (chromafugue-v22-static).
- **Gallery Poster Export**: Museum-ready 1200x1600 framed poster SVG with exact Sutherland-Hodgman Voronoi vector geometry and a typographic colophon strip. Fully self-contained vector, XML-escaped, zero external fonts.
- **Interactive 4-Voice Counterpoint Score Strip**: A crisp, color-coded SVG piano-roll that renders the deterministic 4-voice score (Bass, Pad, Melody, Bell) with voice legend, scale name, note pitch/beat grid, and active-step highlight synchronized to the scanhead. Click any beat column to inspect exact note pitches plus luminance/hue/contrast/symmetry readout. One-click Export Score SVG. Built with safe createElementNS DOM APIs, works offline, degrades cleanly with prefers-reduced-motion.
- **Interactive 4-Voice SATB Mute/Solo Mixer + Live Counterpoint Rule Audit**: Per-voice mute and solo toggles labeled Soprano, Alto, Tenor, and Bass, with a live audit readout showing consonance ratio, parallel fifth and octave counts, voice range spans, and unique pitch-class count. The audit reports real parallel fifth and octave counts (zero across all 6 default presets thanks to the rule-based avoidance pass in the fugal composer). Mixer state shapes playback and the audit only; the canonical score and MIDI export are never altered by mute or solo.
- **Interactive 12-Pitch-Class Circle-of-Fifths Harmonic Orbit + Interval Spectrum SVG**: A real-time Tonnetz analysis of the active fugue score rendered as a 12-pitch-class circle-of-fifths SVG. Chord polygons connect concurrent voices at each beat, an interval spectrum classifies every semitone interval, five beat-highlight filters (all at least 44x44px) isolate strong consonances, cadences, dissonant tension, and subject entries, harmonic analysis exports as JSON, and the orbit is included in the 1-page Letter and A4 print layout.
- **Live SATB Playhead Sync across Score Strip and Tonnetz Orbit**: When playing or manually scrubbing, the active beat column on the score strip and the active pitch-class nodes on the Tonnetz harmonic orbit update simultaneously. An accessible beat scrubber (Prev/Next buttons, all at least 44x44px) steps through beats one at a time. The sync respects the SATB Mute/Solo mixer and honors prefers-reduced-motion. Pure safe DOM and createElementNS SVG updates, zero Math.random(), zero external URLs, WCAG AA contrast in both themes.
- **Exhibition Plate SVG Export**: One-click download of a museum-grade 1200x1600 SVG plate pairing the generative artwork geometry, Tonnetz harmonic orbit fingerprint, preset title (standing alone, no eyebrow, no tagline), counterpoint consonance ratio, voice-range summary, and seed FNV-1a fingerprint. Strictly pure-ASCII output with zero em/en dashes.
- **Counterpoint Voice Leading Inspector**: A toggleable motion overlay on the score strip that classifies all 6 SATB voice pairs per beat transition into 5 species-counterpoint motion types (contrary, oblique, similar, parallel, static), each color-coded on the score strip. Computes a counterpoint quality score (0-100), detects parallel perfect fifths/octaves and cadence resolutions, and shows per-transition and overall summary readouts. Its parallel-perfect detection shares one helper (src/engine/counterpoint.js) with the Counterpoint Audit, so both panels report identical counts on every preset. Respects the SATB mixer and syncs with the live playhead. Built with safe DOM APIs, zero Math.random(), zero external URLs.
- **Shareable Composition Links**: Zero-backend `#fugue=...` URL hash encoding the artwork and score settings, including up to 128 taps on the glass or reaction-diffusion canvas. Larger drawings remain editable and exportable. Copy Link reports the limit instead of copying an incomplete link. Strict whitelist parsing, clean numeric clamping, silent malformed-hash dismissal, engine params scoped to the declared engine, and lsystem ink/paper/wash render options included. Judges and artists can share exact reproducible states via URL alone.
- **4-Voice Choir Solo/Mute Strip + Live Stained-Glass Voice Spotlight**: An interactive color-coded choir control strip under the transport bar with four tactile voice pills (Soprano, Alto, Tenor, Bass) filled with stained-glass pigment colors plus an All-voices restore pill. Click to solo (or mute via the Mode toggle), Shift+click for the opposite action, keyboard shortcuts 1-4 toggle voices and 0 restores all. Click-free 15ms Web Audio gain ramps per voice. Muted voices dim the canvas while soloed voices trigger a warm golden bloom. A live interval/consonance readout computed from real active note pitches at the playhead shows labels like "P5 · Consonant" or "m7 · Tension". Fully additive: solo/mute never alters the canonical score, MIDI export, or FNV-1a fingerprints.

## Measured Telemetry Across All 6 Presets

All values below are real measurements from the deterministic default pipeline (fugal counterpoint mode, 480x480 for Voronoi/L-System/Epicycles, 240x240 for Reaction-Diffusion). Run `node scripts/measure.mjs` and `node --test` to verify reproducibility.

| Preset | Engine | Scale | Entropy (bits) | Harmony | Symmetry | Consonance | Notes | MIDI bytes | FNV-1a |
|---|---|---|---|---|---|---|---|---|---|
| Cathedral Stained Glass Fugue | Voronoi | Baroque Minor | 7.27 | 100 (complementary) | 80 | 52% | 35 | 357 | `16f2540d` |
| Coral Reef Pulse | Reaction-Diffusion | Lydian | 6.23 | 100 (complementary) | 86 | 76% | 35 | 356 | `ccec463a` |
| Kyoto Ink Botanical Etude | L-System | Hirajoshi | 2.84 | 36 (split-complementary) | 89 | 85% | 44 | 429 | `e5f85061` |
| Celestial Epicycle Waltz | Epicycles | Pentatonic Major | 2.17 | 100 (complementary) | 96 | 92% | 28 | 295 | `7a691abf` |
| Aurora Labyrinth Nocturne | Reaction-Diffusion | Dorian | 6.21 | 100 (complementary) | 91 | 83% | 35 | 359 | `b7b4f80d` |
| Bauhaus Geometric Canon | Voronoi | Pentatonic Major | 6.68 | 100 (complementary) | 83 | 97% | 35 | 358 | `5d595333` |

### Telemetry Metric Definitions

- **Entropy (bits)**: Shannon entropy of the 12-bit quantized color histogram (4 bits per RGB channel, 4096 bins). Range: 0 to 12 bits. Higher = more color diversity.
- **Harmony (0-100)**: Best match against complementary, triadic, analogous, and split-complementary hue templates, plus a richness bonus for number of dominant hues.
- **Symmetry (0-100)**: Average of bilateral (mirror across vertical axis) and radial (180-degree point reflection) symmetry indices. Each computed as `1 - mean_absolute_luminance_difference`.
- **Consonance (%)**: Percentage of simultaneous note pairs forming consonant intervals (unison, minor/major third, fourth, fifth, minor/major sixth, octave). Onset-aligned: notes are grouped by start beat at half-beat resolution, so a pair is counted when both notes begin on the same beat slice; sustained overlaps across different start beats are not counted.
- **FNV-1a**: 32-bit FNV-1a hash of the raw RGBA pixel buffer. Identical seeds produce identical hashes.

## Architecture Diagram

```
User Input (seed, engine, palette, scale)
         |
         v
  +-------------+     +-------------+     +-------------+     +-------------+
  | Reaction-   |     |  Voronoi    |     |  L-System   |     |  Epicycles  |
  | Diffusion   |     |  Tessellation|    |  Grammar    |     |  Phasors    |
  +------+------+     +------+------+     +------+------+     +------+------+
         |                   |                   |                   |
         +-------------------+-------------------+-------------------+
                                 |
                                 v
                    +---------------------------+
                    |  RGBA Pixel Buffer        |
                    |  (Uint8ClampedArray)      |
                    +------------+--------------+
                                 |
              +------------------+------------------+
              |                                     |
              v                                     v
    +---------------------+               +---------------------+
    |  Optical Scanner    |               |  Telemetry Engine   |
    |  (radial/scanline)  |               |  (entropy, harmony, |
    |  feature extraction |               |   symmetry, thirds) |
    +----------+----------+               +----------+----------+
              |                                     |
              v                                     |
    +---------------------+                         |
    |  Scale Quantizer    |                         |
    |  (5 scales, 4 voices|                         |
    +----------+----------+                         |
              |                                     |
              v                                     |
    +---------------------+                         |
    |  Note Events        |                         |
    |  (MIDI, velocity,   |                         |
    |   duration, channel)|                         |
    +----------+----------+                         |
              |                                     |
              +------------------+------------------+
                                 |
                                 v
                    +---------------------------+
                    |  Outputs:                 |
                    |  - Web Audio playback     |
                    |  - PNG / SVG / MIDI / JSON|
                    |  - FNV-1a fingerprint     |
                    +---------------------------+
```

## Test Coverage

```
1431 tests passing (0 failures)

Coverage areas:
- Artwork tap selection, drawing and listening modes, pitch contours, score export spacing and overlapping voice motion
- PRNG determinism and distribution (mulberry32, FNV-1a, stable stringify)
- Color utilities (HSL/RGB conversion, luminance, palettes)
- Reaction-diffusion (bounds, finiteness, determinism, mass stability, paint seeds, v-range normalization)
- Voronoi (label validity, Lloyd relaxation convergence, extra seeds, borders, balanced cell ratios)
- L-system (string expansion, segment structure, determinism, taper, brackets, leaf generation)
- Epicycles (frequency/amplitude/phase validity, path closure, determinism, harmonic richness)
- Scale quantization (every emitted note belongs to the chosen scale, all 5 scales)
- Diatonic transposition (scale-degree movement: +4 degrees in 7-note scales, +3 in 5-note scales, landing an exact perfect fifth from the tonic; octave wrap, roundtrip inversion, in-scale guarantee)
- Feature extraction (radial and scanline modes, luminance/contrast/symmetry bounds)
- Score composition (voice ranges, velocity bounds, determinism, sorting)
- Fugal counterpoint (staggered voice entries V1<V2<V3<V4, diatonic tonal answer with the tonic verified at an exact 7-semitone perfect fifth for all 5 scales and every answer note guaranteed in-scale, subject/answer pitch-class match, voice range compliance, determinism, small-beat-count grace)
- Consonance analysis (interval classification, edge cases)
- Shannon entropy (0 for uniform, 1 bit for 2 colors, 2 bits for 4 colors, upper bound)
- Palette harmony (complementary/analogous detection, achromatic handling)
- Symmetry index (bilateral mirror, radial point-reflection, bounds)
- Rule of thirds (weight distribution, center vs thirds balance)
- MIDI binary format (MThd/MTrk headers, VLQ encoding, track length, determinism)
- MIDI stuck-note regression (an independent binary MIDI parser that shares no code with the exporter asserts zero overlapping same-channel same-pitch pairs, zero unclosed notes, and zero unmatched Note Offs across all 6 presets in both fugal and parallel modes at the preset default seed plus seeds 62 and 158, plus serialization-boundary edge cases: same-start dedup keeping the longer note, overlap clamping with a one-tick minimum, Note Off strictly before Note On at the same tick, chained overlaps, zero-duration notes, and input-score immutability)
- SVG export (valid markup, deterministic output, exact Voronoi polygons via half-plane clipping)
- Gallery poster SVG (1200x1600 structure, XML escaping, metadata accuracy, exact polygon geometry, zero external URLs, deterministic output)
- Composition JSON (structure, deterministic hash, XSS-safe serialization)
- Shareable link hash (encode/decode round-trip for all 4 engines and all 6 presets, out-of-range clamping, malformed-hash resilience, unknown-key tolerance, invalid enum rejection, engine params scoped per declared engine so a hash can never set another engine's params regardless of key order, and lsystem render options inkColor/paperColor/washiWash encoded as validated color triplets and clamped numbers)
- All 6 presets (generation, sonification, telemetry, fingerprint reproducibility)
- Regression guards (Voronoi polygon export, Kyoto lushness, Coral entropy, Celestial coverage, Lloyd balance, click-free audio)
- Full pipeline determinism (same seed = same fingerprint = same MIDI bytes)
- 4-voice mute/solo mixer (SATB voice mapping, mute/solo toggle semantics, solo-clears-mute and mute-clears-solo rules, audibility maps, audible-note filtering, state serialization round-trip, reset, input immutability)
- Live counterpoint rule audit (consonance ratio interval classification, parallel fifth/octave detection in similar versus contrary motion, per-voice and total range spans, unique pitch-class count, deterministic single-line readout formatting)
- Tonnetz harmonic orbit (pitch-class counts, interval spectrum classification for all 12 semitone classes, beat-by-beat chord trajectory with cadence and subject-entry detection, five filter categories with computed percentages, chord edges at beat, deterministic model building, SVG serializer with XML escaping and light/dark themes, harmonic analysis JSON structure, WCAG AA contrast in both themes)
- WCAG 2.5.8 target size (desktop #fugal-toggle >= 24px, mobile >= 44px, :focus-visible present, SW cache v22 parity)
- Interactive score strip (model builder structure, 4 voice lanes in order, note rectangle validity, beat column coverage, bar line flags, determinism, empty/null score graceful handling)
- Beat-column inspection (text readout, feature readout, out-of-range clamping, notes-by-voice listing, determinism, hit-testing at x coordinates)
- Score strip SVG serializer (valid SVG, voice legend labels, scale/tempo info, note rectangles, XML escaping of malicious input, active-beat highlight, determinism, zero external URLs)
- XML escaping (ampersand, angle brackets, quotes, combined malicious input, benign text passthrough)
- MIDI pitch name conversion (middle C, A4 reference, sharps, low bass, high bell)
- Preset hash invariance (all 6 FNV-1a fingerprints byte-identical: 16f2540d, ccec463a, e5f85061, 7a691abf, b7b4f80d, 5d595333)
- MIDI byte-count invariance (357, 356, 429, 295, 359, 358 bytes)
- Consonance metric invariance (52%, 76%, 85%, 92%, 83%, 97%)
- Playhead preservation across mixer and voice leading toggles (clampPreservedBeat unit tests for in-range preservation, out-of-range clamping, fractional flooring, and empty-score edge cases; app.js wiring checks for mute, solo, reset, and voice leading toggle handlers; score regeneration still resets the playhead)
- WCAG AA active mute button contrast (ratios computed from the actual styles.css custom properties and rule declarations, asserted >= 4.5:1 and >= 5.5:1 in both dark and light themes, regression guard against hardcoded white text)
- Web Audio gain staging (0.22 per-voice peak gain constant, DynamicsCompressorNode limiter wired between the master and delay-wet paths and the destination, gentle limiter settings, worst-case 4-voice plus delay feedback peak verified below 0 dBFS after limiting, default-volume peak below 1.0 even before limiting)
- Audition guard (auditionBeat no-ops as its first statement during active playback so score strip clicks never layer duplicate voices, while scrubbing still moves the playhead)
- SW v22 scope (chromafugue-v22-static cache name, no v16 reference, mixer.js, audit.js, tonnetz.js, playhead.js, exhibition.js, voiceleading.js, counterpoint.js, envelope.js, and choir.js precache, chromafugue- prefix scoping, ignoreSearch: true, synchronous event.waitUntil())
- Counterpoint voice leading inspector (motion classification for all 5 types with edge cases, voice leading analysis across all 6 SATB pairs, parallel perfect and hidden perfect detection, cadence resolution detection, model building with quality score normalization, deterministic output, input immutability, per-transition and summary readout formatting with pure-ASCII verification, SVG overlay generation with theme colors and mixer-aware filtering, XML escaping, WCAG AA contrast for all motion colors in both themes)
- Live SATB playhead sync (beat index resolution with float/NaN/Infinity clamping, previous/next beat stepping with boundary clamping, mixer-aware sounding pitch-class computation per beat, per-voice pitch-class maps with mute/solo filtering, unified playhead state with first/last beat flags, scrubber model with disabled-state logic and position labels, input immutability, determinism)
- Exhibition plate SVG export (pure-ASCII guard with throw on non-ASCII input, isPureAscii detection for em/en dashes and non-ASCII bytes, voice-range summary with SATB labels and semitone spans, Tonnetz orbit fingerprint SVG group with theme colors, 1200x1600 plate structure with standing-alone title, consonance ratio display, seed and FNV-1a fingerprint line, XML escaping of malicious input, light/dark theme colors, determinism, zero external URLs)
- Beat scrubber UI (index.html structure for scrubber container, prev/next buttons, position display, export-exhibition-plate button; app.js integration for syncTonnetzPlayhead, applyPlayheadBeat, updateScrubberUI, handleScrubberStep, exportExhibitionPlate; safe-DOM verification with zero innerHTML; styles.css 44px min-width/min-height tap targets, focus-visible, print hidden)
- WCAG AA contrast for new UI (scrubber button text and hover colors in both themes, scrubber position text, exhibition plate primary/dim/gold text in both themes)
- Cross-module counterpoint agreement (Counterpoint Audit and Voice Leading Inspector consume one shared detection helper in counterpoint.js and report identical parallel-perfect counts and detail records on all 6 presets; all 6 presets verify at zero parallel perfects after the rule-based avoidance pass; integer beat grid catches parallels that half-beat note boundaries fragment)
- ADSR release envelope timing (release ramp spans exactly the release time and ends at the notated end for full-length notes, short-note compression, strict event ordering for tiny notes, non-finite input safety, playNote wiring regression guard against the doubled-release bug)
- Demo video URL parity (live film linked in README and DEVPOST pack, zero stale or foreign YouTube IDs anywhere in docs or source)
- Honest music-theory copy (rule-based parallel-perfect avoidance with zero parallel perfects verified across all 6 presets in README, DEVPOST pack, and the UI audit note; onset-aligned consonance metric definition in both docs)
- 4-voice choir solo/mute strip (SATB voice descriptors with pigment colors and keyboard shortcuts, choir state machine with solo/mute pill activation, Shift+click mode inversion, All-voices restore, mode toggle, input immutability, solo-clears-mute and mute-clears-solo rules, keyboard shortcut resolution for keys 1-4 and 0 with null for unmapped/non-string input, live interval classifier for all 12 semitone classes with consonant/dissonant classification and octave compound folding, live sonority classifier from real active note pitches at the playhead with mixer-aware voice filtering and all-pairs dissonance reporting (falling back to outer-voice span when all pairs are consonant), stained-glass spotlight model with bloom/dim states and intensity scaling, format readout with zero em/en dashes, SW v16 parity with choir.js precache, app.js wiring for keyboard handler and per-voice gain routing with 15ms ramp, index.html choir strip structure, styles.css 44px tap targets and print hidden, choir module purity with zero DOM/Math.random/external URLs, preset fingerprint and MIDI byte invariance under all choir solo/mute states, live sonority integration on all 6 preset scores)
- Share-link hardening (crafted #fugue= hashes with hostile lsystem iteration counts are neutralized in three layers: share.js decode clamps lsystem iterations to the engine safe range 1..7 while other engines keep their valid ranges, app.js clamps engine params to the active engine slider bounds in generate() before any generator runs, and expandLSystem hard-caps iterations at 7 and the expanded string at 262144 chars; hashes with it=8000, it=16, it=22, NaN, or Infinity decode and expand in under 20ms with zero OOM, and explosive caller-supplied rules are length-capped)
- Infinite-loop guards (sonify and extractFeatures treat non-finite, non-positive, or over 256 beats as zero beats so beats=Infinity and beats=1e9 finish in under 20ms; fitToVoiceRange returns a finite in-range fallback on non-finite pitch or range inputs instead of looping forever)
- Post-hardening preset bit-exactness (all 6 FNV-1a fingerprints, counterpoint note SHA-256 hashes, note counts, MIDI byte counts, and MIDI SHA-256 hashes re-verified identical after the share-link and infinite-loop fixes, keeping the live demo film matched)
```

## Static Checks

`npm run check` runs 247 static checks (0 errors, 0 warnings). It validates:
- Syntax of all JS/MJS files via `node --check`
- Zero external runtime URLs in source
- Zero unseeded randomness (no `Math.random()`)
- Zero absolute filesystem paths
- Zero em-dashes or en-dashes in docs and UI
- 0-byte `.nojekyll` file
- MIT `LICENSE` present
- ES module named imports resolve correctly
- All required files exist
- `package.json` has `"type": "module"`, test/check scripts, zero dependencies
- Service worker uses `chromafugue-v22-static` with scoped `chromafugue-` cleanup
- Docs parity: DEVPOST_SUBMISSION_PACK.md and README.md reference the active SW cache name, agree on the exact total test count and static check count, list per-file test counts that sum to the total, and list every test file and engine module present on disk

## How to Run

```bash
# Clone and enter directory
cd chromafugue-innovart

# Run tests (1431 tests)
npm test

# Run static checks
npm run check

# Start local server
npm run serve
# Open http://localhost:8080
```

Or simply open `index.html` in any modern browser. No installation required.

## Files

```
chromafugue-innovart/
  index.html                  Studio UI
  styles.css                  Dark/light gallery theme
  sw.js                       Service worker (offline support, v22 cache)
  manifest.webmanifest        PWA manifest
  .nojekyll                   0-byte (for GitHub Pages)
  LICENSE                     MIT
  package.json                Test/check scripts, zero deps
  README.md                   Project documentation
  DEVPOST_SUBMISSION_PACK.md  This file
  src/
    app.js                    UI controller, Web Audio, exports
    engine/
      prng.js                 mulberry32, FNV-1a, utilities
      generators.js           4 generative art engines
      sonifier.js             Optical-to-harmonic synthesizer (fugal + parallel modes)
      harmony.js              Aesthetics telemetry
      presets.js              6 curated presets
      export.js               PNG/SVG/MIDI/JSON/Gallery Poster exporters
      share.js                #fugue= hash encode/decode for shareable links
      scorestrip.js           Interactive 4-voice score strip model + SVG serializer
      mixer.js                4-voice mute/solo mixer state machine (SATB labels)
      audit.js                Live counterpoint audit: consonance, parallel 5ths/8ves, ranges
      tonnetz.js              Tonnetz pitch-class harmonic orbit: analysis, model, SVG serializer
      playhead.js             Live SATB playhead sync: beat resolution, mixer-aware illumination, scrubber model
      exhibition.js           Exhibition plate SVG export: pure-ASCII museum-grade plate builder
      voiceleading.js         Counterpoint voice leading inspector: motion classification, quality score, SVG overlay
      counterpoint.js         Shared integer-beat-grid sampling and perfect-interval detection for audit.js and voiceleading.js
      envelope.js             Pure ADSR envelope event timing for Web Audio scheduling
      choir.js                4-voice choir solo/mute strip: state machine, keyboard shortcuts, live interval classifier, spotlight model
  tests/
    canvas-score.test.mjs     21 tests
    prng.test.mjs             42 tests
    generators.test.mjs       88 tests
    sonifier.test.mjs         94 tests
    harmony.test.mjs          39 tests
    presets-export.test.mjs   88 tests
    regression.test.mjs       24 tests
    midi-overlap.test.mjs     23 tests
    v41.test.mjs               8 tests
    v5.test.mjs               71 tests
    v6.test.mjs               81 tests
    v7.test.mjs              126 tests
    v8.test.mjs              137 tests
    v9.test.mjs              165 tests
    v10.test.mjs             154 tests
    v11.test.mjs              50 tests
    v12.test.mjs              56 tests
    v13.test.mjs              98 tests
    v14.test.mjs              39 tests
    v15.test.mjs              27 tests
  scripts/
    check.mjs                 Static analysis
    serve.mjs                 Dev server
    measure.mjs               Preset telemetry measurement
```

## Contact

Developer: draarivpatel-ui
Repository: https://github.com/draarivpatel-ui/chromafugue
