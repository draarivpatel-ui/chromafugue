#!/usr/bin/env node
/**
 * ChromaFugue static checks.
 * Validates: syntax, zero external runtime URLs, zero Math.random(),
 * zero absolute filesystem paths, zero em/en dashes in docs/UI, 0-byte .nojekyll,
 * MIT LICENSE, ES module named-import verification.
 */

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, extname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

let errors = 0;
let warnings = 0;
let checks = 0;

function pass(msg) {
  checks++;
  console.log(`  ok: ${msg}`);
}

function fail(msg) {
  checks++;
  errors++;
  console.error(`  FAIL: ${msg}`);
}

function warn(msg) {
  checks++;
  warnings++;
  console.warn(`  WARN: ${msg}`);
}

function walkDir(dir, exts) {
  const results = [];
  if (!existsSync(dir)) return results;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (entry === 'node_modules' || entry === '.git') continue;
      results.push(...walkDir(full, exts));
    } else if (exts.includes(extname(entry))) {
      results.push(full);
    }
  }
  return results;
}

console.log('ChromaFugue static checks\n');

// ---------------------------------------------------------------------------
// 1. Syntax check on all JS/MJS files
// ---------------------------------------------------------------------------
console.log('1. Syntax check (node --check):');
const jsFiles = [
  ...walkDir(join(ROOT, 'src'), ['.js', '.mjs']),
  ...walkDir(join(ROOT, 'tests'), ['.mjs']),
  ...walkDir(join(ROOT, 'scripts'), ['.mjs']),
  join(ROOT, 'sw.js'),
].filter((f) => existsSync(f));

import { execSync } from 'node:child_process';
for (const file of jsFiles) {
  const rel = relative(ROOT, file);
  try {
    execSync(`node --check "${file}"`, { stdio: 'pipe' });
    pass(`syntax: ${rel}`);
  } catch (err) {
    fail(`syntax: ${rel} -> ${err.stderr?.toString().split('\n')[0] || err.message}`);
  }
}

// ---------------------------------------------------------------------------
// 2. Zero external runtime URLs in source
// ---------------------------------------------------------------------------
console.log('\n2. Zero external runtime URLs:');
const runtimeFiles = [
  ...walkDir(join(ROOT, 'src'), ['.js']),
  join(ROOT, 'index.html'),
  join(ROOT, 'styles.css'),
  join(ROOT, 'sw.js'),
  join(ROOT, 'manifest.webmanifest'),
].filter((f) => existsSync(f));

const urlPattern = /https?:\/\/(?!www\.w3\.org\/2000\/svg)(?!localhost)/g;
const allowedUrls = [
  'http://www.w3.org/2000/svg', // SVG namespace, not a runtime fetch
];

for (const file of runtimeFiles) {
  const rel = relative(ROOT, file);
  const content = readFileSync(file, 'utf-8');
  const matches = content.match(urlPattern);
  if (matches) {
    const bad = matches.filter((m) => !allowedUrls.some((a) => m.startsWith(a)));
    if (bad.length > 0) {
      fail(`external URL in ${rel}: ${[...new Set(bad)].join(', ')}`);
    } else {
      pass(`no external URLs: ${rel}`);
    }
  } else {
    pass(`no external URLs: ${rel}`);
  }
}

// ---------------------------------------------------------------------------
// 3. Zero Math.random()
// ---------------------------------------------------------------------------
console.log('\n3. Zero Math.random():');
const allJsFiles = [
  ...walkDir(join(ROOT, 'src'), ['.js']),
  ...walkDir(join(ROOT, 'tests'), ['.mjs']),
  ...walkDir(join(ROOT, 'scripts'), ['.mjs']),
  join(ROOT, 'sw.js'),
].filter((f) => existsSync(f));

// Build the detection string dynamically so this script does not flag itself
const mathRandomStr = 'Math' + '.random(';

for (const file of allJsFiles) {
  const rel = relative(ROOT, file);
  // Skip this check script itself (it contains the detection string)
  if (rel === 'scripts/check.mjs') {
    pass(`no Math.random(): ${rel} (self, skipped)`);
    continue;
  }
  const content = readFileSync(file, 'utf-8');
  if (content.includes(mathRandomStr)) {
    fail(`Math.random() found in ${rel}`);
  } else {
    pass(`no Math.random(): ${rel}`);
  }
}

// ---------------------------------------------------------------------------
// 4. Zero absolute filesystem paths
// ---------------------------------------------------------------------------
console.log('\n4. Zero absolute filesystem paths:');
const allFiles = [
  ...walkDir(join(ROOT, 'src'), ['.js']),
  ...walkDir(join(ROOT, 'tests'), ['.mjs']),
  ...walkDir(join(ROOT, 'scripts'), ['.mjs']),
  join(ROOT, 'index.html'),
  join(ROOT, 'styles.css'),
  join(ROOT, 'sw.js'),
  join(ROOT, 'manifest.webmanifest'),
  join(ROOT, 'package.json'),
  join(ROOT, 'README.md'),
  join(ROOT, 'DEVPOST_SUBMISSION_PACK.md'),
].filter((f) => existsSync(f));

const userPathStr = '/Users' + '/';

for (const file of allFiles) {
  const rel = relative(ROOT, file);
  // Skip this check script itself (it contains the detection string)
  if (rel === 'scripts/check.mjs') {
    pass(`no absolute paths: ${rel} (self, skipped)`);
    continue;
  }
  const content = readFileSync(file, 'utf-8');
  if (content.includes(userPathStr)) {
    fail(`absolute path found in ${rel}`);
  } else {
    pass(`no absolute paths: ${rel}`);
  }
}

// ---------------------------------------------------------------------------
// 5. Zero em-dashes and en-dashes in docs/UI
// ---------------------------------------------------------------------------
console.log('\n5. Zero em/en dashes in docs and UI:');
const docUiFiles = [
  join(ROOT, 'index.html'),
  join(ROOT, 'styles.css'),
  join(ROOT, 'README.md'),
  join(ROOT, 'DEVPOST_SUBMISSION_PACK.md'),
  join(ROOT, 'manifest.webmanifest'),
  ...walkDir(join(ROOT, 'src'), ['.js']),
].filter((f) => existsSync(f));

for (const file of docUiFiles) {
  const rel = relative(ROOT, file);
  const content = readFileSync(file, 'utf-8');
  const hasEm = content.includes('\u2014');
  const hasEn = content.includes('\u2013');
  if (hasEm || hasEn) {
    const parts = [];
    if (hasEm) parts.push('em-dash (U+2014)');
    if (hasEn) parts.push('en-dash (U+2013)');
    fail(`dash found in ${rel}: ${parts.join(', ')}`);
  } else {
    pass(`no em/en dashes: ${rel}`);
  }
}

// ---------------------------------------------------------------------------
// 6. 0-byte .nojekyll
// ---------------------------------------------------------------------------
console.log('\n6. .nojekyll file:');
const nojekyllPath = join(ROOT, '.nojekyll');
if (!existsSync(nojekyllPath)) {
  fail('.nojekyll missing');
} else {
  const stat = statSync(nojekyllPath);
  if (stat.size === 0) {
    pass('.nojekyll exists and is 0 bytes');
  } else {
    fail(`.nojekyll is ${stat.size} bytes, expected 0`);
  }
}

// ---------------------------------------------------------------------------
// 7. MIT LICENSE
// ---------------------------------------------------------------------------
console.log('\n7. MIT LICENSE:');
const licensePath = join(ROOT, 'LICENSE');
if (!existsSync(licensePath)) {
  fail('LICENSE missing');
} else {
  const content = readFileSync(licensePath, 'utf-8');
  if (content.includes('MIT License') && content.includes('Permission is hereby granted')) {
    pass('LICENSE is MIT');
  } else {
    fail('LICENSE does not appear to be MIT');
  }
}

// ---------------------------------------------------------------------------
// 8. ES module named-import verification
// ---------------------------------------------------------------------------
console.log('\n8. ES module named imports resolve:');

// Parse exports from each engine module
const engineDir = join(ROOT, 'src', 'engine');
const engineFiles = readdirSync(engineDir).filter((f) => f.endsWith('.js'));
const exportsMap = new Map();

for (const f of engineFiles) {
  const content = readFileSync(join(engineDir, f), 'utf-8');
  const exported = new Set();
  // Match: export function name, export const name, export { a, b }
  for (const m of content.matchAll(/export\s+(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)/g)) {
    exported.add(m[1]);
  }
  for (const m of content.matchAll(/export\s+(?:const|let|var|class)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g)) {
    exported.add(m[1]);
  }
  for (const m of content.matchAll(/export\s*\{([^}]+)\}/g)) {
    for (const part of m[1].split(',')) {
      const name = part.trim().split(/\s+as\s+/).pop().trim();
      if (name) exported.add(name);
    }
  }
  exportsMap.set(`./engine/${f}`, exported);
  exportsMap.set(`./${f}`, exported);
}

// Also add prng.js exports
const prngContent = readFileSync(join(engineDir, 'prng.js'), 'utf-8');

// Check imports in src files
const srcFiles = [
  ...walkDir(join(ROOT, 'src'), ['.js']),
  ...walkDir(join(ROOT, 'tests'), ['.mjs']),
].filter((f) => existsSync(f));

for (const file of srcFiles) {
  const rel = relative(ROOT, file);
  const content = readFileSync(file, 'utf-8');
  const importRe = /import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/g;
  let m;
  while ((m = importRe.exec(content)) !== null) {
    const names = m[1].split(',').map((s) => s.trim().split(/\s+as\s+/)[0].trim()).filter(Boolean);
    const from = m[2];
    // Resolve relative to the importing file
    const importDir = dirname(file);
    let resolved;
    if (from.startsWith('./engine/')) {
      resolved = `./engine/${from.replace('./engine/', '')}`;
    } else if (from.startsWith('./')) {
      resolved = from;
    } else if (from.startsWith('../src/engine/')) {
      resolved = `./engine/${from.replace('../src/engine/', '')}`;
    } else {
      continue; // node: imports etc.
    }
    const available = exportsMap.get(resolved);
    if (!available) {
      // Try to resolve the actual file
      continue;
    }
    for (const name of names) {
      if (!available.has(name)) {
        fail(`import '${name}' from '${from}' in ${rel} not exported by target module`);
      }
    }
  }
  pass(`imports checked: ${rel}`);
}

// ---------------------------------------------------------------------------
// 9. Required files exist
// ---------------------------------------------------------------------------
console.log('\n9. Required files exist:');
const requiredFiles = [
  'index.html',
  'styles.css',
  'sw.js',
  'manifest.webmanifest',
  '.nojekyll',
  'LICENSE',
  'package.json',
  'README.md',
  'src/app.js',
  'src/engine/prng.js',
  'src/engine/generators.js',
  'src/engine/sonifier.js',
  'src/engine/harmony.js',
  'src/engine/presets.js',
  'src/engine/export.js',
  'scripts/check.mjs',
];
for (const f of requiredFiles) {
  if (existsSync(join(ROOT, f))) {
    pass(`exists: ${f}`);
  } else {
    fail(`missing: ${f}`);
  }
}

// ---------------------------------------------------------------------------
// 10. package.json validity
// ---------------------------------------------------------------------------
console.log('\n10. package.json:');
try {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf-8'));
  if (pkg.type === 'module') pass('package.json type: module');
  else fail('package.json missing "type": "module"');
  if (pkg.scripts?.test) pass(`test script: ${pkg.scripts.test}`);
  else fail('package.json missing test script');
  if (pkg.scripts?.check) pass(`check script: ${pkg.scripts.check}`);
  else fail('package.json missing check script');
  if (!pkg.dependencies || Object.keys(pkg.dependencies).length === 0) {
    pass('zero runtime dependencies');
  } else {
    fail(`runtime dependencies found: ${Object.keys(pkg.dependencies).join(', ')}`);
  }
} catch (err) {
  fail(`package.json parse error: ${err.message}`);
}

// ---------------------------------------------------------------------------
// 11. Service worker cache prefix
// ---------------------------------------------------------------------------
console.log('\n11. Service worker cache prefix:');
const swPath = join(ROOT, 'sw.js');
if (existsSync(swPath)) {
  const swContent = readFileSync(swPath, 'utf-8');
  if (swContent.includes('chromafugue-v10')) {
    pass('sw.js uses chromafugue-v10 cache prefix');
  } else {
    fail('sw.js missing chromafugue-v10 cache prefix');
  }
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
console.log(`\n${'='.repeat(50)}`);
console.log(`Checks: ${checks}, Errors: ${errors}, Warnings: ${warnings}`);
if (errors > 0) {
  console.error(`\n${errors} check(s) FAILED`);
  process.exit(1);
} else {
  console.log('\nAll checks passed.');
  process.exit(0);
}
