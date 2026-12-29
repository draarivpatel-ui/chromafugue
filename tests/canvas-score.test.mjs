import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeFugueHash, decodeFugueHash, MAX_LINK_POINTS } from '../src/engine/share.js';
import { generateArtwork } from '../src/engine/generators.js';
import { canvasAction } from '../src/app.js';
import { buildScoreStripModel, scoreStripSvgString } from '../src/engine/scorestrip.js';
import { buildVoiceLeadingModel, voiceLeadingOverlaySvg } from '../src/engine/voiceleading.js';
import { beatAtPixel, extractFeatures, scanBand, sonify } from '../src/engine/sonifier.js';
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

test('drawing stays the default on glass and chemicals, and listening follows the scan mode', () => {
  for (const engine of ['voronoi', 'reaction-diffusion']) {
    const draw = canvasAction(engine, 'radial', false);
    assert.equal(draw.listening, false);
    assert.equal(draw.editLabel, engine === 'voronoi' ? 'Add a cell' : 'Plant a seed');
    assert.equal(draw.listenLabel, 'Hear a ring');
    assert.equal(canvasAction(engine, 'scanline', true).listening, true);
    assert.equal(canvasAction(engine, 'scanline', true).listenLabel, 'Hear a band');
  }
});

test('ink and epicycles audition without a drawing tool, even after an editable preset', () => {
  for (const engine of ['lsystem', 'epicycles']) {
    const tool = canvasAction(engine, 'radial', false);
    assert.equal(tool.editLabel, null);
    assert.equal(tool.listening, true);
  }
});

test('ring taps cover the center, exact boundaries and farthest corner', () => {
  const tap = (x, y) => beatAtPixel(60, 80, 5, 'radial', x, y);
  assert.equal(tap(30, 40), 0);
  assert.equal(tap(39, 40), 0);
  assert.equal(tap(36, 48), 1);
  assert.equal(tap(30, 10), 3);
  assert.equal(tap(0, 0), 4);
  assert.equal(tap(59, 79), 4);
});

test('a tap selects the exact sampled row band on both canvas grids', () => {
  for (const size of [240, 480]) {
    for (let y = 0; y < size; y++) {
      const beat = beatAtPixel(size, size, 13, 'scanline', size - 1, y);
      const { start, end } = scanBand(size, size, 13, 'scanline', beat);
      assert.ok(y >= start && y < end);
    }
  }
});

test('outside taps and missing images cannot select a phantom beat', () => {
  for (const [x, y] of [[-1, 0], [0, -1], [0, 80], [60, 0], [NaN, 0]]) {
    assert.equal(beatAtPixel(60, 80, 5, 'radial', x, y), null);
  }
  assert.equal(beatAtPixel(60, 80, 0, 'scanline', 3, 4), null);
});

function note(voice, midi, startBeat, durationBeats = 1) {
  return { voice, midi, startBeat, durationBeats, velocity: 90 };
}

test('pitch rises within each lane and a single repeated pitch stays centered', () => {
  const notes = [note('melody', 60, 0), note('melody', 64, 1), note('melody', 72, 2),
    note('bass', 40, 0), note('bass', 40, 1)];
  const model = buildScoreStripModel({ notes }, []);
  const [low, mid, high, bass, repeated] = model.noteRects;
  assert.ok(low.y > mid.y && mid.y > high.y);
  assert.equal(bass.y, repeated.y);
  const lane = model.lanes.find(l => l.id === 'bass');
  assert.equal(bass.y + bass.h / 2, lane.y + lane.height / 2);
  for (const r of model.noteRects) {
    const l = model.lanes.find(item => item.id === r.voice);
    assert.ok(r.y >= l.y && r.y + r.h <= l.y + l.height);
  }
});

test('score SVG preserves the pitch contours and separates the footer from beat numbers', () => {
  const notes = [note('pad', 64, 0), note('pad', 57, 1)];
  const model = buildScoreStripModel({ notes }, []);
  const svg = scoreStripSvgString(model);
  for (const r of model.noteRects) {
    assert.ok(svg.includes(`<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}"`));
  }
  assert.ok(model.height - 4 >= model.beatLabelY + 20);
});

test('motion lines track the analyzed lower note when a higher bell is still ringing', () => {
  const score = { beats: 2, notes: [note('bell', 84, 0, 2), note('bell', 79, 1),
    note('bass', 42, 0), note('bass', 45, 1)] };
  const model = buildScoreStripModel(score, []);
  const svg = voiceLeadingOverlaySvg(buildVoiceLeadingModel(score), model);
  const [high, low, bass, next] = model.noteRects;
  const center = r => (r.y + r.h / 2).toFixed(1);
  assert.ok(high.y < low.y && bass.y > next.y);
  for (const [a, b] of [[high, low], [bass, next]]) {
    assert.ok(svg.split('\n').some(line => line.includes(`y1="${center(a)}"`) && line.includes(`y2="${center(b)}"`)));
  }
});
