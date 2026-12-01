import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkLayout } from '../tools/desk-check/layout.mjs';

const read = path => JSON.parse(readFileSync(new URL('../' + path, import.meta.url)));
const set = read('sets/bench.json');
const example = read('layouts/t001.json');
const quality = { fill: 82, diagonals: 1, distance: 35 };
const inspect = (data, extra) => checkLayout(JSON.stringify(data), { set, expectedId: data.id, target: 26, quality, ...extra });

test('unused strip is charged even when all the diagonal joints are present', () => {
  const data = structuredClone(example);
  for (const p of data.placements) p.x += 5;
  assert.match(inspect(data).errors[0] ?? '', /75.*82/);
});

test('a diagonal seam counts once for a pair, even along a stepped joint', () => {
  const result = inspect(example, { quality: { ...quality, diagonals: 4 } });
  assert.match(result.errors[0] ?? '', /3 diagonal.*4/);
});

test('shifting one cut leaves too much of the same packing', () => {
  const loose = structuredClone(example);
  const moved = loose.placements.find(p => p.piece === 'cut-03');
  moved.x = 16;
  const limits = { ...quality, fill: 60 };
  const before = inspect(loose, { quality: limits });
  assert.ok(before.ok);
  moved.x++;
  const after = inspect(loose, { quality: limits, existing: [{ ...before, name: 'reference.json' }] });
  assert.match(after.errors[0] ?? '', /distance.*35/);
});

for (const [tier, seed, failure] of [
  ['starter', 't001', /fill.*82/], ['standard', 't002', /fill.*92/],
  ['showcase', 't003', /distance.*40/],
]) {
  const base = read('layouts/' + seed + '.json');
  const { spec } = read('desk/items/' + seed + '.json');
  const set = read('sets/' + spec.set + '.json');
  const reference = checkLayout(JSON.stringify(base), {
    expectedId: seed, target: spec.target_length, set, quality: spec.quality,
  });
  for (const kind of ['pass', 'lazy']) {
    test(tier + ' ' + kind + ' witness against its fixed seed', () => {
      assert.ok(reference.ok, reference.errors.join(' '));
      const data = read('test/fixtures/' + tier + '-' + kind + '.json');
      const { spec: item } = read('desk/items/' + data.id + '.json');
      const settings = { expectedId: data.id, target: item.target_length, set };
      assert.ok(checkLayout(JSON.stringify(data), settings).ok, 'original geometry and fit must pass');
      const result = checkLayout(JSON.stringify(data), {
        ...settings, quality: item.quality, existing: [{ ...reference, name: seed + '.json' }],
      });
      if (kind === 'pass') assert.ok(result.ok, result.errors.join(' '));
      else assert.match(result.errors[0] ?? '', failure);
    });
  }
}

test('a thin strip of air between otherwise identical modules cannot buy distance', () => {
  const candidate = structuredClone(example);
  for (const p of candidate.placements.filter(p => p.x >= 9)) p.x++;
  const original = inspect(example);
  const changed = inspect(candidate, { existing: [{ ...original, name: 'seed.json' }] });
  assert.match(changed.errors[0] ?? '', /distance.*0\.00%.*35/);
});

test('only catalogue readback of the archived bytes receives historical admission', async t => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync, cpSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { createHash } = await import('node:crypto');
  const { checkFile } = await import('../tools/desk-check/layout.mjs');
  const root = mkdtempSync(join(tmpdir(), 'packing-history-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const specsDir = join(root, 'desk/items'), existingDir = join(root, 'layouts');
  mkdirSync(specsDir, { recursive: true });
  mkdirSync(existingDir);
  cpSync(new URL('../sets', import.meta.url), join(root, 'sets'), { recursive: true });
  const data = read('test/fixtures/starter-lazy.json');
  const id = data.id, file = join(existingDir, id + '.json');
  const text = JSON.stringify(data);
  const sha256 = createHash('sha256').update(text).digest('hex');
  writeFileSync(file, text);
  writeFileSync(join(root, 'desk/legacy.json'), JSON.stringify({ [id]: sha256 }));
  writeFileSync(join(specsDir, id + '.json'), JSON.stringify(read('desk/items/' + id + '.json')));
  const settings = { itemId: id, specsDir, existingDir };
  assert.ok(checkFile(file, { ...settings, published: true }).ok);
  assert.match(checkFile(file, settings).errors[0], /fill/);
  writeFileSync(file, text + '\n');
  assert.match(checkFile(file, { ...settings, published: true }).errors[0], /fill/);
  rmSync(file);
  const submission = join(root, 'submission.json');
  writeFileSync(submission, text);
  assert.match(checkFile(submission, { ...settings, published: true,
    gated: { bytes: Buffer.byteLength(text), sha256 } }).errors[0], /fill/);
});

test('pair counts agree with full boundary normalization under relabeling, reflection and rotation', async () => {
  const { canonicalKey } = await import('../tools/desk-check/lib/geometry.mjs');
  const { packingProfile, pairDistance } = await import('../tools/desk-check/lib/packing-quality.mjs');
  const { turnPoint, turns } = await import('../src/geometry.js');
  const square = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const pieces = [0, 1, 2, 3, 4, 5].map(x => ({ vertices: square.map(([u,v]) => [u + x, v]) }));
  const modified = structuredClone(pieces);
  modified[2].vertices = [[2, 0], [3, 0], [2, 1]];
  function allPairs(polys) {
    const keys = [];
    for (let i = 0; i < polys.length; i++) {
      for (let j = 0; j < i; j++) keys.push(canonicalKey([polys[i].vertices, polys[j].vertices]));
    }
    return keys;
  }
  const expectedPairs = allPairs(pieces);
  let common = 0;
  for (const key of allPairs(modified)) {
    const i = expectedPairs.indexOf(key);
    if (i >= 0) { expectedPairs.splice(i, 1); common++; }
  }
  const source = packingProfile(pieces);
  for (const flip of [false, true]) for (const turn of turns) {
    const reflected = modified.toReversed().map(({ vertices }) => ({
      vertices: vertices.toReversed().map(([x, y]) => turnPoint(x + 7, y + 5, turn, flip)),
    }));
    assert.equal(pairDistance(source, packingProfile(reflected)), 100 * (15 - common) / 15);
  }
});
