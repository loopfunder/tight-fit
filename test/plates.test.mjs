import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildLayoutsIndex } from '../tools/registry/registry-format.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('publication pairs each credited sheet with a plate and each empty commission with its own brief', () => {
  const entry = { file: 't001.json', text: read('layouts/t001.json'), name: 'builder' };
  const { index } = buildLayoutsIndex([entry]);
  assert.ok(Array.isArray(index.openSlots), 'index includes available commissions');
  assert.equal(index.openSlots.length, 30);
  const slot = index.openSlots.find(row => row.id === 't008');
  assert.equal(slot.detail.preview, 'thumbs/slot-t008.svg');
  assert.equal(slot.target, JSON.parse(read('desk/items/t008.json')).spec.target_length);
  assert.equal(index.layouts[0].author, 'builder');
});

test('initial artwork preserves the complete cut drawing and distinguishes each commission', () => {
  const svg = read('thumbs/t001.svg');
  assert.equal(svg.match(/<polygon /g).length, 6);
  assert.equal(svg, read('thumbs/slot-t001.svg'));
  assert.ok(Buffer.byteLength(svg) < 20000);
  assert.match(read('tools/make-thumbs.mjs'), /export function/);
});

test('catalogue presents a shareable cut record and the open-sheet credit and brief', () => {
  const html = read('index.html');
  assert.match(html, /Your name on a verified packing record/);
  assert.match(html, /id="open-slots"/);
  assert.match(html, /id="packing-note"/);
});

test('filling and reopening a sheet updates its stable preview and removes the obsolete record plate', async t => {
  const { mkdtempSync, rmSync, existsSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { writeThumbnails } = await import('../tools/make-thumbs.mjs');
  const directory = mkdtempSync(join(tmpdir(), 'tight-fit-plates-'));
  t.after(() => rmSync(directory, {recursive:true, force:true}));
  const seed = JSON.parse(read('layouts/t001.json'));
  const empty = buildLayoutsIndex([]).index;
  const filled = buildLayoutsIndex([{file:'t004.json',text:JSON.stringify({...seed,id:'t004'})}]).index;
  const draw = index => writeThumbnails(index, {directory});
  const readPlate = name => readFileSync(join(directory,name),'utf8');
  draw(empty);
  const ghost = readPlate('slot-t004.svg');
  assert.match(ghost,/STARTER/);
  draw(filled);
  assert.equal(readPlate('slot-t004.svg'),readPlate('t004.svg'));
  assert.ok(!filled.openSlots.some(slot=>slot.id==='t004'));
  draw(empty);
  assert.equal(readPlate('slot-t004.svg'),ghost);
  assert.ok(!existsSync(join(directory,'t004.svg')));
  assert.equal(writeThumbnails(empty,{directory,check:true}),empty.openSlots.length);
});

test('the central-span sheet places its broadest complementary module between its two slimmer runs', async () => {
  const { buildStudy } = await import('../tools/make-thumbs.mjs');
  const {index} = buildLayoutsIndex([{file:'t001.json',text:read('layouts/t001.json')}]);
  assert.equal(typeof buildStudy,'function');
  const study = buildStudy('t025',index.layouts[0]);
  assert.deepEqual(study.focus.map(cut=>cut.id).sort(), ['cut-03','cut-04']);
  const widths = [];
  for(let i=0;i<6;i+=2){
    const xs=study.cuts.slice(i,i+2).flatMap(cut=>cut.vertices.map(([x])=>x));
    widths.push(Math.max(...xs)-Math.min(...xs));
  }
  assert.deepEqual(widths,[4,6,5]);
});
