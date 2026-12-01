import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const gallery = await import('../src/gallery.js').catch((error) => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND' || !error.url?.endsWith('/gallery.js')) throw error;
  return {};
});

test('the generated data and static seed fallback render the same exact cuts', async () => {
  assert.equal(typeof gallery.fromSeed, 'function', 'the static gallery must support seed data');
  const { buildLayoutsIndex } = await import('../tools/registry/build-layouts-index.mjs');
  const build = buildLayoutsIndex(['t001', 't002', 't003'].map((id) => ({
    file: id + '.json', text: read('layouts/' + id + '.json'), name: 'seed-builder',
  })));
  assert.deepEqual(build.skipped, []);
  assert.equal(build.index.layouts.length, 3);
  for (const layout of build.index.layouts) {
    const raw = JSON.parse(read(`layouts/${layout.id}.json`));
    const set = JSON.parse(read(`sets/${layout.set}.json`));
    const fallback = gallery.fromSeed(raw, set, layout.set);
    assert.deepEqual({ ...fallback, author: 'seed-builder' }, layout);
    assert.equal(gallery.fillPercent(layout), '100%');
  }
});

test('route lookup decodes valid slot links and recovers from unknown or broken hashes', () => {
  assert.equal(typeof gallery.selectedLayout, 'function', 'the static gallery must select layouts by fragment');
  const list = ['t001', 't002'].map((id) => ({ id }));
  for (const [hash, expected] of [['#t002', 't002'], ['#%74002', 't002'], ['#t999', 't001'], ['#%E0', 't001'], ['', 't001']]) {
    assert.equal(gallery.selectedLayout(list, hash).id, expected);
  }
  assert.equal(gallery.selectedLayout([], ''), undefined);
});

test('the page has a relative module and style, semantic gallery landmarks, and the desk link', () => {
  const html = read('index.html');
  assert.equal((html.match(/<h1[\s>]/g) ?? []).length, 1);
  assert.match(html, /name="viewport"/);
  assert.match(html, /<main id="workshop"/);
  assert.match(html, /<section[^>]+aria-labelledby="layout-title"/);
  assert.match(html, /<section[^>]+aria-labelledby="collection-title"/);
  assert.match(html, /href="https:\/\/loopfunder\.com\/help-build\/tight-fit"[^>]*>\s*Add a piece with your own agent/);
  for (const [, path] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    if (path === 'https://loopfunder.com/help-build/tight-fit') continue;
    assert.ok(path.startsWith('./') || path.startsWith('#'), path);
  }
  for (const file of ['src/main.js', 'src/gallery.js']) {
    assert.doesNotMatch(read(file), /innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
  }
});

test('the assembled Pages artifact can serve the seed fallback below a project path', async t => {
  const workflow = read('.github/workflows/main.yml');
  const files = /^\s*cp -R (.+) _site\/$/m.exec(workflow)[1].split(/\s+/);
  const base = new URL('https://example.invalid/workshop/tight-fit/');
  t.mock.method(globalThis, 'fetch', async path => {
    const { pathname } = new URL(path, base);
    assert.ok(pathname.startsWith(base.pathname));
    const relative = pathname.slice(base.pathname.length);
    if (relative === 'layouts/index.json' || !files.includes(relative.split('/')[0])) return {ok:false};
    return {ok:true, json:() => JSON.parse(read(relative))};
  });
  const { preview, entries } = await gallery.loadGallery();
  assert.ok(preview);
  assert.deepEqual(entries.map(e => e.id), ['t001','t002','t003']);
});

test('activating the skip link focuses the workshop without navigating away from the sheet', async t => {
  const skip = new EventTarget();
  let focused;
  const nodes = new Map();
  t.mock.method(globalThis,'fetch',async () => ({ok:false}));
  Object.defineProperty(globalThis,'document',{configurable:true,value:{
    querySelector(selector) { assert.equal(selector,'.skip'); return skip; },
    getElementById(id) {
      if (!nodes.has(id)) nodes.set(id,{focus:()=>{focused=id;}});
      return nodes.get(id);
    },
  }});
  t.after(()=>delete globalThis.document);
  await import('../src/main.js');
  const activate = new Event('click',{cancelable:true});
  activate.button=0;
  assert.equal(skip.dispatchEvent(activate),false);
  assert.equal(focused,'workshop');
});
