/**
 * ChromaFugue Curated Art-Music Masterpiece Presets
 * Six instant preset combinations of generative engine + musical scale.
 */

/** @typedef {object} Preset
 *  @property {string} id
 *  @property {string} name
 *  @property {string} description
 *  @property {string} engine
 *  @property {object} engineParams
 *  @property {object} renderOptions
 *  @property {string} scaleName
 *  @property {number} rootMidi
 *  @property {number} tempo
 *  @property {string} scanMode
 *  @property {number} beats
 *  @property {string} palette
 */

/** @type {Preset[]} */
export const PRESETS = [
  {
    id: 'cathedral-fugue',
    name: 'Cathedral Stained Glass Fugue',
    description: 'Lloyd-relaxed Voronoi tessellation in jewel tones with leaded-glass borders, sonified in Baroque Minor for a solemn fugal character.',
    engine: 'voronoi',
    engineParams: {
      seed: 1147,
      cellCount: 48,
      lloydSteps: 12,
      width: 480,
      height: 480,
    },
    renderOptions: {
      palette: 'jewel',
      baseHue: 0,
      borderWidth: 2,
    },
    scaleName: 'Baroque Minor',
    rootMidi: 57,
    tempo: 72,
    scanMode: 'radial',
    beats: 16,
    palette: 'jewel',
  },
  {
    id: 'coral-reef-pulse',
    name: 'Coral Reef Pulse',
    description: 'Gray-Scott reaction-diffusion in the coral/labyrinth regime with multi-nucleus seeding, mapped to Lydian mode for a bright, floating polyphonic pulse.',
    engine: 'reaction-diffusion',
    engineParams: {
      seed: 2029,
      iterations: 5000,
      f: 0.037,
      k: 0.06,
      Du: 0.16,
      Dv: 0.08,
      seedCount: 80,
      width: 240,
      height: 240,
    },
    renderOptions: {
      palette: 'coral',
      baseHue: 0,
    },
    scaleName: 'Lydian',
    rootMidi: 62,
    tempo: 96,
    scanMode: 'radial',
    beats: 16,
    palette: 'coral',
  },
  {
    id: 'kyoto-ink-etude',
    name: 'Kyoto Ink Botanical Etude',
    description: 'Deterministic L-system botanical ink calligraphy with painted leaves, organic curl, stroke taper, and washi-paper tonal wash, sonified in Hirajoshi for a contemplative Japanese aesthetic.',
    engine: 'lsystem',
    engineParams: {
      seed: 3017,
      iterations: 6,
      angle: 18,
      axiom: 'X',
      rules: { X: 'FL[+X]FL[-X]+FX', F: 'FF' },
      curl: 0.12,
      taper: 0.78,
      stepLength: 5,
    },
    renderOptions: {
      inkColor: [25, 20, 35],
      paperColor: [242, 236, 224],
      washiWash: 14,
    },
    scaleName: 'Hirajoshi',
    rootMidi: 60,
    tempo: 66,
    scanMode: 'scanline',
    beats: 16,
    palette: 'kyoto',
  },
  {
    id: 'celestial-waltz',
    name: 'Celestial Epicycle Waltz',
    description: 'Fourier epicycle chain with multi-harmonic rings tracing a luminous closed rose orbit with layered glow trails, set to Pentatonic Major at waltz tempo.',
    engine: 'epicycles',
    engineParams: {
      seed: 4093,
      epicycleCount: 14,
      points: 1024,
      baseRadius: 160,
      harmonicBase: 1,
    },
    renderOptions: {
      showRings: true,
      ringColor: [60, 60, 100],
      traceColor: [255, 220, 100],
      bgColor: [8, 8, 24],
      glowIntensity: 1.0,
    },
    scaleName: 'Pentatonic Major',
    rootMidi: 60,
    tempo: 108,
    scanMode: 'radial',
    beats: 12,
    palette: 'celestial',
  },
  {
    id: 'aurora-nocturne',
    name: 'Aurora Labyrinth Nocturne',
    description: 'Reaction-diffusion labyrinth patterns in aurora hues, mapped to Dorian mode for a mysterious nocturnal atmosphere.',
    engine: 'reaction-diffusion',
    engineParams: {
      seed: 5051,
      iterations: 4000,
      f: 0.029,
      k: 0.057,
      Du: 0.16,
      Dv: 0.08,
      seedCount: 80,
      width: 240,
      height: 240,
    },
    renderOptions: {
      palette: 'aurora',
      baseHue: 0,
    },
    scaleName: 'Dorian',
    rootMidi: 55,
    tempo: 60,
    scanMode: 'radial',
    beats: 16,
    palette: 'aurora',
  },
  {
    id: 'bauhaus-canon',
    name: 'Bauhaus Geometric Canon',
    description: 'Crisp Voronoi geometry in primary Bauhaus colors with bold lead lines, sonified as a Pentatonic canon with precise rhythmic structure.',
    engine: 'voronoi',
    engineParams: {
      seed: 6011,
      cellCount: 24,
      lloydSteps: 12,
      width: 480,
      height: 480,
    },
    renderOptions: {
      palette: 'bauhaus',
      baseHue: 0,
      borderWidth: 3,
    },
    scaleName: 'Pentatonic Major',
    rootMidi: 60,
    tempo: 120,
    scanMode: 'scanline',
    beats: 16,
    palette: 'bauhaus',
  },
];

/**
 * Get a preset by id.
 * @param {string} id
 * @returns {Preset | undefined}
 */
export function getPreset(id) {
  return PRESETS.find((p) => p.id === id);
}

/**
 * Get preset IDs.
 * @returns {string[]}
 */
export function presetIds() {
  return PRESETS.map((p) => p.id);
}
