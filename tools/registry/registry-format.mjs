#!/usr/bin/env node
import { credit, addedCredit } from './history.mjs';
import { loadProject } from '../desk-check/lib/common.mjs';
// Build the public index with verified geometry and authorship from the adding commit.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkLayout, layoutText, loadSpec, ID_RE } from '../desk-check/layout.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SPEC_DIR = join(ROOT, 'desk', 'items');
export { handleFrom, parseLog } from './history.mjs';
export function authorFrom(record) {
  return credit(record, loadProject(join(ROOT, 'desk/project.json')).desk_bot_id);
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
  return addedCredit("layouts/" + file, cwd);
}

export function main() {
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
