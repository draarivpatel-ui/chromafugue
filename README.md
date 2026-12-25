# ChromaFugue

Generative art sonified into polyphonic music. Four mathematical engines create visuals, then an optical scanner converts them into a 4-voice polyphonic score. Zero backend, offline-first, fully deterministic.

Built for **InnovArt 2027: Art and Technology Hack Day**.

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

### Aesthetics Telemetry

- **Shannon Color Entropy** (bits): measures color diversity
- **Palette Harmony Score** (0-100): detects complementary, triadic, analogous, split-complementary relationships
- **Symmetry Index** (0-100): bilateral (mirror) and radial (point-reflection) symmetry
- **Rule-of-Thirds Balance** (0-100): visual weight distribution
- **Harmonic Consonance Ratio** (%): fraction of simultaneous note pairs forming consonant intervals
- **FNV-1a Fingerprint**: 32-bit hash proving exact seeded reproducibility

### Six Curated Presets

1. **Cathedral Stained Glass Fugue** (Voronoi + Baroque Minor)
2. **Coral Reef Pulse** (Reaction-Diffusion + Lydian)
3. **Kyoto Ink Botanical Etude** (L-System + Hirajoshi)
4. **Celestial Epicycle Waltz** (Fourier Epicycles + Pentatonic Major)
5. **Aurora Labyrinth Nocturne** (Reaction-Diffusion + Dorian)
6. **Bauhaus Geometric Canon** (Voronoi + Pentatonic Major)

### Exports

- **PNG**: high-resolution (2x upscaled) artwork image
- **SVG**: vector export for Voronoi, L-System, and Epicycles engines
- **MIDI**: standard Type-0 binary `.mid` file built purely in JS
- **JSON**: deterministic composition with params, note events, telemetry, and hash

## Architecture

```
index.html              Studio UI shell
styles.css              Gallery dark/light theme, WCAG AA, reduced-motion
sw.js                   Service worker (chromafugue-v1 cache prefix)
manifest.webmanifest    PWA manifest
.nojekyll               0-byte file for static hosting
src/
  app.js                Main UI controller, Web Audio playback, exports
  engine/
    prng.js             mulberry32 PRNG, FNV-1a hash, stable stringify
    generators.js       4 generative art engines + color utilities
    sonifier.js         Feature extraction, scale quantization, score composition
    harmony.js          Entropy, harmony, symmetry, rule-of-thirds telemetry
    presets.js          6 curated art-music presets
    export.js           MIDI binary, SVG vector, composition JSON, PNG upscale
tests/                  343 deterministic Node unit tests
scripts/
  check.mjs             Static analysis: syntax, URLs, determinism, dashes
  serve.mjs             Zero-dependency dev server
  measure.mjs           Telemetry measurement for all 6 presets
```

## Quick Start

```bash
# Run tests
npm test

# Run static checks
npm run check

# Start dev server
npm run serve
# Open http://localhost:8080
```

No build step. No dependencies. Open `index.html` directly or serve the folder.

## Determinism

All randomness flows from a seeded mulberry32 PRNG. The same seed and parameters always produce byte-identical artwork, identical note events, and the same FNV-1a fingerprint. This is verified by 343 unit tests.

## Browser Support

Requires ES modules, Canvas 2D, and Web Audio API. Works in all modern browsers. Service worker enables offline use after first visit.

## License

MIT. See [LICENSE](LICENSE).
