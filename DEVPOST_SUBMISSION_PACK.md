# ChromaFugue - InnovArt 2027 Submission Pack

**Hack Day:** InnovArt 2027: Art and Technology Hack Day
**Devpost:** https://innovart2027.devpost.com/
**Deadline:** January 2, 2027

## Project Summary

ChromaFugue is a zero-backend, offline-first web application that generates mathematical art and sonifies it into polyphonic music. Four generative engines (Gray-Scott reaction-diffusion, Lloyd-relaxed Voronoi, L-system botany, Fourier epicycles) produce visuals from a seeded PRNG. An optical scanner reads luminance, contrast, symmetry, and hue from the artwork per beat, mapping them to a 4-voice score (bass, pad, melody, bell) quantized to five musical scales. Real-time telemetry computes Shannon color entropy, palette harmony, symmetry indices, rule-of-thirds balance, consonance ratio, and an FNV-1a fingerprint proving deterministic reproduction.

## Originality Statement

All code, algorithms, visual designs, and musical mappings in ChromaFugue are original work created for this hack day. No external libraries, frameworks, CDN resources, fonts, audio files, or image assets are used. Every visual is procedurally generated from mathematical algorithms. Every sound is synthesized in real time via the Web Audio API. The MIDI file encoder, SVG vector exporters, and telemetry algorithms are implemented from scratch in vanilla JavaScript.

The Gray-Scott reaction-diffusion model is a well-known mathematical system (published by Gray and Scott in 1984). Our implementation, rendering, color mapping, and interactive seed-painting are original. The Voronoi, L-system, and Fourier epicycle engines are standard mathematical concepts implemented originally for this project. The optical-to-harmonic mapping from visual features to musical notes is a novel design created for ChromaFugue.

## AI Disclosure

This project was developed with AI assistance (Mistral Vibe, an AI coding agent). The AI contributed to code architecture, implementation, test writing, and documentation. All creative direction, parameter tuning, preset curation, and final decisions were made by the human developer. The AI did not copy code from external sources; all code was generated fresh for this project. We disclose this in the spirit of transparency and fair play.

## Technical Highlights

- **Zero backend**: All computation happens client-side. No server, no database, no API calls.
- **Zero build step**: Plain HTML, CSS, and ES modules. No bundler, no transpiler, no npm dependencies.
- **Zero external URLs**: No CDN, no external fonts, no external images or audio. Fully self-contained.
- **Offline-first**: Service worker caches all assets for full offline functionality after first visit.
- **Fully deterministic**: Seeded mulberry32 PRNG ensures byte-identical reproduction. FNV-1a fingerprint proves it.
- **318 unit tests**: Comprehensive test coverage of all engines, scales, exports, and telemetry.
- **PWA**: Installable as a progressive web app with manifest and service worker.

## Measured Telemetry Across All 6 Presets

All values below are real measurements from the deterministic pipeline at full resolution (480x480 for Voronoi/L-System/Epicycles, 240x240 for Reaction-Diffusion). Run `node --test` to verify reproducibility.

| Preset | Engine | Scale | Entropy (bits) | Harmony | Symmetry | Consonance | Notes | MIDI bytes | FNV-1a |
|---|---|---|---|---|---|---|---|---|---|
| Cathedral Stained Glass Fugue | Voronoi | Baroque Minor | 7.27 | 100 (complementary) | 80 | 67% | 36 | 368 | `c151749b` |
| Coral Reef Pulse | Reaction-Diffusion | Lydian | 1.08 | 45 (analogous) | 97 | 64% | 33 | 340 | `49f3efd8` |
| Kyoto Ink Botanical Etude | L-System | Hirajoshi | 0.26 | 45 (analogous) | 98 | 55% | 53 | 503 | `82084d2b` |
| Celestial Epicycle Waltz | Epicycles | Pentatonic Major | 0.63 | 100 (complementary) | 100 | 100% | 21 | 240 | `b203cc0e` |
| Aurora Labyrinth Nocturne | Reaction-Diffusion | Dorian | 4.74 | 100 (split-complementary) | 96 | 94% | 28 | 303 | `742b50b9` |
| Bauhaus Geometric Canon | Voronoi | Pentatonic Major | 6.57 | 100 (complementary) | 83 | 81% | 36 | 369 | `0ca8e2d2` |

### Telemetry Metric Definitions

- **Entropy (bits)**: Shannon entropy of the 12-bit quantized color histogram (4 bits per RGB channel, 4096 bins). Range: 0 to 12 bits. Higher = more color diversity.
- **Harmony (0-100)**: Best match against complementary, triadic, analogous, and split-complementary hue templates, plus a richness bonus for number of dominant hues.
- **Symmetry (0-100)**: Average of bilateral (mirror across vertical axis) and radial (180-degree point reflection) symmetry indices. Each computed as `1 - mean_absolute_luminance_difference`.
- **Consonance (%)**: Percentage of simultaneous note pairs forming consonant intervals (unison, minor/major third, fourth, fifth, minor/major sixth, octave).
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
318 tests passing (0 failures)

Coverage areas:
- PRNG determinism and distribution (mulberry32, FNV-1a, stable stringify)
- Color utilities (HSL/RGB conversion, luminance, palettes)
- Reaction-diffusion (bounds, finiteness, determinism, mass stability, paint seeds)
- Voronoi (label validity, Lloyd relaxation convergence, extra seeds, borders)
- L-system (string expansion, segment structure, determinism, taper, brackets)
- Epicycles (frequency/amplitude/phase validity, path closure, determinism)
- Scale quantization (every emitted note belongs to the chosen scale, all 5 scales)
- Feature extraction (radial and scanline modes, luminance/contrast/symmetry bounds)
- Score composition (voice ranges, velocity bounds, determinism, sorting)
- Consonance analysis (interval classification, edge cases)
- Shannon entropy (0 for uniform, 1 bit for 2 colors, 2 bits for 4 colors, upper bound)
- Palette harmony (complementary/analogous detection, achromatic handling)
- Symmetry index (bilateral mirror, radial point-reflection, bounds)
- Rule of thirds (weight distribution, center vs thirds balance)
- MIDI binary format (MThd/MTrk headers, VLQ encoding, track length, determinism)
- SVG export (valid markup, deterministic output, all 3 vector engines)
- Composition JSON (structure, deterministic hash)
- All 6 presets (generation, sonification, telemetry, fingerprint reproducibility)
- Full pipeline determinism (same seed = same fingerprint = same MIDI bytes)
```

## Static Checks

`npm run check` validates:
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
- Service worker uses `chromafugue-v1` cache prefix

## How to Run

```bash
# Clone and enter directory
cd chromafugue-innovart

# Run tests (318 tests)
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
  sw.js                       Service worker (offline support)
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
      sonifier.js             Optical-to-harmonic synthesizer
      harmony.js              Aesthetics telemetry
      presets.js              6 curated presets
      export.js               PNG/SVG/MIDI/JSON exporters
  tests/
    prng.test.mjs             48 tests
    generators.test.mjs       95 tests
    sonifier.test.mjs         78 tests
    harmony.test.mjs          35 tests
    presets-export.test.mjs   62 tests
  scripts/
    check.mjs                 Static analysis
    serve.mjs                 Dev server
```

## Contact

Developer: draarivpatel-ui
Repository: (local, pending push after review)
