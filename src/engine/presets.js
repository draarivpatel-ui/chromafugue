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
      lloydSteps: 4,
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
    description: 'Gray-Scott reaction-diffusion mimicking coral morphogenesis, mapped to Lydian mode for a bright, floating polyphonic pulse.',
    engine: 'reaction-diffusion',
    engineParams: {
      seed: 2029,
      iterations: 3000,
      f: 0.0545,
      k: 0.062,
      Du: 0.16,
      Dv: 0.08,
      seedCount: 60,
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
    description: 'Deterministic L-system botanical ink calligraphy with organic curl and stroke taper, sonified in Hirajoshi for a contemplative Japanese aesthetic.',
    engine: 'lsystem',
    engineParams: {
      seed: 3017,
      iterations: 5,
      angle: 22,
      axiom: 'X',
      rules: { X: 'F[+X]F[-X]+X', F: 'FF' },
      curl: 0.15,
      taper: 0.72,
      stepLength: 6,
    },
    renderOptions: {
      inkColor: [25, 20, 35],
      paperColor: [242, 236, 224],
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
    description: 'Fourier epicycle chain tracing a luminous closed rose orbit with visible harmonic rings, set to Pentatonic Major at waltz tempo.',
    engine: 'epicycles',
    engineParams: {
      seed: 4093,
      epicycleCount: 10,
      points: 720,
      baseRadius: 120,
      harmonicBase: 1,
    },
    renderOptions: {
      showRings: true,
      ringColor: [60, 60, 100],
      traceColor: [255, 220, 100],
      bgColor: [8, 8, 24],
      glowIntensity: 0.8,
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
      lloydSteps: 2,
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
