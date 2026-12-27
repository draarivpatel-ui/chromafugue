# ChromaFugue

Generative art sonified into polyphonic music. Four mathematical engines create visuals, then an optical scanner converts them into a 4-voice polyphonic score. Zero backend, offline-first, fully deterministic.

Built for **InnovArt 2027: Art and Technology Hack Day**.

Live at: https://aariv.xyz/chromafugue/

Repo: https://github.com/draarivpatel-ui/chromafugue

Demo video: https://youtu.be/iLLq2extB-I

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

### Fugal Imitative Counterpoint (default ON)

The sonifier defaults to a genuine fugal exposition rather than parallel voice mapping:

- **Subject**: extracted from the artwork's dominant visual contour (Voice 1, melody, beats 0-3)
- **Answer**: Voice 2 (pad) enters at beat 2 with the subject transposed up a perfect fifth. The tonic moves an exact 7 semitones (+4 scale degrees in 7-note scales, +3 in 5-note scales); individual notes follow diatonic (tonal) transposition within the active scale, preserving scale membership.
- **Countersubject**: Voice 1 continues with inverted melodic contour while Voice 2 states the answer
- **Staggered entries**: Voice 3 (bass) enters at beat 4 with the subject octave-displaced; Voice 4 (bell) enters at beat 6 with the answer octave-displaced
- Toggle **Fugal Imitation** off in the Music panel for parallel voice mapping

The answer is a diatonic (tonal) transposition: the tonic moves an exact 7-semitone perfect fifth (+4 scale degrees in 7-note scales, +3 in 5-note scales), while individual subject notes move by scale degrees within the active scale, so their semitone intervals vary (standard tonal-answer practice). Voice entry offsets (0, 2, 4, 6 beats), the exact tonic fifth, and in-scale membership are verified by unit tests.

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
- **Gallery Poster**: 1200x1600 framed exhibition poster SVG with exact Voronoi vector geometry and a typographic colophon strip (palette, engine, polygon count, scale, root, tempo, fugal mode, answer interval, seed, fingerprint). Fully self-contained vector, XML-escaped text, zero external fonts.
- **Copy Link**: zero-backend shareable `#fugue=...` URL hash encoding the full visual+musical state. Strict whitelist parsing, clean numeric clamping, silent malformed-hash dismissal.

## Architecture

```
index.html              Studio UI shell
styles.css              Gallery dark/light theme, WCAG AA, reduced-motion
sw.js                   Service worker (chromafugue-v7-static, scoped chromafugue- cleanup)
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
tests/                  445 deterministic Node unit tests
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

All randomness flows from a seeded mulberry32 PRNG. The same seed and parameters always produce byte-identical artwork, identical note events, and the same FNV-1a fingerprint. This is verified by 445 unit tests.

## Browser Support

Requires ES modules, Canvas 2D, and Web Audio API. Works in all modern browsers. Service worker enables offline use after first visit.

## License

MIT. See [LICENSE](LICENSE).
