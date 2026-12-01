#!/usr/bin/env node
// Build the public index with verified geometry and authorship from the adding commit.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkLayout, layoutText, loadSpec, ID_RE } from '../desk-check/layout.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SPEC_DIR = join(ROOT, 'desk', 'items');
const HANDLE_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const NOREPLY_RE = /^(?:[0-9]+\+)?([A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38})@users\.noreply\.github\.com$/i;
const DESK_APP_RE = /^\d+\+loopfunder-desk\[bot\]@users\.noreply\.github\.com$/;
const BUILDER_LINE_RE = /^Builder: ~([A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38})$/;

export function handleFrom({ email, name }) {
  const m = NOREPLY_RE.exec(email ?? '');
  if (m) return m[1].toLowerCase();
  if (typeof name === 'string' && HANDLE_RE.test(name)) return name.toLowerCase();
  return null;
}

export function authorFrom({ email, name, message }) {
  if (DESK_APP_RE.test(email ?? '')) {
    for (const line of String(message ?? '').split(/\r?\n/)) {
      const m = BUILDER_LINE_RE.exec(line);
      if (m) return `~${m[1].toLowerCase()}`;
    }
  }
  return handleFrom({ email, name });
}

// git log output, one record per adding commit ("e-mail NUL name NUL message RS"), newest first
// (--topo-order: a commit is listed before its ancestors whatever its date says). The commit that
// added the file as it exists now is the first record.
export function parseLog(out) {
  const records = String(out).split('\x1e').map((r) => r.replace(/^\n/, '')).filter((r) => r.trim());
  const newest = records[0];
  if (!newest) return {};
  const [email, name, message] = newest.split('\0');
  return { email, name, message };
}

const isSeed = (id) => /^t00[1-3]$/.test(id);

export function buildLayoutsIndex(entries, specsDir = SPEC_DIR) {
  const layouts = [];
  const skipped = [];
  const existing = [];
  const cache = new Map();
  for (const entry of entries.toSorted((a, b) => a.file.localeCompare(b.file, 'en'))) {
    const id = entry.file.replace(/\.json$/, '');
    try {
      const spec = loadSpec(specsDir, id, cache);
      const text = entry.bytes ? layoutText(entry.bytes) : entry.text;
      const result = checkLayout(text, { expectedId: id, ...spec, existing });
      if (!result.ok) throw new Error(result.errors[0]);
      existing.push({ name: entry.file, key: result.key });
      layouts.push({
        id,
        title: result.title,
        author: authorFrom(entry) ?? (isSeed(id) ? 'Loopfunder' : 'unknown'),
        set: spec.setName,
        setTitle: spec.preparedSet.title,
        ...result.stats,
        polygons: result.polygons,
      });
    } catch (error) {
      skipped.push({ file: entry.file, reason: error.message });
    }
  }
  return { index: { version: 1, generated_by: 'tools/registry/build-layouts-index.mjs', layouts }, skipped };
}

export function addedBy(file, cwd = ROOT) {
  try {
    return parseLog(execFileSync('git', ['log', '--topo-order', '--diff-filter=A', '--format=%ae%x00%an%x00%B%x1e', '--', `layouts/${file}`], { cwd, stdio: ['ignore', 'pipe', 'ignore'] }).toString());
  } catch {
    return {};
  }
}

function main() {
  const dir = join(ROOT, 'layouts');
  const files = readdirSync(dir).filter((f) => f.endsWith('.json') && ID_RE.test(f.slice(0, -5)));
  const useHistory = !process.argv.includes('--no-history');
  const entries = files.map((file) => ({
    file, bytes: readFileSync(join(dir, file)), ...(useHistory ? addedBy(file) : {}),
  }));
  const { index, skipped } = buildLayoutsIndex(entries);
  // A bad base contribution indicates a maintainer error. Keep the prior gallery rather
  // than publishing a partial index that silently loses an accepted contribution.
  if (skipped.length) {
    for (const { file, reason } of skipped) console.error(`${file}: ${reason}`);
    process.exitCode = 1;
    return;
  }
  const target = join(dir, 'index.json');
  const next = `${JSON.stringify(index, null, 2)}\n`;
  let previous;
  try { previous = readFileSync(target, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (process.argv.includes('--check')) {
    if (next !== previous) {
      console.error('layouts/index.json is out of date');
      process.exitCode = 1;
    }
    return;
  }
  if (next !== previous) writeFileSync(target, next);
  console.log(`layouts/index.json: ${index.layouts.length} layouts${next === previous ? ' (unchanged)' : ''}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
