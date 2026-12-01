import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { checkLayout, loadSpec, ID_RE } from '../tools/desk-check/layout.mjs';
import { loadProject, matchSlot, isProtected } from '../tools/desk-check/lib/common.mjs';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const readJSON = (path) => JSON.parse(read(path));
const itemsPath = new URL('desk/items/', root).pathname;

test('the desk has exactly 30 open sheets, 3 seeds and all 9 set and tier combinations', async () => {
  const { buildAllItems } = await import('../tools/desk-check/make-items.mjs');
  const items = buildAllItems();
  const expectedIds = Array.from({ length: 33 }, (_, i) => `t${String(i + 1).padStart(3, '0')}`);
  assert.deepEqual(items.map((item) => item.item_id), expectedIds);
  assert.deepEqual(readdirSync(new URL('desk/items/', root)).sort(), expectedIds.map((id) => id + '.json'));
  const combinations = new Map();
  const project = loadProject(new URL('desk/project.json', root));
  for (const path of ['sets/bench.json', 'tools/desk-check/layout.mjs', 'layouts/index.json', '.github/workflows/desk-check.yml']) {
    assert.equal(isProtected(project, path), true, path);
  }
  for (const name of ['layouts/t000.json', 'layouts/t034.json', 'layouts/t100.json', 'layouts/index.json']) {
    assert.equal(matchSlot(project, name), null, name);
  }
  for (const item of items) {
    const id = item.item_id;
    assert.ok(ID_RE.test(id));
    assert.deepEqual(readJSON(`desk/items/${id}.json`), item);
    assert.equal(matchSlot(project, item.slot_path).itemId, id);
    assert.equal(matchSlot(project, item.slot_path).slot.max_bytes, 4096);
    assert.equal(item.slot_path, `layouts/${id}.json`);
    assert.match(item.brief, /docs\/FORMAT\.md/);
    assert.ok(item.brief.includes(`node tools/desk-check/local.mjs ${item.slot_path}`));
    assert.match(item.acceptance, /ACCEPTED/);
    assert.equal(item.check_kind, 'auto');
    const { setName, preparedSet, target } = loadSpec(itemsPath, id);
    assert.equal(setName, item.spec.set);
    assert.equal(target, item.spec.target_length);
    if (item.points === 0) continue;
    const tiers = combinations.get(setName) ?? { count: preparedSet.pieces.size, points: new Map() };
    const lengths = tiers.points.get(item.points) ?? new Set();
    lengths.add(target);
    tiers.points.set(item.points, lengths);
    combinations.set(setName, tiers);
  }
  for (const [points, start] of [[10, 3], [20, 13], [30, 23]]) {
    assert.equal(items.filter((item) => item.points === points).length, 10);
    assert.ok(items.slice(start, start + 10).every((item) => item.points === points));
  }
  assert.deepEqual([...combinations.values()].map((s) => s.count).sort((a, b) => a - b), [6, 12, 24]);
  for (const { points } of combinations.values()) {
    assert.deepEqual([...points.keys()], [10, 20, 30]);
    for (const lengths of points.values()) assert.equal(lengths.size, 1);
    assert.ok([...points.get(10)][0] > [...points.get(20)][0]);
    assert.ok([...points.get(20)][0] > [...points.get(30)][0]);
  }
});

test('all published layouts pass against their base limits and one another', () => {
  const existing = [];
  const files = readdirSync(new URL('layouts/', root)).filter((name) => ID_RE.test(name.replace(/\.json$/, ''))).sort();
  assert.deepEqual(files.slice(0, 3), ['t001.json', 't002.json', 't003.json']);
  for (const name of files) {
    const id = name.slice(0, -5);
    const spec = loadSpec(itemsPath, id);
    const result = checkLayout(read(`layouts/${name}`), { expectedId: id, ...spec, existing });
    assert.ok(result.ok, result.errors.join(' '));
    if (name <= 't003.json') assert.equal(result.stats.area2, 2 * result.stats.width * result.stats.length);
    existing.push({ name, key: result.key });
  }
});

test('the documented file is a complete passing example of its sheet', () => {
  const match = /\x60{3}json\n([\s\S]*?)\x60{3}/.exec(read('docs/FORMAT.md'));
  assert.ok(match, 'FORMAT.md contains a JSON example');
  const { id } = JSON.parse(match[1]);
  const result = checkLayout(match[1], { expectedId: id, ...loadSpec(itemsPath, id) });
  assert.equal(result.ok, true, result.errors.join(' '));
});

test('desk vocabulary is complete and safe to load', () => {
  const words = readJSON('desk/words.json');
  assert.deepEqual(Object.keys(words).sort(), [
    'built_many', 'built_one', 'item_many', 'item_one', 'site_label', 'slug', 'summary', 'title', 'whole_name',
  ]);
  assert.equal(words.slug, 'tight-fit');
  assert.equal(words.item_one, 'sheet');
  assert.equal(words.built_one, 'layout');
  assert.equal(words.whole_name, 'workshop');
  assert.equal(words.site_label, 'See the layouts');
  assert.match(words.summary, /^[A-Za-z0-9 -]+\. [A-Za-z0-9 -]+\.$/);
  for (const [key, value] of Object.entries(words)) {
    if (key === 'summary') continue;
    assert.match(value, /^[A-Za-z0-9 -]+$/);
    assert.ok(value.length <= (key === 'site_label' ? 40 : 30));
  }
});
