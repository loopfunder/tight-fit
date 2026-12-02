import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { boardSummary, builtPieces, countLine, foundingIds, heroPicks, openLine } from '../src/count-line.js';
import { linkedLayout, seedIds, selectedLayout } from '../src/gallery.js';

const ids = n => Array.from({length:n},(_,i) => 't'+String(i+4).padStart(3,'0'));
const board = (merged, open, extra = []) => ({project:{slug:'tight-fit'},counters:{open,merged},
  items:[...ids(30).map((item_id,i) => ({item_id,state:i<merged?'merged':'open'})),...extra]});
const pieces = list => list.map(id => ({id,title:id,length:40,width:8,author:id<'t004'?'msanchezgrice':'~maker'}));

test('the count line separates founding layouts from contributors and takes open and ticket numbers from the board', () => {
  const summary = boardSummary(board(10,20));
  const local = pieces(['t001','t002','t003',...ids(10)]);
  assert.deepEqual(foundingIds(local,summary), ['t001','t002','t003']);
  assert.equal(countLine(local,summary,seedIds), '13 layouts built: 3 founding, 10 by contributors · 20 open of 30 sheets');
  assert.equal(openLine(summary), '20 open of 30 sheets');
});

test('contributors built comes from the board, not a local total', () => {
  // One layout merged on the desk but not yet published by Pages.
  const summary = boardSummary(board(11,19));
  assert.equal(countLine(pieces(['t001','t002','t003',...ids(10)]),summary,seedIds),
    '14 layouts built: 3 founding, 11 by contributors · 19 open of 30 sheets');
});

test('a sheet the board does not list as merged never shows as built', () => {
  const summary = boardSummary(board(2,28));
  const local = pieces(['t001','t004','t005','t006']);
  assert.deepEqual(builtPieces(local,summary).map(p => p.id), ['t001','t004','t005']);
  assert.deepEqual(builtPieces(local,null).map(p => p.id), ['t001','t004','t005','t006']);
});

test('without the desk the line states built and founding only, never open or ticket numbers', () => {
  const line = countLine(pieces(['t001','t002','t003','t004']),null,seedIds);
  assert.equal(line, '4 layouts built: 3 founding, 1 by contributors');
  assert.doesNotMatch(line, /open|of \d/);
  assert.equal(openLine(null), '');
  assert.equal(boardSummary({error:'down'}), null);
  assert.equal(boardSummary(null), null);
});

test('the frontispiece shows real built strips, contributors first', () => {
  const entries = [{id:'t003',length:102,width:10},{id:'t024',length:102,width:10},{id:'t013',length:15,width:6},{id:'t017',length:41,width:8}];
  assert.deepEqual(heroPicks(entries,['t003']).map(e => e.id), ['t024','t017','t003']);
});

test('a fragment naming a published layout is a deep link to its sheet', () => {
  const entries = [{id:'t024'},{id:'t014'}];
  assert.equal(linkedLayout(entries,'#t014').id, 't014');
  assert.equal(linkedLayout(entries,'#T014').id, 't014');
  assert.equal(selectedLayout(entries,'#t014').id, 't014');
  assert.equal(linkedLayout(entries,'#t009'), null);
  assert.equal(linkedLayout(entries,''), null);
  assert.equal(linkedLayout(entries,'#%E0%A4%A'), null);
});

test('the page reveals a linked sheet on first load and on hash change', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /else if \(!replayMode && linkedLayout\(currentEntries,location\.hash\)\) revealSheet\(\);/);
  assert.match(main, /if \(linkedLayout\(currentEntries,location\.hash\)\) revealSheet\(\);/);
  assert.match(main, /scrollIntoView/);
});
