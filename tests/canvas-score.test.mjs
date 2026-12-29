import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeFugueHash, decodeFugueHash, MAX_LINK_POINTS } from '../src/engine/share.js';
import { generateArtwork } from '../src/engine/generators.js';
import { extractFeatures, scanBand, sonify } from '../src/engine/sonifier.js';
import { PRESETS } from '../src/engine/presets.js';

const cathedral = PRESETS[0];
const coral = PRESETS[1];

function edited(preset, params) {
  return {
    ...preset, seed: preset.engineParams.seed, baseHue: 0, fugalMode: true,
    engineParams: { ...preset.engineParams, ...params },
  };
}

for (const [preset, key, points] of [
  [cathedral, 'extraSeeds', [{ x: 0, y: 479 }, { x: 478, y: 1 }, { x: 0, y: 479 }]],
  [coral, 'paintSeeds', [{ x: 239, y: 0, r: 4 }, { x: 0, y: 239, r: 4 }]],
]) {
  test(preset.engine + ' preserves edges, order and repeated taps', () => {
    const state = edited(preset, { [key]: points });
    const hash = encodeFugueHash(state);
    const result = decodeFugueHash(hash);
    assert.deepEqual(result.engineParams[key], points);
    assert.equal(encodeFugueHash(result), hash);
  });

  test(preset.engine + ' regenerates the painted pixels and music from the link', () => {
    const point = key === 'extraSeeds' ? { x: 15, y: 33 } : { x: 15, y: 33, r: 4 };
    const state = edited(preset, { [key]: [point] });
    const restored = decodeFugueHash(encodeFugueHash(state));
    const render = (s) => {
      const art = generateArtwork(s.engine, {
        ...s.engineParams, width: 64, height: 64, seed: s.seed, iterations: 24, seedCount: 5,
      }, { ...s.renderOptions, palette: s.palette, baseHue: s.baseHue });
      return { pixels: art.pixels, notes: sonify(art.pixels, 64, 64, s).score.notes };
    };
    const original = render(state);
    assert.notDeepEqual(original.pixels, render(edited(preset, {})).pixels);
    assert.deepEqual(render(restored), original);
  });
}

test('unpainted v1 links stay unchanged', () => {
  const hash = encodeFugueHash(edited(cathedral, {}));
  assert.equal(encodeFugueHash(edited(cathedral, { extraSeeds: [] })), hash);
  assert.doesNotMatch(hash, /~(xs|ps)=/);
  assert.equal(decodeFugueHash(hash).engineParams.extraSeeds, undefined);
});

test('wrong engine cannot inject canvas coordinates even when engine comes last', () => {
  const prefix = '#fugue=v=1~xs=1-3~ps=2-4~e=';
  assert.deepEqual(decodeFugueHash(prefix + 'voronoi').engineParams, { extraSeeds: [{ x: 1, y: 3 }] });
  assert.deepEqual(decodeFugueHash(prefix + 'reaction-diffusion').engineParams, { paintSeeds: [{ x: 2, y: 4, r: 4 }] });
  assert.deepEqual(decodeFugueHash(prefix + 'lsystem').engineParams, {});
});

test('reject whole malformed point lists, including invalid brush sizes and coordinates', () => {
  for (const value of ['', '1-1.', '-1-2', '1-1.5', '1-2-3', '0-240', '240-1', '1-1.NaN-0', '%ZZ', '0'.repeat(2048)]) {
    assert.deepEqual(decodeFugueHash('#fugue=v=1~e=reaction-diffusion~ps=' + value).engineParams, {});
  }
  assert.deepEqual(decodeFugueHash('#fugue=v=1~e=voronoi~xs=480-10').engineParams, {});
});

test('a full drawing round trips and excess points never produce a partial link', () => {
  const extraSeeds = Array.from({ length: MAX_LINK_POINTS }, (_, x) => ({ x, y: 4 }));
  const hash = encodeFugueHash(edited(cathedral, { extraSeeds }));
  assert.deepEqual(decodeFugueHash(hash).engineParams.extraSeeds, extraSeeds);
  extraSeeds.push({ x: 1, y: 1 });
  assert.equal(encodeFugueHash(edited(cathedral, { extraSeeds })), null);
  const huge = Array(MAX_LINK_POINTS + 1).fill('1-1').join('.');
  assert.deepEqual(decodeFugueHash('#fugue=v=1~e=voronoi~xs=' + huge).engineParams, {});
});

test('radial scan covers the center to the far corner, including the clipped outside rings', () => {
  assert.deepEqual(scanBand(60, 80, 5, 'radial', 0), { start: 0, end: 10, extent: 50 });
  assert.deepEqual(scanBand(60, 80, 5, 'radial', 4), { start: 40, end: 50, extent: 50 });
});

test('row scan partitions uneven image heights without gaps or overlaps', () => {
  const rows = [0, 1, 2].map(i => scanBand(12, 10, 3, 'scanline', i));
  assert.deepEqual(rows.map(b => [b.start, b.end]), [[0, 3], [3, 6], [6, 10]]);
  assert.ok(rows.every(b => b.extent === 10));
});

test('no extra image sample during a held note or outside the score', () => {
  for (const i of [-1, 0.5, 16, 17, NaN]) assert.equal(scanBand(480, 480, 16, 'radial', i), null);
});

test('the displayed horizontal band matches the bright rows read by the sonifier', () => {
  const pixels = new Uint8ClampedArray(12 * 10 * 4);
  pixels.fill(255, 3 * 12 * 4, 6 * 12 * 4);
  const f = extractFeatures(pixels, 12, 10, { beats: 3, scanMode: 'scanline' });
  assert.deepEqual(f.map(x => Math.round(x.luminance)), [0, 1, 0]);
});

test('a bright center only lights the first ring, including on a rectangular image', () => {
  const pixels = new Uint8ClampedArray(60 * 80 * 4);
  const center = (40 * 60 + 30) * 4;
  pixels.fill(255, center, center + 4);
  const f = extractFeatures(pixels, 60, 80, { beats: 5, scanMode: 'radial' });
  assert.ok(f[0].luminance > 0);
  assert.ok(f.slice(1).every(x => x.luminance === 0));
});
