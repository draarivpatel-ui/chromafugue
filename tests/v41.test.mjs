/**
 * ChromaFugue v4.1 tests.
 * Verifies: desktop #fugal-toggle meets WCAG 2.5.8 (>= 24px),
 * mobile touch target >= 44px, :focus-visible present,
 * and SW cache name is chromafugue-v13-static (bumped in v7).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function readProjectFile(rel) {
  return readFileSync(join(ROOT, rel), 'utf-8');
}

// Extract the px value from a CSS declaration block for a given selector.
// Returns the value of the first matching "property: Npx" inside the block.
function cssPropInBlock(css, selector, property) {
  const selIdx = css.indexOf(selector);
  if (selIdx === -1) return null;
  const blockStart = css.indexOf('{', selIdx);
  if (blockStart === -1) return null;
  let depth = 1;
  let i = blockStart + 1;
  while (i < css.length && depth > 0) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}') depth--;
    i++;
  }
  const block = css.slice(blockStart + 1, i - 1);
  const re = new RegExp(`${property}\\s*:\\s*(\\d+)px`);
  const m = block.match(re);
  return m ? parseInt(m[1], 10) : null;
}

// ---------------------------------------------------------------------------
// Desktop #fugal-toggle meets WCAG 2.5.8 (target size >= 24x24 CSS px)
// ---------------------------------------------------------------------------

test('v4.1: desktop #fugal-toggle width >= 24px (WCAG 2.5.8)', () => {
  const css = readProjectFile('styles.css');
  // The base (desktop) rule appears before any @media block.
  const mediaIdx = css.indexOf('@media');
  const desktopCss = mediaIdx === -1 ? css : css.slice(0, mediaIdx);
  const w = cssPropInBlock(desktopCss, '#fugal-toggle', 'width');
  assert.ok(w !== null, 'desktop #fugal-toggle must have an explicit width');
  assert.ok(w >= 24, `desktop #fugal-toggle width ${w}px must be >= 24px`);
});

test('v4.1: desktop #fugal-toggle height >= 24px (WCAG 2.5.8)', () => {
  const css = readProjectFile('styles.css');
  const mediaIdx = css.indexOf('@media');
  const desktopCss = mediaIdx === -1 ? css : css.slice(0, mediaIdx);
  const h = cssPropInBlock(desktopCss, '#fugal-toggle', 'height');
  assert.ok(h !== null, 'desktop #fugal-toggle must have an explicit height');
  assert.ok(h >= 24, `desktop #fugal-toggle height ${h}px must be >= 24px`);
});

test('v4.1: #fugal-toggle has a :focus-visible rule', () => {
  const css = readProjectFile('styles.css');
  assert.ok(
    css.includes('#fugal-toggle:focus-visible'),
    'styles.css must define #fugal-toggle:focus-visible'
  );
});

// ---------------------------------------------------------------------------
// Mobile #fugal-toggle remains >= 44px touch target
// ---------------------------------------------------------------------------

test('v4.1: mobile #fugal-toggle stays >= 44px', () => {
  const css = readProjectFile('styles.css');
  // Find the @media (max-width: 600px) block and check #fugal-toggle inside it.
  const mobileIdx = css.indexOf('@media (max-width: 600px)');
  assert.ok(mobileIdx !== -1, 'mobile @media (max-width: 600px) block must exist');
  const mobileCss = css.slice(mobileIdx);
  const w = cssPropInBlock(mobileCss, '#fugal-toggle', 'width');
  const h = cssPropInBlock(mobileCss, '#fugal-toggle', 'height');
  assert.ok(w !== null && w >= 44, `mobile #fugal-toggle width ${w}px must be >= 44px`);
  assert.ok(h !== null && h >= 44, `mobile #fugal-toggle height ${h}px must be >= 44px`);
});

// ---------------------------------------------------------------------------
// Service worker cache name is chromafugue-v13-static (bumped in v7)
// ---------------------------------------------------------------------------

test('v4.1: sw.js cache name is chromafugue-v13-static', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(
    sw.includes("'chromafugue-v13-static'"),
    'sw.js must use chromafugue-v13-static as CACHE_NAME'
  );
  assert.ok(
    !sw.includes('chromafugue-v12-static'),
    'sw.js must not reference the old v12 cache name'
  );
});

test('v4.1: sw.js keeps strict chromafugue- prefix scoping on activate', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(
    sw.includes("startsWith('chromafugue-')"),
    'sw.js activate handler must scope cleanup to chromafugue- prefix'
  );
});

test('v4.1: sw.js uses ignoreSearch for cache matching', () => {
  const sw = readProjectFile('sw.js');
  assert.ok(
    sw.includes('ignoreSearch: true'),
    'sw.js must use ignoreSearch: true for cache matching'
  );
});

test('v4.1: check.mjs asserts chromafugue-v13 cache prefix', () => {
  const check = readProjectFile('scripts/check.mjs');
  assert.ok(
    check.includes('chromafugue-v13'),
    'scripts/check.mjs must validate the chromafugue-v13 cache prefix'
  );
});
