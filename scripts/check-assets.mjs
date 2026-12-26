#!/usr/bin/env node
// Guard for the carGo page: catches broken file paths and syntax errors before they reach GitHub Pages.
//   node scripts/check-assets.mjs
// Fails (exit 1) when:
//   - a local src/href in index.html points at a missing file
//   - a relative ES module import in a tracked .js file points at a missing file
//   - a literal model/texture path loaded by index.html's scripts does not exist (GLTFLoader.setPath is honoured)
//   - a tracked .js file does not parse
//   - node_modules/ is tracked by git
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import os from 'node:os';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const errors = [];
const tracked = execFileSync('git', ['ls-files'], { cwd: ROOT }).toString().split('\n').filter(Boolean);

if (tracked.some((f) => f.startsWith('node_modules/'))) errors.push('node_modules/ is tracked by git; run: git rm -r --cached node_modules');

const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const pageScripts = [];
for (const m of html.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/g)) {
  const u = m[1];
  if (/^(https?:|data:|#|\/\/)/i.test(u)) continue;
  // a bare word with no slash or extension (the author link href="xxx") is a placeholder link, not a file
  if (!/[/.]/.test(u)) continue;
  if (!fs.existsSync(path.join(ROOT, u))) errors.push('index.html: ' + u + ' does not exist');
  if (u.endsWith('.js')) pageScripts.push(u.replace(/^\.\//, ''));
}

// scripts reachable from index.html through relative imports
const reach = new Set();
const queue = [...pageScripts];
while (queue.length) {
  const f = queue.shift();
  if (reach.has(f) || !fs.existsSync(path.join(ROOT, f))) continue;
  reach.add(f);
  const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
  for (const m of src.matchAll(/\b(?:import|export)\b[^;'"]*?from\s*["'](\.[^"']+)["']|\bimport\s*\(\s*["'](\.[^"']+)["']\s*\)|\bimport\s*["'](\.[^"']+)["']/g)) {
    const spec = m[1] || m[2] || m[3];
    const target = path.normalize(path.join(path.dirname(f), spec));
    if (!fs.existsSync(path.join(ROOT, target))) errors.push(f + ': import ' + spec + ' does not exist');
    else queue.push(target);
  }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'check-assets-'));
for (const f of tracked.filter((f) => f.endsWith('.js') && !f.startsWith('node_modules/'))) {
  const t = path.join(tmp, 'probe.mjs');
  fs.writeFileSync(t, fs.readFileSync(path.join(ROOT, f)));
  try { execFileSync(process.execPath, ['--check', t], { stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (e) {
    const t2 = path.join(tmp, 'probe.js');
    fs.writeFileSync(t2, fs.readFileSync(path.join(ROOT, f)));
    try { execFileSync(process.execPath, ['--check', t2], { stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (e2) { errors.push(f + ': does not parse'); }
  }
}
fs.rmSync(tmp, { recursive: true, force: true });

// literal asset loads in the scripts the page uses
for (const f of reach) {
  const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
  const base = (src.match(/setPath\(\s*['"]([^'"]+)['"]\s*\)/) || [])[1] || '';
  for (const m of src.matchAll(/\.load\(\s*['"]([^'"]+\.(?:glb|gltf|bin|hdr|jpg|png))['"]/g)) {
    const u = m[1];
    if (/^https?:/i.test(u)) continue;
    const candidates = [path.join(ROOT, base, u), path.join(ROOT, u)];
    if (!candidates.some((c) => fs.existsSync(c))) errors.push(f + ': loads ' + u + ', which does not exist' + (base ? ' (loader path ' + base + ')' : ''));
  }
  // .gltf files reference their .bin buffers and images by uri
  for (const m of src.matchAll(/\.load\(\s*['"]([^'"]+\.gltf)['"]/g)) {
    for (const c of [path.join(ROOT, base, m[1]), path.join(ROOT, m[1])]) {
      if (!fs.existsSync(c)) continue;
      const g = JSON.parse(fs.readFileSync(c, 'utf8'));
      for (const b of [...(g.buffers || []), ...(g.images || [])]) {
        if (!b.uri || /^(data:|https?:)/i.test(b.uri)) continue;
        if (!fs.existsSync(path.join(path.dirname(c), decodeURIComponent(b.uri)))) errors.push(path.relative(ROOT, c) + ': references ' + b.uri + ', which does not exist');
      }
      break;
    }
  }
}

for (const e of errors) console.log('error: ' + e);
console.log('check-assets: ' + reach.size + ' page script(s), ' + errors.length + ' error(s)');
process.exit(errors.length ? 1 : 0);
