import assert from 'node:assert/strict';
import test from 'node:test';
import { loadGallery } from '../src/gallery.js';

test('an empty published registry is empty, not a seed preview', async context => {
  const calls = [];
  context.mock.method(globalThis, 'fetch', async path => {
    calls.push(path);
    return { ok: true, json: async () => ({ version: 1, layouts: [] }) };
  });
  assert.deepEqual(await loadGallery(), { entries: [], preview: false });
  assert.deepEqual(calls, ['./layouts/index.json']);
});
