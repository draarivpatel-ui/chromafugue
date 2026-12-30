/**
 * ChromaFugue Generative Art Engines
 * Four mathematical generative art engines:
 * 1. Gray-Scott Reaction-Diffusion PDE
 * 2. Voronoi Stained-Glass Cathedral
 * 3. Botanical L-System Ink Calligrapher
 * 4. Harmonic Fourier Epicycle Spirograph
 *
 * All engines are deterministic (seeded mulberry32), produce RGBA pixel
 * arrays, and run in both browser and Node (no DOM dependency).
 */

import { createRng, clamp, lerp, smoothstep, fnv1a } from './prng.js';

// ---------------------------------------------------------------------------
// Shared color utilities
// ---------------------------------------------------------------------------

/** HSL to RGB. h in [0,360), s,l in [0,1]. Returns [r,g,b] in [0,255]. */
export function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; b = 0; }
  else if (h < 120) { r = x; g = c; b = 0; }
  else if (h < 180) { r = 0; g = c; b = x; }
  else if (h < 240) { r = 0; g = x; b = c; }
  else if (h < 300) { r = x; g = 0; b = c; }
  else { r = c; g = 0; b = x; }
  return [
    Math.round((r + m) * 255),
    Math.round((g + m) * 255),
    Math.round((b + m) * 255),
  ];
}

/** RGB to HSL. r,g,b in [0,255]. Returns [h,s,l] with h in [0,360), s,l in [0,1]. */
export function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  switch (max) {
    case r: h = ((g - b) / d + (g < b ? 6 : 0)); break;
    case g: h = (b - r) / d + 2; break;
    default: h = (r - g) / d + 4;
  }
  h *= 60;
  return [h, s, l];
}

/** Relative luminance (WCAG). r,g,b in [0,255]. Returns [0,1]. */
export function luminance(r, g, b) {
  const f = (c) => {
    c /= 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/** Harmony palettes: arrays of hues (degrees). */
export const PALETTES = {
  complementary: [200, 20],
  triadic: [200, 320, 80],
  analogous: [180, 210, 240],
  'split-complementary': [200, 30, 350],
  jewel: [340, 200, 160, 45, 280],
  baroque: [210, 280, 160, 40],
  coral: [350, 20, 180, 200],
  kyoto: [0, 30, 340, 220],
  celestial: [230, 270, 190, 310],
  aurora: [160, 200, 280, 320],
  bauhaus: [0, 60, 220],
};

/** Convert a palette name + base hue into an array of RGB colors. */
export function paletteColors(paletteName, baseHue = 0, count = 8, saturation = 0.7, lightness = 0.5) {
  const hues = PALETTES[paletteName] || PALETTES.triadic;
  const colors = [];
  for (let i = 0; i < count; i++) {
    const base = hues[i % hues.length];
    const h = (base + baseHue + (i >= hues.length ? (i - hues.length) * 15 : 0)) % 360;
    const l = clamp(lightness + ((i % 3) - 1) * 0.12, 0.15, 0.85);
    colors.push(hslToRgb(h, saturation, l));
  }
  return colors;
}

// ---------------------------------------------------------------------------
// Engine 1: Gray-Scott Reaction-Diffusion
// ---------------------------------------------------------------------------

/**
 * Gray-Scott reaction-diffusion system.
 * Du=0.16, Dv=0.08 are classic defaults. f=feed rate, k=kill rate.
 * Returns { u, v, width, height } grids (Float32Array).
 *
 * @param {object} params
 * @param {number} params.width - grid width
 * @param {number} params.height - grid height
 * @param {number} params.seed - PRNG seed
 * @param {number} [params.iterations=2000] - simulation steps
 * @param {number} [params.f=0.0545] - feed rate
 * @param {number} [params.k=0.062] - kill rate
 * @param {number} [params.Du=0.16] - diffusion rate U
 * @param {number} [params.Dv=0.08] - diffusion rate V
 * @param {number} [params.seedCount=40] - initial seed blobs
 * @param {Array<{x:number,y:number,r:number}>} [params.paintSeeds] - user-painted seeds
 */
export function reactionDiffusion(params) {
  const {
    width = 200,
    height = 200,
    seed = 1,
    iterations = 2000,
    f = 0.0545,
    k = 0.062,
    Du = 0.16,
    Dv = 0.08,
    seedCount = 40,
    paintSeeds = [],
  } = params;

  const rng = createRng(seed);
  const size = width * height;
  let u = new Float32Array(size).fill(1.0);
  let v = new Float32Array(size).fill(0.0);
  let u2 = new Float32Array(size);
  let v2 = new Float32Array(size);

  // Seed random blobs of v=1, u=0
  for (let s = 0; s < seedCount; s++) {
    const cx = Math.floor(rng.range(5, width - 5));
    const cy = Math.floor(rng.range(5, height - 5));
    const r = rng.range(2, 6);
    seedBlob(u, v, width, height, cx, cy, r);
  }

  // User-painted seeds
  for (const ps of paintSeeds) {
    seedBlob(u, v, width, height, ps.x, ps.y, ps.r || 4);
  }

  const laplacian = (grid, x, y) => {
    const xm = x === 0 ? width - 1 : x - 1;
    const xp = x === width - 1 ? 0 : x + 1;
    const ym = y === 0 ? height - 1 : y - 1;
    const yp = y === height - 1 ? 0 : y + 1;
    const c = grid[y * width + x];
    return (
      -c +
      0.2 * (grid[y * width + xm] + grid[y * width + xp] + grid[ym * width + x] + grid[yp * width + x]) +
      0.05 * (grid[ym * width + xm] + grid[ym * width + xp] + grid[yp * width + xm] + grid[yp * width + xp])
    );
  };

  for (let iter = 0; iter < iterations; iter++) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        const uVal = u[idx];
        const vVal = v[idx];
        const lu = laplacian(u, x, y);
        const lv = laplacian(v, x, y);
        const uvv = uVal * vVal * vVal;
        u2[idx] = clamp(uVal + Du * lu - uvv + f * (1 - uVal), 0, 1);
        v2[idx] = clamp(vVal + Dv * lv + uvv - (f + k) * vVal, 0, 1);
      }
    }
    [u, u2] = [u2, u];
    [v, v2] = [v2, v];
  }

  return { u, v, width, height, iterations, f, k, Du, Dv };
}

function seedBlob(u, v, width, height, cx, cy, r) {
  const r2 = r * r;
  for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) {
    for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
      if (dx * dx + dy * dy > r2) continue;
      const x = ((cx + dx) % width + width) % width;
      const y = ((cy + dy) % height + height) % height;
      const idx = y * width + x;
      u[idx] = 0.0;
      v[idx] = 1.0;
    }
  }
}

/**
 * Render reaction-diffusion state to RGBA pixels.
 * Maps v concentration to a color palette.
 */
export function renderReactionDiffusion(rd, palette = 'coral', baseHue = 0) {
  const { u, v, width, height } = rd;
  const pixels = new Uint8ClampedArray(width * height * 4);
  const colors = paletteColors(palette, baseHue, 16, 0.75, 0.5);

  // Compute v dynamic range for normalization so the full palette is used
  let vMin = Infinity;
  let vMax = -Infinity;
  for (let i = 0; i < v.length; i++) {
    if (v[i] < vMin) vMin = v[i];
    if (v[i] > vMax) vMax = v[i];
  }
  const vRange = vMax - vMin;
  const normalize = vMax > 0.05 && vRange > 0.001;

  for (let i = 0; i < width * height; i++) {
    let vVal = clamp(v[i], 0, 1);
    if (normalize) {
      vVal = clamp((v[i] - vMin) / vRange, 0, 1);
    }
    // Map v to palette index with smooth blending
    const t = smoothstep(vVal);
    const ci = Math.floor(t * (colors.length - 1));
    const cf = t * (colors.length - 1) - ci;
    const c0 = colors[ci];
    const c1 = colors[Math.min(ci + 1, colors.length - 1)];
    const r = lerp(c0[0], c1[0], cf);
    const g = lerp(c0[1], c1[1], cf);
    const b = lerp(c0[2], c1[2], cf);
    // Depth shading: richer mid-tones, less aggressive darkening
    const shade = 0.55 + 0.45 * smoothstep(vVal);
    pixels[i * 4] = r * shade;
    pixels[i * 4 + 1] = g * shade;
    pixels[i * 4 + 2] = b * shade;
    pixels[i * 4 + 3] = 255;
  }
  return { pixels, width, height };
}

// ---------------------------------------------------------------------------
// Engine 2: Voronoi Stained-Glass Cathedral
// ---------------------------------------------------------------------------

/**
 * Compute Voronoi cell assignment for each pixel.
 * Uses Lloyd relaxation for even cell distribution.
 *
 * @param {object} params
 * @param {number} params.width
 * @param {number} params.height
 * @param {number} params.seed
 * @param {number} [params.cellCount=40] - number of seed points
 * @param {number} [params.lloydSteps=3] - Lloyd relaxation iterations
 * @param {Array<{x:number,y:number}>} [params.extraSeeds] - user-clicked seeds
 * @returns {{ labels: Int32Array, seeds: Array<{x:number,y:number}>, width, height }}
 */
export function voronoi(params) {
  const {
    width = 400,
    height = 400,
    seed = 1,
    cellCount = 40,
    lloydSteps = 3,
    extraSeeds = [],
  } = params;

  const rng = createRng(seed);
  let seeds = [];
  for (let i = 0; i < cellCount; i++) {
    seeds.push({ x: rng.range(0, width), y: rng.range(0, height) });
  }
  for (const es of extraSeeds) {
    seeds.push({ x: clamp(es.x, 0, width - 1), y: clamp(es.y, 0, height - 1) });
  }

  // Lloyd relaxation: move each seed to centroid of its cell
  for (let step = 0; step < lloydSteps; step++) {
    const labels = computeVoronoiLabels(seeds, width, height);
    const sums = seeds.map(() => ({ x: 0, y: 0, n: 0 }));
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const label = labels[y * width + x];
        sums[label].x += x;
        sums[label].y += y;
        sums[label].n++;
      }
    }
    seeds = seeds.map((s, i) => {
      if (sums[i].n === 0) return s;
      return { x: sums[i].x / sums[i].n, y: sums[i].y / sums[i].n };
    });
  }

  const labels = computeVoronoiLabels(seeds, width, height);
  return { labels, seeds, width, height };
}

function computeVoronoiLabels(seeds, width, height) {
  const labels = new Int32Array(width * height);
  const n = seeds.length;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let best = 0;
      let bestDist = Infinity;
      for (let i = 0; i < n; i++) {
        const dx = x - seeds[i].x;
        const dy = y - seeds[i].y;
        const d = dx * dx + dy * dy;
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      }
      labels[y * width + x] = best;
    }
  }
  return labels;
}

/**
 * Render Voronoi to RGBA pixels with leaded-glass borders.
 * Detects edges (where label changes) and draws dark lead lines.
 */
export function renderVoronoi(vor, palette = 'jewel', baseHue = 0, borderWidth = 2) {
  const { labels, seeds, width, height } = vor;
  const pixels = new Uint8ClampedArray(width * height * 4);
  const rng = createRng(seeds.length * 7919 + 13);
  const cellColors = seeds.map((_, i) => {
    const hues = PALETTES[palette] || PALETTES.jewel;
    const h = (hues[i % hues.length] + baseHue + rng.range(-15, 15)) % 360;
    const s = rng.range(0.55, 0.85);
    const l = rng.range(0.35, 0.65);
    return hslToRgb(h, s, l);
  });

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const label = labels[idx];
      // Check for border (neighbor with different label)
      let isBorder = false;
      for (let dy = -borderWidth; dy <= borderWidth && !isBorder; dy++) {
        for (let dx = -borderWidth; dx <= borderWidth && !isBorder; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) {
            isBorder = true;
            break;
          }
          if (labels[ny * width + nx] !== label) {
            isBorder = true;
          }
        }
      }
      const o = idx * 4;
      if (isBorder) {
        // Lead came: dark metallic
        pixels[o] = 25;
        pixels[o + 1] = 22;
        pixels[o + 2] = 30;
        pixels[o + 3] = 255;
      } else {
        const c = cellColors[label];
        // Subtle radial gradient within cell for glass depth
        const seed = seeds[label];
        const dx = x - seed.x;
        const dy = y - seed.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const maxDist = Math.max(width, height) * 0.3;
        const shine = clamp(1.15 - dist / maxDist, 0.7, 1.15);
        pixels[o] = clamp(c[0] * shine, 0, 255);
        pixels[o + 1] = clamp(c[1] * shine, 0, 255);
        pixels[o + 2] = clamp(c[2] * shine, 0, 255);
        pixels[o + 3] = 255;
      }
    }
  }
  return { pixels, width, height };
}

// ---------------------------------------------------------------------------
// Engine 3: Botanical L-System Ink Calligrapher
// ---------------------------------------------------------------------------

/**
 * Hard safety caps for L-system expansion (P1-1 defense in depth).
 * MAX_LSYSTEM_ITERATIONS matches the engine's safe maximum (the UI
 * slider range is 1..7). MAX_LSYSTEM_CHARS sits well above any valid
 * expansion at iterations <= 7 with the built-in rules (the largest
 * valid case, the Kyoto preset rules at 7 iterations, expands to
 * 18,201 chars), so all valid presets are bit-exact unchanged, while
 * hostile direct calls (huge, infinite, or NaN iteration counts, or
 * explosive caller-supplied rules) terminate in milliseconds instead
 * of exhausting memory.
 */
export const MAX_LSYSTEM_ITERATIONS = 7;
export const MAX_LSYSTEM_CHARS = 262144;

/**
 * Expand an L-system string.
 * Iteration counts are clamped to [0, MAX_LSYSTEM_ITERATIONS] and the
 * expanded string is capped at MAX_LSYSTEM_CHARS characters.
 * @param {string} axiom
 * @param {Record<string,string>} rules
 * @param {number} iterations
 * @returns {string}
 */
export function expandLSystem(axiom, rules, iterations) {
  let maxIterations = Number(iterations);
  if (!Number.isFinite(maxIterations) || maxIterations < 0) maxIterations = 0;
  if (maxIterations > MAX_LSYSTEM_ITERATIONS) maxIterations = MAX_LSYSTEM_ITERATIONS;

  let current = axiom;
  for (let i = 0; i < maxIterations; i++) {
    let next = '';
    for (const ch of current) {
      next += rules[ch] !== undefined ? rules[ch] : ch;
      if (next.length > MAX_LSYSTEM_CHARS) {
        return next.slice(0, MAX_LSYSTEM_CHARS);
      }
    }
    current = next;
  }
  return current;
}

/**
 * Generate an L-system botanical drawing as a list of line segments.
 * Supports symbols: F (forward), G (forward), + (turn left), - (turn right),
 * [ (push state), ] (pop state), L (draw leaf), X/Y (ignored placeholders).
 *
 * @param {object} params
 * @param {number} params.seed
 * @param {number} [params.iterations=5]
 * @param {number} [params.angle=25] - branch angle in degrees
 * @param {number} [params.axiom='X']
 * @param {Record<string,string>} [params.rules]
 * @param {number} [params.curl=0.1] - organic curl factor
 * @param {number} [params.taper=0.7] - stroke taper per branch level
 * @returns {{ segments: Array<{x1,y1,x2,y2,width,depth}>, leaves: Array<{x,y,angle,size}>, bounds }}
 */
export function lsystem(params) {
  const {
    seed = 1,
    iterations = 5,
    angle = 25,
    axiom = 'X',
    rules = { X: 'F[+X][-X]FX', F: 'FF' },
    curl = 0.1,
    taper = 0.7,
    stepLength = 8,
  } = params;

  const rng = createRng(seed);
  const expanded = expandLSystem(axiom, rules, iterations);

  const segments = [];
  const leaves = [];
  const stack = [];
  let x = 0, y = 0, dir = -90; // start pointing up
  let depth = 0;
  let width = 4.0;

  const angleRad = (angle * Math.PI) / 180;

  for (const ch of expanded) {
    switch (ch) {
      case 'F':
      case 'G': {
        const len = stepLength * Math.pow(taper, depth * 0.15);
        const rad = (dir * Math.PI) / 180;
        const nx = x + Math.cos(rad) * len;
        const ny = y + Math.sin(rad) * len;
        segments.push({ x1: x, y1: y, x2: nx, y2: ny, width, depth });
        x = nx;
        y = ny;
        // Organic curl: slight random direction drift
        dir += rng.range(-curl * 10, curl * 10);
        break;
      }
      case '+':
        dir += angle + rng.range(-curl * 5, curl * 5);
        break;
      case '-':
        dir -= angle + rng.range(-curl * 5, curl * 5);
        break;
      case '[':
        stack.push({ x, y, dir, depth, width });
        depth++;
        width *= taper;
        break;
      case ']': {
        const s = stack.pop();
        if (s) {
          x = s.x; y = s.y; dir = s.dir; depth = s.depth; width = s.width;
        }
        break;
      }
      case 'L': {
        leaves.push({ x, y, angle: dir, size: rng.range(3, 7) });
        break;
      }
      default:
        break;
    }
  }

  // Compute bounds
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of segments) {
    minX = Math.min(minX, s.x1, s.x2);
    maxX = Math.max(maxX, s.x1, s.x2);
    minY = Math.min(minY, s.y1, s.y2);
    maxY = Math.max(maxY, s.y1, s.y2);
  }
  if (segments.length === 0) {
    minX = minY = 0; maxX = maxY = 1;
  }

  return {
    segments,
    leaves,
    bounds: { minX, minY, maxX, maxY },
    expanded,
    iterations,
    angle,
  };
}

/**
 * Render L-system segments to RGBA pixels (ink on paper style).
 * Includes a subtle deterministic washi-paper tonal wash for visual richness.
 */
export function renderLSystem(ls, width = 400, height = 400, inkColor = [30, 25, 40], paperColor = [245, 240, 230], washiWash = 0) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  // Fill paper with optional subtle washi tonal wash (deterministic)
  if (washiWash > 0) {
    const washRng = createRng(width * 7919 + height * 104729 + 17);
    for (let i = 0; i < width * height; i++) {
      const wash = washRng.range(-washiWash, washiWash);
      const fiber = washRng.range(-washiWash * 0.5, washiWash * 0.5);
      pixels[i * 4] = clamp(paperColor[0] + wash, 0, 255);
      pixels[i * 4 + 1] = clamp(paperColor[1] + wash + fiber, 0, 255);
      pixels[i * 4 + 2] = clamp(paperColor[2] + wash * 0.7 - fiber, 0, 255);
      pixels[i * 4 + 3] = 255;
    }
  } else {
    for (let i = 0; i < width * height; i++) {
      pixels[i * 4] = paperColor[0];
      pixels[i * 4 + 1] = paperColor[1];
      pixels[i * 4 + 2] = paperColor[2];
      pixels[i * 4 + 3] = 255;
    }
  }

  const { segments, leaves, bounds } = ls;
  const bw = bounds.maxX - bounds.minX || 1;
  const bh = bounds.maxY - bounds.minY || 1;
  const scale = Math.min((width - 40) / bw, (height - 40) / bh);
  const offsetX = (width - bw * scale) / 2 - bounds.minX * scale;
  const offsetY = (height - bh * scale) / 2 - bounds.minY * scale;

  const toPx = (x, y) => [x * scale + offsetX, y * scale + offsetY];

  // Draw segments as thick lines (simple distance-based rasterization)
  for (const seg of segments) {
    const [x1, y1] = toPx(seg.x1, seg.y1);
    const [x2, y2] = toPx(seg.x2, seg.y2);
    const w = Math.max(0.5, seg.width * scale * 0.3);
    drawThickLine(pixels, width, height, x1, y1, x2, y2, w, inkColor);
  }

  // Draw leaves as painted botanical blossoms (layered ellipses with veining)
  for (const leaf of leaves) {
    const [lx, ly] = toPx(leaf.x, leaf.y);
    const r = Math.max(1.5, leaf.size * scale * 0.35);
    const angleRad = (leaf.angle * Math.PI) / 180;
    drawBotanicalLeaf(pixels, width, height, lx, ly, r, angleRad, inkColor);
  }

  return { pixels, width, height };
}

/**
 * Draw a painted botanical leaf/blossom: layered ellipses with a subtle vein.
 * Creates a rich ink-wash effect rather than a flat circle.
 */
function drawBotanicalLeaf(pixels, width, height, cx, cy, r, angleRad, color) {
  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);
  // Outer glow (lighter ink wash)
  const outerR = r * 1.6;
  const minX = Math.max(0, Math.floor(cx - outerR));
  const maxX = Math.min(width - 1, Math.ceil(cx + outerR));
  const minY = Math.max(0, Math.floor(cy - outerR));
  const maxY = Math.min(height - 1, Math.ceil(cy + outerR));
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const dx = x - cx;
      const dy = y - cy;
      // Rotate into leaf-local coordinates
      const lx = dx * cosA + dy * sinA;
      const ly = -dx * sinA + dy * cosA;
      // Elliptical leaf shape: wider along the branch direction
      const elliptical = (lx * lx) / (r * r * 2.2) + (ly * ly) / (r * r * 0.8);
      if (elliptical <= 1) {
        const dist = Math.sqrt(elliptical);
        // Layered alpha: dark center vein, softer edges
        const vein = Math.abs(ly) < r * 0.15 ? 0.3 : 0;
        const alpha = clamp((1 - dist * 0.7) + vein, 0, 1) * 0.85;
        const o = (y * width + x) * 4;
        pixels[o] = lerp(pixels[o], color[0], alpha);
        pixels[o + 1] = lerp(pixels[o + 1], color[1], alpha);
        pixels[o + 2] = lerp(pixels[o + 2], color[2], alpha);
      }
    }
  }
}

function drawThickLine(pixels, width, height, x1, y1, x2, y2, lineWidth, color) {
  const minX = Math.max(0, Math.floor(Math.min(x1, x2) - lineWidth));
  const maxX = Math.min(width - 1, Math.ceil(Math.max(x1, x2) + lineWidth));
  const minY = Math.max(0, Math.floor(Math.min(y1, y2) - lineWidth));
  const maxY = Math.min(height - 1, Math.ceil(Math.max(y1, y2) + lineWidth));
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy || 1;

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      // Distance from point to line segment
      let t = ((x - x1) * dx + (y - y1) * dy) / lenSq;
      t = clamp(t, 0, 1);
      const px = x1 + t * dx;
      const py = y1 + t * dy;
      const dist = Math.sqrt((x - px) * (x - px) + (y - py) * (y - py));
      if (dist <= lineWidth) {
        const alpha = clamp(1 - dist / lineWidth, 0, 1);
        const o = (y * width + x) * 4;
        pixels[o] = lerp(pixels[o], color[0], alpha);
        pixels[o + 1] = lerp(pixels[o + 1], color[1], alpha);
        pixels[o + 2] = lerp(pixels[o + 2], color[2], alpha);
      }
    }
  }
}

function drawFilledCircle(pixels, width, height, cx, cy, r, color) {
  const minX = Math.max(0, Math.floor(cx - r));
  const maxX = Math.min(width - 1, Math.ceil(cx + r));
  const minY = Math.max(0, Math.floor(cy - r));
  const maxY = Math.min(height - 1, Math.ceil(cy + r));
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= r) {
        const alpha = clamp(1 - (dist / r) * 0.5, 0, 1);
        const o = (y * width + x) * 4;
        pixels[o] = lerp(pixels[o], color[0], alpha);
        pixels[o + 1] = lerp(pixels[o + 1], color[1], alpha);
        pixels[o + 2] = lerp(pixels[o + 2], color[2], alpha);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Engine 4: Harmonic Fourier Epicycle Spirograph
// ---------------------------------------------------------------------------

/**
 * Compute Fourier epicycle chain tracing a closed path.
 * Each epicycle is a rotating vector (phasor) with frequency, amplitude, phase.
 *
 * @param {object} params
 * @param {number} params.seed
 * @param {number} [params.epicycleCount=8] - number of epicycles (N)
 * @param {number} [params.points=512] - samples along the curve
 * @param {number} [params.baseRadius=100]
 * @param {number} [params.harmonicBase=1] - base frequency multiplier
 * @returns {{ points: Array<{x,y}>, epicycles: Array<{freq,amp,phase}>, width, height }}
 */
export function epicycles(params) {
  const {
    seed = 1,
    epicycleCount = 8,
    points = 512,
    baseRadius = 100,
    harmonicBase = 1,
  } = params;

  const rng = createRng(seed);
  const epicyclesList = [];

  // Build harmonic series: frequencies are integer multiples, amplitudes decay
  // Using a slower decay (1/sqrt(f)) for richer visual complexity
  for (let i = 0; i < epicycleCount; i++) {
    const freq = (i + 1) * harmonicBase;
    // Amplitude follows 1/sqrt(f) decay with randomness for organic richness
    const amp = (baseRadius / Math.sqrt(freq)) * rng.range(0.6, 1.4);
    const phase = rng.range(0, Math.PI * 2);
    epicyclesList.push({ freq, amp, phase });
  }

  // Sort by frequency ascending (largest slowest circle first)
  epicyclesList.sort((a, b) => a.freq - b.freq);

  // Trace the path
  const path = [];
  for (let i = 0; i < points; i++) {
    const t = (i / points) * Math.PI * 2;
    let x = 0, y = 0;
    for (const ep of epicyclesList) {
      const angle = ep.freq * t + ep.phase;
      x += ep.amp * Math.cos(angle);
      y += ep.amp * Math.sin(angle);
    }
    path.push({ x, y });
  }

  // Compute bounds
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of path) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }

  return {
    points: path,
    epicycles: epicyclesList,
    bounds: { minX, minY, maxX, maxY },
    width: maxX - minX,
    height: maxY - minY,
  };
}

/**
 * Render epicycle spirograph to RGBA pixels with optional visible rings.
 * Features layered luminous trails, orbit glow, and multi-harmonic ring display.
 */
export function renderEpicycles(ep, width = 400, height = 400, options = {}) {
  const {
    showRings = false,
    ringColor = [80, 80, 120],
    traceColor = [255, 220, 100],
    bgColor = [10, 10, 25],
    glowIntensity = 0.6,
    time = 0, // for animated rendering: 0..1 position along path
  } = options;

  const pixels = new Uint8ClampedArray(width * height * 4);
  // Background with subtle radial gradient (deep space vignette)
  const cx = width / 2;
  const cy = height / 2;
  const maxDist = Math.sqrt(cx * cx + cy * cy);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy) / maxDist;
      const vignette = 1 - dist * 0.4;
      const o = (y * width + x) * 4;
      pixels[o] = clamp(bgColor[0] * vignette + 4 * (1 - dist), 0, 255);
      pixels[o + 1] = clamp(bgColor[1] * vignette + 4 * (1 - dist), 0, 255);
      pixels[o + 2] = clamp(bgColor[2] * vignette + 12 * (1 - dist), 0, 255);
      pixels[o + 3] = 255;
    }
  }

  const bw = ep.bounds.maxX - ep.bounds.minX || 1;
  const bh = ep.bounds.maxY - ep.bounds.minY || 1;
  const scale = Math.min((width - 40) / bw, (height - 40) / bh);

  const toPx = (p) => [cx + p.x * scale, cy + p.y * scale];

  // Draw epicycle rings if requested - multi-harmonic layered rings
  if (showRings) {
    let rx = cx, ry = cy;
    const t = time * Math.PI * 2;
    for (let ei = 0; ei < ep.epicycles.length; ei++) {
      const e = ep.epicycles[ei];
      const r = e.amp * scale;
      // Layered ring: bright core + soft outer glow
      const ringHue = 230 + (ei / ep.epicycles.length) * 80;
      const [rr, rg, rb] = hslToRgb(ringHue, 0.5, 0.55);
      drawCircleOutline(pixels, width, height, rx, ry, r, [rr, rg, rb]);
      // Soft glow ring
      if (glowIntensity > 0) {
        drawCircleOutlineGlow(pixels, width, height, rx, ry, r, [rr * 0.3, rg * 0.3, rb * 0.5], 2);
      }
      const angle = e.freq * t + e.phase;
      rx += Math.cos(angle) * r;
      ry += Math.sin(angle) * r;
    }
  }

  // Draw the traced path with multi-layered luminous trails
  const n = ep.points.length;
  // Layer 1: wide soft outer glow
  if (glowIntensity > 0) {
    for (let i = 0; i < n; i++) {
      const p0 = ep.points[i];
      const p1 = ep.points[(i + 1) % n];
      const [x1, y1] = toPx(p0);
      const [x2, y2] = toPx(p1);
      const hue = (i / n) * 80 + 35;
      const [r, g, b] = hslToRgb(hue, 0.85, 0.55);
      drawThickLine(pixels, width, height, x1, y1, x2, y2, 6, [
        r * glowIntensity * 0.15,
        g * glowIntensity * 0.15,
        b * glowIntensity * 0.2,
      ]);
    }
  }
  // Layer 2: medium glow
  if (glowIntensity > 0) {
    for (let i = 0; i < n; i++) {
      const p0 = ep.points[i];
      const p1 = ep.points[(i + 1) % n];
      const [x1, y1] = toPx(p0);
      const [x2, y2] = toPx(p1);
      const hue = (i / n) * 80 + 35;
      const [r, g, b] = hslToRgb(hue, 0.9, 0.6);
      drawThickLine(pixels, width, height, x1, y1, x2, y2, 3, [
        r * glowIntensity * 0.4,
        g * glowIntensity * 0.4,
        b * glowIntensity * 0.45,
      ]);
    }
  }
  // Layer 3: bright core trace
  for (let i = 0; i < n; i++) {
    const p0 = ep.points[i];
    const p1 = ep.points[(i + 1) % n];
    const [x1, y1] = toPx(p0);
    const [x2, y2] = toPx(p1);
    const hue = (i / n) * 80 + 35; // gold-to-orange range
    const [r, g, b] = hslToRgb(hue, 0.95, 0.65);
    drawThickLine(pixels, width, height, x1, y1, x2, y2, 1.5, [r, g, b]);
  }

  // Draw bright head marker at current time position
  if (time > 0) {
    const headIdx = Math.floor(time * n) % n;
    const hp = ep.points[headIdx];
    const [hx, hy] = toPx(hp);
    drawFilledCircle(pixels, width, height, hx, hy, 4, [255, 255, 200]);
    drawFilledCircle(pixels, width, height, hx, hy, 7, [255, 220, 100]);
  }

  return { pixels, width, height };
}

function drawCircleOutlineGlow(pixels, width, height, cx, cy, r, color, thickness) {
  const steps = Math.max(32, Math.floor(r * 4));
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    for (let t = -thickness; t <= thickness; t++) {
      const x = Math.round(cx + Math.cos(a) * (r + t));
      const y = Math.round(cy + Math.sin(a) * (r + t));
      if (x >= 0 && x < width && y >= 0 && y < height) {
        const o = (y * width + x) * 4;
        const alpha = 1 - Math.abs(t) / (thickness + 1);
        pixels[o] = lerp(pixels[o], color[0], alpha * 0.5);
        pixels[o + 1] = lerp(pixels[o + 1], color[1], alpha * 0.5);
        pixels[o + 2] = lerp(pixels[o + 2], color[2], alpha * 0.5);
      }
    }
  }
}

function drawCircleOutline(pixels, width, height, cx, cy, r, color) {
  const steps = Math.max(32, Math.floor(r * 4));
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const x = Math.round(cx + Math.cos(a) * r);
    const y = Math.round(cy + Math.sin(a) * r);
    if (x >= 0 && x < width && y >= 0 && y < height) {
      const o = (y * width + x) * 4;
      pixels[o] = color[0];
      pixels[o + 1] = color[1];
      pixels[o + 2] = color[2];
    }
  }
}

// ---------------------------------------------------------------------------
// Unified generator interface
// ---------------------------------------------------------------------------

/**
 * Generate artwork from a engine type + params.
 * Returns { pixels, width, height, meta } where meta has engine-specific data.
 *
 * @param {string} engine - 'reaction-diffusion' | 'voronoi' | 'lsystem' | 'epicycles'
 * @param {object} params - engine-specific parameters (must include seed)
 * @param {object} [renderOptions] - rendering options (palette, colors, etc.)
 */
export function generateArtwork(engine, params, renderOptions = {}) {
  const width = params.width || 400;
  const height = params.height || 400;

  switch (engine) {
    case 'reaction-diffusion': {
      const rd = reactionDiffusion({ ...params, width, height });
      const rendered = renderReactionDiffusion(rd, renderOptions.palette || 'coral', renderOptions.baseHue || 0);
      return { ...rendered, meta: { engine, rd, params } };
    }
    case 'voronoi': {
      const vor = voronoi({ ...params, width, height });
      const rendered = renderVoronoi(vor, renderOptions.palette || 'jewel', renderOptions.baseHue || 0, renderOptions.borderWidth || 2);
      return { ...rendered, meta: { engine, voronoi: vor, params } };
    }
    case 'lsystem': {
      const ls = lsystem(params);
      const rendered = renderLSystem(ls, width, height, renderOptions.inkColor, renderOptions.paperColor, renderOptions.washiWash || 0);
      return { ...rendered, meta: { engine, lsystem: ls, params } };
    }
    case 'epicycles': {
      const ep = epicycles(params);
      const rendered = renderEpicycles(ep, width, height, renderOptions);
      return { ...rendered, meta: { engine, epicycles: ep, params } };
    }
    default:
      throw new Error(`Unknown engine: ${engine}`);
  }
}

/**
 * Compute FNV-1a fingerprint of pixel data.
 */
export function artworkFingerprint(pixels) {
  return fnv1a(pixels);
}
