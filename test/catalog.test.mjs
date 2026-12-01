import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { checkLayout, loadSpec, ID_RE } from '../tools/desk-check/layout.mjs';
import { loadProject, matchSlot, isProtected } from '../tools/desk-check/lib/common.mjs';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const readJSON = (path) => JSON.parse(read(path));
const itemsPath = new URL('desk/items/', root).pathname;

test('the desk has exactly 30 contribution sheets, 3 seeds and all 9 set and tier combinations', async () => {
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
    const originalTargets = { bench: [26, 19, 15], joinery: [78, 56, 41], mill: [192, 136, 102] };
    const targetBand = id <= 't003' || id >= 't024' ? 2 : id < 't014' ? 0 : 1;
    assert.equal(target, originalTargets[setName][targetBand]);
    const { detail } = item;
    assert.ok(detail, `missing detail in ${id}`);
    assert.deepEqual(Object.keys(detail).sort(), ['effort', 'needs', 'preview', 'summary', 'tier']);
    assert.ok(detail.summary.length >= 20 && detail.summary.length <= 600);
    assert.equal(detail.preview, `thumbs/slot-${id}.svg`);
    assert.deepEqual(Object.keys(detail.effort).sort(), ['minutes', 'model', 'why']);
    assert.ok(Number.isInteger(detail.effort.minutes) && detail.effort.minutes >= 1 && detail.effort.minutes <= 600);
    assert.ok(['light', 'standard', 'heavy'].includes(detail.effort.model));
    assert.ok(detail.effort.why.length > 0 && detail.effort.why.length <= 200);
    assert.ok(detail.needs.length >= 1 && detail.needs.length <= 8);
    assert.ok(detail.needs.every(line => line.length > 0 && line.length <= 120 && !line.includes('\n')));
    const level = ['starter', 'standard', 'showcase'].indexOf(detail.tier);
    assert.ok(level >= 0);
    assert.deepEqual(item.spec.quality, {
      fill: [82, 92, 100][level],
      diagonals: Math.ceil(preparedSet.pieces.size / [6, 3, 2][level]),
      distance: [35, 38, 40][level],
    });
    assert.equal(item.points, id <= 't003' ? 0 : [1, 3, 6][level]);
    if (item.points) {
      if (!combinations.has(setName)) combinations.set(setName, new Set());
      combinations.get(setName).add(detail.tier);
    }
  }
  assert.equal(new Set(items.map(item => item.detail.summary)).size, 33);
  assert.deepEqual(items.slice(0, 3).map(i => i.detail.tier), ['starter', 'standard', 'showcase']);
  assert.equal(combinations.size, 3);
  for (const tiers of combinations.values()) assert.deepEqual([...tiers].sort(), ['showcase', 'standard', 'starter']);
  const offered = items.filter(item => item.points);
  assert.ok(offered.filter(i => i.detail.tier === 'standard').length >= offered.length / 3);
  assert.ok(offered.filter(i => i.detail.tier === 'showcase').length >= offered.length / 6);
});

test('the three workshop seeds meet their assigned quality limits and tile the strip', () => {
  for (const id of ['t001', 't002', 't003']) {
    const spec = loadSpec(itemsPath, id);
    const result = checkLayout(read(`layouts/${id}.json`), { expectedId: id, ...spec });
    assert.ok(result.ok, result.errors.join(' '));
    assert.equal(result.stats.area2, 2 * result.stats.width * result.stats.length);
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
