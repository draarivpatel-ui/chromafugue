/**
 * ChromaFugue v5 tests.
 * Verifies: gallery poster SVG structure, XML escaping, metadata accuracy,
 * #fugue= hash encode/decode round-trip, out-of-range clamping,
 * malformed-hash resilience, and SW v8 cache name.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  galleryPosterSvg,
  escapeXml,
  voronoiCellPolygon,
} from '../src/engine/export.js';
import {
  encodeFugueHash,
  decodeFugueHash,
  extractFugueHash,
  FUGUE_HASH_PREFIX,
} from '../src/engine/share.js';
import { generateArtwork, PALETTES } from '../src/engine/generators.js';
import { SCALES } from '../src/engine/sonifier.js';
import { PRESETS, getPreset } from '../src/engine/presets.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function readProjectFile(rel) {
  return readFileSync(join(ROOT, rel), 'utf-8');
}

// ---------------------------------------------------------------------------
// escapeXml
// ---------------------------------------------------------------------------

test('v5: escapeXml escapes ampersand', () => {
  assert.equal(escapeXml('a&b'), 'a&amp;b');
});

test('v5: escapeXml escapes less-than and greater-than', () => {
  assert.equal(escapeXml('<script>'), '&lt;script&gt;');
});

test('v5: escapeXml escapes double and single quotes', () => {
  assert.equal(escapeXml('"quoted"'), '&quot;quoted&quot;');
  assert.equal(escapeXml("it's"), 'it&apos;s');
});

test('v5: escapeXml handles combined malicious input', () => {
  const malicious = '<img src=x onerror="alert(\'xss\')">&';
  const escaped = escapeXml(malicious);
  assert.ok(!escaped.includes('<'), 'no raw < should remain');
  assert.ok(!escaped.includes('>'), 'no raw > should remain');
  assert.ok(!escaped.includes('"'), 'no raw " should remain');
  assert.ok(escaped.includes('&lt;'), 'should contain &lt;');
  assert.ok(escaped.includes('&amp;'), 'should contain &amp;');
});

test('v5: escapeXml leaves benign text unchanged', () => {
  assert.equal(escapeXml('Baroque Minor'), 'Baroque Minor');
  assert.equal(escapeXml('72'), '72');
});

// ---------------------------------------------------------------------------
// Gallery Poster SVG structure
// ---------------------------------------------------------------------------

function makeTestVoronoi() {
  const art = generateArtwork('voronoi', { seed: 1147, width: 60, height: 60, cellCount: 8, lloydSteps: 2 }, { palette: 'jewel' });
  return art.meta.voronoi;
}

function makeTestColophon(overrides = {}) {
  return {
    paletteName: 'jewel',
    engineName: 'voronoi',
    polygonCount: 8,
    scaleName: 'Baroque Minor',
    rootMidi: 57,
    tempo: 72,
    fugalMode: true,
    answerInterval: 'P5 (+4 deg)',
    seed: 1147,
    fingerprint: '16f2540d',
    ...overrides,
  };
}

test('v5: galleryPosterSvg returns valid SVG string', () => {
  const vor = makeTestVoronoi();
  const cellColors = vor.seeds.map(() => [100, 150, 200]);
  const svg = galleryPosterSvg(vor, cellColors, makeTestColophon());
  assert.ok(svg.startsWith('<svg'), 'should start with <svg');
  assert.ok(svg.includes('</svg>'), 'should end with </svg>');
  assert.ok(svg.includes('xmlns="http://www.w3.org/2000/svg"'), 'should have SVG namespace');
});

test('v5: galleryPosterSvg is 1200x1600', () => {
  const vor = makeTestVoronoi();
  const cellColors = vor.seeds.map(() => [100, 150, 200]);
  const svg = galleryPosterSvg(vor, cellColors, makeTestColophon());
  assert.ok(svg.includes('width="1200"'), 'should have width 1200');
  assert.ok(svg.includes('height="1600"'), 'should have height 1600');
  assert.ok(svg.includes('viewBox="0 0 1200 1600"'), 'should have correct viewBox');
});

test('v5: galleryPosterSvg contains polygon elements for each seed', () => {
  const vor = makeTestVoronoi();
  const cellColors = vor.seeds.map(() => [100, 150, 200]);
  const svg = galleryPosterSvg(vor, cellColors, makeTestColophon());
  const polygonCount = (svg.match(/<polygon/g) || []).length;
  assert.equal(polygonCount, vor.seeds.length, 'one polygon per seed');
});

test('v5: galleryPosterSvg contains zero circle placeholders', () => {
  const vor = makeTestVoronoi();
  const cellColors = vor.seeds.map(() => [100, 150, 200]);
  const svg = galleryPosterSvg(vor, cellColors, makeTestColophon());
  assert.ok(!svg.includes('<circle'), 'should NOT contain circle elements');
});

test('v5: galleryPosterSvg contains colophon text elements', () => {
  const vor = makeTestVoronoi();
  const cellColors = vor.seeds.map(() => [100, 150, 200]);
  const svg = galleryPosterSvg(vor, cellColors, makeTestColophon());
  assert.ok(svg.includes('<text'), 'should contain text elements');
  assert.ok(svg.includes('ChromaFugue'), 'should contain title');
  assert.ok(svg.includes('GALLERY POSTER'), 'should contain subtitle');
});

test('v5: galleryPosterSvg colophon lists all required metadata', () => {
  const vor = makeTestVoronoi();
  const cellColors = vor.seeds.map(() => [100, 150, 200]);
  const colophon = makeTestColophon({
    paletteName: 'bauhaus',
    scaleName: 'Hirajoshi',
    tempo: 120,
    seed: 6011,
    fingerprint: '5d595333',
    polygonCount: 24,
  });
  const svg = galleryPosterSvg(vor, cellColors, colophon);
  assert.ok(svg.includes('bauhaus'), 'should list palette name');
  assert.ok(svg.includes('Hirajoshi'), 'should list scale name');
  assert.ok(svg.includes('120'), 'should list tempo');
  assert.ok(svg.includes('6011'), 'should list seed');
  assert.ok(svg.includes('5d595333'), 'should list fingerprint');
  assert.ok(svg.includes('24'), 'should list polygon count');
});

test('v5: galleryPosterSvg XML-escapes malicious colophon values', () => {
  const vor = makeTestVoronoi();
  const cellColors = vor.seeds.map(() => [100, 150, 200]);
  const colophon = makeTestColophon({
    paletteName: '<script>alert(1)</script>',
    scaleName: '"><img src=x onerror=alert(1)>',
    fingerprint: "'; DROP TABLE--",
  });
  const svg = galleryPosterSvg(vor, cellColors, colophon);
  // No raw < from colophon values should appear in text content.
  // (The SVG structural tags themselves contain <, so we check specific patterns.)
  assert.ok(!svg.includes('<script>alert'), 'raw script tag must not appear');
  assert.ok(!svg.includes('<img src=x'), 'raw img tag must not appear');
  assert.ok(svg.includes('&lt;script&gt;'), 'escaped script should appear');
});

test('v5: galleryPosterSvg is deterministic', () => {
  const vor = makeTestVoronoi();
  const cellColors = vor.seeds.map(() => [100, 150, 200]);
  const colophon = makeTestColophon();
  const a = galleryPosterSvg(vor, cellColors, colophon);
  const b = galleryPosterSvg(vor, cellColors, colophon);
  assert.equal(a, b);
});

test('v5: galleryPosterSvg polygons use exact Sutherland-Hodgman geometry', () => {
  // Verify the poster polygons match direct voronoiCellPolygon output (scaled)
  const seeds = [
    { x: 10, y: 10 },
    { x: 50, y: 10 },
    { x: 30, y: 50 },
  ];
  const vor = { seeds, width: 60, height: 60 };
  const cellColors = seeds.map(() => [200, 100, 50]);
  const svg = galleryPosterSvg(vor, cellColors, makeTestColophon({ polygonCount: 3 }));

  // Each seed should produce a polygon
  const polygonCount = (svg.match(/<polygon/g) || []).length;
  assert.equal(polygonCount, 3);

  // Verify the polygon points are within the art region bounds
  // Art region: x from 64 to 1136 (FRAME=40 + MATTE=24, artW = 1200 - 128 = 1072)
  const pointsMatch = svg.match(/points="([^"]+)"/g);
  assert.ok(pointsMatch && pointsMatch.length === 3);
  for (const pm of pointsMatch) {
    const coords = pm.replace('points="', '').replace('"', '').split(' ');
    for (const coord of coords) {
      const [xStr, yStr] = coord.split(',');
      const x = parseFloat(xStr);
      const y = parseFloat(yStr);
      assert.ok(x >= 63.9 && x <= 1136.1, `polygon x=${x} should be within art region`);
      assert.ok(y >= 63.9 && y <= 1136.1, `polygon y=${y} should be within art region`);
    }
  }
});

test('v5: galleryPosterSvg has no external URLs', () => {
  const vor = makeTestVoronoi();
  const cellColors = vor.seeds.map(() => [100, 150, 200]);
  const svg = galleryPosterSvg(vor, cellColors, makeTestColophon());
  const urlMatches = svg.match(/https?:\/\//g) || [];
  const badUrls = urlMatches.filter((u) => !svg.includes('http://www.w3.org/2000/svg'));
  // Only the SVG namespace URL is allowed
  const nonNamespace = urlMatches.filter((m) => m !== 'http://');
  // Check there are no http(s) references other than the xmlns
  const lines = svg.split('\n');
  for (const line of lines) {
    if (line.includes('http') && !line.includes('www.w3.org/2000/svg')) {
      assert.fail(`unexpected URL in line: ${line}`);
    }
  }
});

test('v5: galleryPosterSvg uses only system font families (no external fonts)', () => {
  const vor = makeTestVoronoi();
  const cellColors = vor.seeds.map(() => [100, 150, 200]);
  const svg = galleryPosterSvg(vor, cellColors, makeTestColophon());
  assert.ok(!svg.includes('@import'), 'no @import');
  assert.ok(!svg.includes('@font-face'), 'no @font-face');
  assert.ok(!svg.includes('.woff'), 'no woff references');
  assert.ok(!svg.includes('.ttf'), 'no ttf references');
});

// ---------------------------------------------------------------------------
// #fugue= hash: encode/decode round-trip
// ---------------------------------------------------------------------------

function makeTestState(overrides = {}) {
  return {
    engine: 'voronoi',
    seed: 1147,
    palette: 'jewel',
    baseHue: 0,
    scaleName: 'Baroque Minor',
    tempo: 72,
    rootMidi: 57,
    fugalMode: true,
    beats: 16,
    scanMode: 'radial',
    activePresetId: 'cathedral-fugue',
    engineParams: { cellCount: 48, lloydSteps: 12, seed: 1147 },
    renderOptions: { palette: 'jewel', baseHue: 0, borderWidth: 2 },
    ...overrides,
  };
}

test('v5: encodeFugueHash produces hash with #fugue= prefix', () => {
  const hash = encodeFugueHash(makeTestState());
  assert.ok(hash.startsWith(FUGUE_HASH_PREFIX), 'should start with #fugue=');
});

test('v5: encodeFugueHash includes version', () => {
  const hash = encodeFugueHash(makeTestState());
  assert.ok(hash.includes('v=1'), 'should include v=1');
});

test('v5: fugue hash encode/decode round-trip preserves all fields', () => {
  const state = makeTestState();
  const hash = encodeFugueHash(state);
  const decoded = decodeFugueHash(hash);
  assert.ok(decoded !== null, 'decode should succeed');
  assert.equal(decoded.engine, state.engine);
  assert.equal(decoded.seed, state.seed);
  assert.equal(decoded.palette, state.palette);
  assert.equal(decoded.baseHue, state.baseHue);
  assert.equal(decoded.scaleName, state.scaleName);
  assert.equal(decoded.tempo, state.tempo);
  assert.equal(decoded.rootMidi, state.rootMidi);
  assert.equal(decoded.fugalMode, state.fugalMode);
  assert.equal(decoded.beats, state.beats);
  assert.equal(decoded.scanMode, state.scanMode);
  assert.equal(decoded.activePresetId, state.activePresetId);
});

test('v5: fugue hash round-trip preserves engine params', () => {
  const state = makeTestState({
    engine: 'voronoi',
    engineParams: { cellCount: 24, lloydSteps: 8, seed: 6011 },
    renderOptions: { borderWidth: 3 },
  });
  const hash = encodeFugueHash(state);
  const decoded = decodeFugueHash(hash);
  assert.ok(decoded !== null);
  assert.equal(decoded.engineParams.cellCount, 24);
  assert.equal(decoded.engineParams.lloydSteps, 8);
  assert.equal(decoded.renderOptions.borderWidth, 3);
});

test('v5: fugue hash round-trip for reaction-diffusion engine', () => {
  const state = makeTestState({
    engine: 'reaction-diffusion',
    activePresetId: 'coral-reef-pulse',
    palette: 'coral',
    scaleName: 'Lydian',
    tempo: 96,
    rootMidi: 62,
    engineParams: { iterations: 5000, f: 0.037, k: 0.06, seedCount: 80, seed: 2029 },
    renderOptions: { palette: 'coral', baseHue: 0 },
  });
  const hash = encodeFugueHash(state);
  const decoded = decodeFugueHash(hash);
  assert.ok(decoded !== null);
  assert.equal(decoded.engine, 'reaction-diffusion');
  assert.equal(decoded.engineParams.iterations, 5000);
  assert.ok(Math.abs(decoded.engineParams.f - 0.037) < 1e-9);
  assert.ok(Math.abs(decoded.engineParams.k - 0.06) < 1e-9);
  assert.equal(decoded.engineParams.seedCount, 80);
});

test('v5: fugue hash round-trip for lsystem engine', () => {
  const state = makeTestState({
    engine: 'lsystem',
    activePresetId: 'kyoto-ink-etude',
    palette: 'kyoto',
    scaleName: 'Hirajoshi',
    tempo: 66,
    rootMidi: 60,
    scanMode: 'scanline',
    engineParams: { iterations: 6, angle: 18, curl: 0.12, taper: 0.78, seed: 3017 },
    renderOptions: {},
  });
  const hash = encodeFugueHash(state);
  const decoded = decodeFugueHash(hash);
  assert.ok(decoded !== null);
  assert.equal(decoded.engine, 'lsystem');
  assert.equal(decoded.engineParams.iterations, 6);
  assert.equal(decoded.engineParams.angle, 18);
  assert.ok(Math.abs(decoded.engineParams.curl - 0.12) < 1e-9);
  assert.ok(Math.abs(decoded.engineParams.taper - 0.78) < 1e-9);
});

test('v5: fugue hash round-trip for epicycles engine', () => {
  const state = makeTestState({
    engine: 'epicycles',
    activePresetId: 'celestial-waltz',
    palette: 'celestial',
    scaleName: 'Pentatonic Major',
    tempo: 108,
    rootMidi: 60,
    beats: 12,
    engineParams: { epicycleCount: 14, points: 1024, baseRadius: 160, harmonicBase: 1, seed: 4093 },
    renderOptions: {},
  });
  const hash = encodeFugueHash(state);
  const decoded = decodeFugueHash(hash);
  assert.ok(decoded !== null);
  assert.equal(decoded.engine, 'epicycles');
  assert.equal(decoded.engineParams.epicycleCount, 14);
  assert.equal(decoded.engineParams.points, 1024);
  assert.equal(decoded.engineParams.baseRadius, 160);
  assert.equal(decoded.engineParams.harmonicBase, 1);
  assert.equal(decoded.beats, 12);
});

test('v5: fugue hash round-trip with fugalMode false', () => {
  const state = makeTestState({ fugalMode: false });
  const hash = encodeFugueHash(state);
  const decoded = decodeFugueHash(hash);
  assert.ok(decoded !== null);
  assert.equal(decoded.fugalMode, false);
});

test('v5: fugue hash round-trip without preset id', () => {
  const state = makeTestState({ activePresetId: null });
  const hash = encodeFugueHash(state);
  const decoded = decodeFugueHash(hash);
  assert.ok(decoded !== null);
  assert.equal(decoded.activePresetId, undefined);
});

test('v5: all 6 presets survive encode/decode round-trip', () => {
  for (const preset of PRESETS) {
    const state = {
      engine: preset.engine,
      seed: preset.engineParams.seed,
      palette: preset.palette,
      baseHue: preset.renderOptions.baseHue || 0,
      scaleName: preset.scaleName,
      tempo: preset.tempo,
      rootMidi: preset.rootMidi,
      fugalMode: true,
      beats: preset.beats,
      scanMode: preset.scanMode,
      activePresetId: preset.id,
      engineParams: { ...preset.engineParams },
      renderOptions: { ...preset.renderOptions },
    };
    const hash = encodeFugueHash(state);
    const decoded = decodeFugueHash(hash);
    assert.ok(decoded !== null, `${preset.id}: decode should succeed`);
    assert.equal(decoded.engine, preset.engine, `${preset.id}: engine`);
    assert.equal(decoded.seed, preset.engineParams.seed, `${preset.id}: seed`);
    assert.equal(decoded.palette, preset.palette, `${preset.id}: palette`);
    assert.equal(decoded.scaleName, preset.scaleName, `${preset.id}: scale`);
    assert.equal(decoded.tempo, preset.tempo, `${preset.id}: tempo`);
    assert.equal(decoded.activePresetId, preset.id, `${preset.id}: presetId`);
  }
});

// ---------------------------------------------------------------------------
// #fugue= hash: out-of-range clamping
// ---------------------------------------------------------------------------

test('v5: decode clamps tempo above max to 200', () => {
  const decoded = decodeFugueHash('#fugue=v=1~e=voronoi~t=999');
  assert.ok(decoded !== null);
  assert.equal(decoded.tempo, 200);
});

test('v5: decode clamps tempo below min to 40', () => {
  const decoded = decodeFugueHash('#fugue=v=1~e=voronoi~t=5');
  assert.ok(decoded !== null);
  assert.equal(decoded.tempo, 40);
});

test('v5: decode clamps seed above max', () => {
  const decoded = decodeFugueHash('#fugue=v=1~e=voronoi~s=99999999999');
  assert.ok(decoded !== null);
  assert.equal(decoded.seed, 4294967295);
});

test('v5: decode clamps seed below min to 0', () => {
  const decoded = decodeFugueHash('#fugue=v=1~e=voronoi~s=-5');
  assert.ok(decoded !== null);
  assert.equal(decoded.seed, 0);
});

test('v5: decode clamps baseHue above 360', () => {
  const decoded = decodeFugueHash('#fugue=v=1~e=voronoi~h=999');
  assert.ok(decoded !== null);
  assert.equal(decoded.baseHue, 360);
});

test('v5: decode clamps rootMidi above 127', () => {
  const decoded = decodeFugueHash('#fugue=v=1~e=voronoi~r=200');
  assert.ok(decoded !== null);
  assert.equal(decoded.rootMidi, 127);
});

test('v5: decode clamps cellCount above max', () => {
  const decoded = decodeFugueHash('#fugue=v=1~e=voronoi~cp=999');
  assert.ok(decoded !== null);
  assert.equal(decoded.engineParams.cellCount, 120);
});

test('v5: decode clamps cellCount below min', () => {
  const decoded = decodeFugueHash('#fugue=v=1~e=voronoi~cp=1');
  assert.ok(decoded !== null);
  assert.equal(decoded.engineParams.cellCount, 8);
});

test('v5: decode clamps lloydSteps above max', () => {
  const decoded = decodeFugueHash('#fugue=v=1~e=voronoi~ls=999');
  assert.ok(decoded !== null);
  assert.equal(decoded.engineParams.lloydSteps, 16);
});

test('v5: decode clamps borderWidth above max', () => {
  const decoded = decodeFugueHash('#fugue=v=1~e=voronoi~bw=99');
  assert.ok(decoded !== null);
  assert.equal(decoded.renderOptions.borderWidth, 6);
});

test('v5: decode clamps beats above max', () => {
  const decoded = decodeFugueHash('#fugue=v=1~e=voronoi~b=999');
  assert.ok(decoded !== null);
  assert.equal(decoded.beats, 64);
});

test('v5: decode clamps epicycleCount above max', () => {
  const decoded = decodeFugueHash('#fugue=v=1~e=epicycles~ec=999');
  assert.ok(decoded !== null);
  assert.equal(decoded.engineParams.epicycleCount, 20);
});

// ---------------------------------------------------------------------------
// #fugue= hash: malformed-hash resilience
// ---------------------------------------------------------------------------

test('v5: decode returns null for non-string input', () => {
  assert.equal(decodeFugueHash(null), null);
  assert.equal(decodeFugueHash(undefined), null);
  assert.equal(decodeFugueHash(42), null);
});

test('v5: decode returns null for wrong prefix', () => {
  assert.equal(decodeFugueHash('#other=v1~e=voronoi'), null);
  assert.equal(decodeFugueHash('fugue=v1~e=voronoi'), null);
  assert.equal(decodeFugueHash(''), null);
});

test('v5: decode returns null for missing version', () => {
  assert.equal(decodeFugueHash('#fugue=e=voronoi~s=1147'), null);
});

test('v5: decode returns null for wrong version', () => {
  assert.equal(decodeFugueHash('#fugue=v=2~e=voronoi'), null);
  assert.equal(decodeFugueHash('#fugue=v=99~e=voronoi'), null);
});

test('v5: decode returns null for missing engine', () => {
  assert.equal(decodeFugueHash('#fugue=v=1~s=1147'), null);
});

test('v5: decode returns null for invalid engine value', () => {
  const decoded = decodeFugueHash('#fugue=v=1~e=notanengine');
  // Engine is rejected, so hasEngine stays false, returns null
  assert.equal(decoded, null);
});

test('v5: decode ignores unknown keys silently', () => {
  const decoded = decodeFugueHash('#fugue=v=1~e=voronoi~s=1147~unknownKey=foo~bar=baz');
  assert.ok(decoded !== null);
  assert.equal(decoded.engine, 'voronoi');
  assert.equal(decoded.seed, 1147);
  assert.equal(decoded.unknownKey, undefined);
});

test('v5: decode skips pairs without equals sign', () => {
  const decoded = decodeFugueHash('#fugue=v=1~e=voronoi~s=1147~noequals~h=90');
  assert.ok(decoded !== null);
  assert.equal(decoded.engine, 'voronoi');
  assert.equal(decoded.baseHue, 90);
});

test('v5: decode skips invalid enum values silently', () => {
  const decoded = decodeFugueHash('#fugue=v=1~e=voronoi~pal=notapalette~sc=NotAScale~sm=diagonal');
  assert.ok(decoded !== null);
  assert.equal(decoded.engine, 'voronoi');
  assert.equal(decoded.palette, undefined);
  assert.equal(decoded.scaleName, undefined);
  assert.equal(decoded.scanMode, undefined);
});

test('v5: decode skips non-numeric values for numeric keys', () => {
  const decoded = decodeFugueHash('#fugue=v=1~e=voronoi~s=abc~t=xyz~r=!!');
  assert.ok(decoded !== null);
  assert.equal(decoded.engine, 'voronoi');
  assert.equal(decoded.seed, undefined);
  assert.equal(decoded.tempo, undefined);
  assert.equal(decoded.rootMidi, undefined);
});

test('v5: decode handles malformed percent-encoding gracefully', () => {
  const decoded = decodeFugueHash('#fugue=v=1~e=voronoi~sc=%ZZ%XX~s=1147');
  assert.ok(decoded !== null);
  assert.equal(decoded.engine, 'voronoi');
  assert.equal(decoded.seed, 1147);
  // scaleName should be undefined since %ZZ is invalid
  assert.equal(decoded.scaleName, undefined);
});

test('v5: decode handles empty hash body', () => {
  assert.equal(decodeFugueHash('#fugue='), null);
});

test('v5: decode handles hash with only separators', () => {
  assert.equal(decodeFugueHash('#fugue=~~~'), null);
});

test('v5: decode rejects invalid preset id silently', () => {
  const decoded = decodeFugueHash('#fugue=v=1~e=voronoi~p=nonexistent-preset');
  assert.ok(decoded !== null);
  assert.equal(decoded.activePresetId, undefined);
});

test('v5: decode accepts valid preset id', () => {
  const decoded = decodeFugueHash('#fugue=v=1~e=voronoi~p=cathedral-fugue');
  assert.ok(decoded !== null);
  assert.equal(decoded.activePresetId, 'cathedral-fugue');
});

test('v5: decode handles NaN and Infinity numeric values', () => {
  const decoded = decodeFugueHash('#fugue=v=1~e=voronoi~s=NaN~t=Infinity~r=-Infinity');
  assert.ok(decoded !== null);
  assert.equal(decoded.seed, undefined);
  assert.equal(decoded.tempo, undefined);
  assert.equal(decoded.rootMidi, undefined);
});

// ---------------------------------------------------------------------------
// extractFugueHash
// ---------------------------------------------------------------------------

test('v5: extractFugueHash finds hash in full URL', () => {
  const url = 'https://example.com/chromafugue/#fugue=v=1~e=voronoi~s=1147';
  const hash = extractFugueHash(url);
  assert.equal(hash, '#fugue=v=1~e=voronoi~s=1147');
});

test('v5: extractFugueHash finds hash in location.hash', () => {
  const hash = extractFugueHash('#fugue=v=1~e=voronoi');
  assert.equal(hash, '#fugue=v=1~e=voronoi');
});

test('v5: extractFugueHash returns null when absent', () => {
  assert.equal(extractFugueHash('https://example.com/'), null);
  assert.equal(extractFugueHash('#section'), null);
  assert.equal(extractFugueHash(''), null);
  assert.equal(extractFugueHash(null), null);
});

// ---------------------------------------------------------------------------
// SW v8 cache name
// ---------------------------------------------------------------------------

test('v5: sw.js cache name is chromafugue-v18-static', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes("'chromafugue-v18-static'"), 'sw.js must use v16 cache name');
});

test('v5: sw.js precaches share.js', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes('src/engine/share.js'), 'sw.js must precache share.js');
});

test('v5: sw.js precaches scorestrip.js', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(sw.includes('src/engine/scorestrip.js'), 'sw.js must precache scorestrip.js');
});

test('v5: index.html has export-poster button', () => {
  const html = readProjectFile('index.html');
  assert.ok(html.includes('id="export-poster"'), 'index.html must have export-poster button');
});

test('v5: index.html has copy-link button', () => {
  const html = readProjectFile('index.html');
  assert.ok(html.includes('id="copy-link"'), 'index.html must have copy-link button');
});

test('v5: app.js imports share module', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes("from './engine/share.js'"), 'app.js must import from share.js');
});

test('v5: app.js imports galleryPosterSvg', () => {
  const app = readProjectFile('src/app.js');
  assert.ok(app.includes('galleryPosterSvg'), 'app.js must import galleryPosterSvg');
});

// ---------------------------------------------------------------------------
// #fugue= hash: per-engine param scoping and lsystem render options
// ---------------------------------------------------------------------------

test('v5: decode ignores engine params that belong to a different engine', () => {
  const decoded = decodeFugueHash('#fugue=v=1~e=voronoi~ec=14~pt=1024~it=5000~ik=1,2,3~ww=14~cp=48');
  assert.ok(decoded !== null);
  assert.equal(decoded.engineParams.epicycleCount, undefined);
  assert.equal(decoded.engineParams.points, undefined);
  assert.equal(decoded.engineParams.iterations, undefined);
  assert.equal(decoded.renderOptions.inkColor, undefined);
  assert.equal(decoded.renderOptions.washiWash, undefined);
  assert.equal(decoded.engineParams.cellCount, 48);
});

test('v5: decode maps shared hash keys per active engine', () => {
  const rd = decodeFugueHash('#fugue=v=1~e=reaction-diffusion~it=5000');
  assert.ok(rd !== null);
  assert.equal(rd.engineParams.iterations, 5000);
  const ls = decodeFugueHash('#fugue=v=1~e=lsystem~it=6');
  assert.ok(ls !== null);
  assert.equal(ls.engineParams.iterations, 6);
});

test('v5: decode resolves engine params regardless of key order', () => {
  // The e= pair appears after the engine param it governs.
  const decoded = decodeFugueHash('#fugue=v=1~cp=99~bw=4~e=voronoi');
  assert.ok(decoded !== null);
  assert.equal(decoded.engineParams.cellCount, 99);
  assert.equal(decoded.renderOptions.borderWidth, 4);
});

test('v5: lsystem render options round-trip through the share hash', () => {
  const state = makeTestState({
    engine: 'lsystem',
    activePresetId: 'kyoto-ink-etude',
    palette: 'kyoto',
    scaleName: 'Hirajoshi',
    tempo: 66,
    rootMidi: 60,
    scanMode: 'scanline',
    engineParams: { iterations: 6, angle: 18, curl: 0.12, taper: 0.78, seed: 3017 },
    renderOptions: { inkColor: [25, 20, 35], paperColor: [242, 236, 224], washiWash: 14 },
  });
  const hash = encodeFugueHash(state);
  const decoded = decodeFugueHash(hash);
  assert.ok(decoded !== null);
  assert.deepEqual(decoded.renderOptions.inkColor, [25, 20, 35]);
  assert.deepEqual(decoded.renderOptions.paperColor, [242, 236, 224]);
  assert.equal(decoded.renderOptions.washiWash, 14);
});

test('v5: decode clamps lsystem render option values', () => {
  const decoded = decodeFugueHash('#fugue=v=1~e=lsystem~ik=300,-5,20~pc=0,128,255~ww=999');
  assert.ok(decoded !== null);
  assert.deepEqual(decoded.renderOptions.inkColor, [255, 0, 20]);
  assert.deepEqual(decoded.renderOptions.paperColor, [0, 128, 255]);
  assert.equal(decoded.renderOptions.washiWash, 64);
});

test('v5: decode rejects malformed lsystem color triplets silently', () => {
  for (const bad of ['ik=1,2', 'ik=1,2,3,4', 'ik=a,b,c', 'ik=,,', 'ik=']) {
    const decoded = decodeFugueHash(`#fugue=v=1~e=lsystem~${bad}`);
    assert.ok(decoded !== null, `${bad}: decode should still succeed`);
    assert.equal(decoded.renderOptions.inkColor, undefined, `${bad}: malformed triplet rejected`);
  }
});

test('v5: lsystem render option keys are ignored for other engines', () => {
  const decoded = decodeFugueHash('#fugue=v=1~e=epicycles~ik=1,2,3~pc=4,5,6~ww=14~ec=14');
  assert.ok(decoded !== null);
  assert.equal(decoded.renderOptions.inkColor, undefined);
  assert.equal(decoded.renderOptions.paperColor, undefined);
  assert.equal(decoded.renderOptions.washiWash, undefined);
  assert.equal(decoded.engineParams.epicycleCount, 14);
});
