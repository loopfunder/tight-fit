#!/usr/bin/env node
// Exact, data-only checking. CI passes gate metadata and the base checkout's paths.
import { readFileSync, lstatSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, basename, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { parseStrictJson } from './lib/strict-json.mjs';
import { decodeUtf8, finish, readBaseJson, readBoundedFile, safeText, summary } from './lib/common.mjs';
import { bounds, boxesOverlap, canonicalKey, outlineCorners, transform, trianglesOverlap, triangulate, turns } from './lib/geometry.mjs';

import { checkCraft, checkDistance, packingProfile } from './lib/packing-quality.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const ID_RE = /^t(?:00[1-9]|0[12][0-9]|03[0-3])$/;
const SET_RE = /^[a-z][a-z0-9-]{0,23}$/;
const TITLE_RE = /^[\p{L}\p{M}\p{N} '’&(),!?-]+$/u;
export const LIMITS = Object.freeze({
  bytes: 4096, depth: 3, title: 60, pieces: 24, vertices: 16,
  fixtureCoordinate: 64, placementCoordinate: 512, trianglePairs: 60000, slots: 33,
});

const isObject = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);
const integer = (n, min, max) => Number.isSafeInteger(n) && n >= min && n <= max;

export function prepareSet(set) {
  const { pieces: count, vertices: maxVertices, fixtureCoordinate: max } = LIMITS;
  if (!isObject(set) || typeof set.title !== 'string' || !integer(set.width, 1, max)
      || !Array.isArray(set.pieces) || set.pieces.length < 1 || set.pieces.length > count) {
    throw new Error('base piece set has an invalid title, width or piece count');
  }
  const pieces = new Map();
  let area2 = 0;
  for (const piece of set.pieces) {
    if (!isObject(piece) || typeof piece.id !== 'string' || !SET_RE.test(piece.id) || pieces.has(piece.id)) {
      throw new Error('base piece set contains an invalid or repeated piece id');
    }
    const vertices = piece.vertices;
    if (!Array.isArray(vertices) || vertices.length < 3 || vertices.length > maxVertices
        || !vertices.every((p) => Array.isArray(p) && p.length === 2 && p.every((n) => integer(n, 0, max)))) {
      throw new Error(`base piece ${piece.id} has invalid vertices`);
    }
    try {
      const corners = outlineCorners(vertices);
      const triangulated = triangulate(corners);
      pieces.set(piece.id, { vertices: corners, triangles: triangulated.triangles });
      area2 += triangulated.area2;
    } catch (error) {
      throw new Error(`base piece ${piece.id}: ${error.message}`);
    }
  }
  return { title: set.title, width: set.width, pieces, area2 };
}

export function loadSpec(specsDir, itemId, cache = new Map()) {
  if (typeof itemId !== 'string' || !ID_RE.test(itemId)) throw new Error('item id must be t001 through t033');
  let item;
  try {
    item = readBaseJson(join(specsDir, `${itemId}.json`));
  } catch (error) {
    throw new Error(`missing or invalid base item desk/items/${itemId}.json: ${error.message}`);
  }
  const spec = item?.spec;
  if (item?.item_id !== itemId || item?.slot_path !== `layouts/${itemId}.json`
      || !isObject(spec) || Object.keys(spec).length !== 3
      || !isObject(spec.quality) || Object.keys(spec.quality).length !== 3
      || !integer(spec.quality.fill, 1, 100) || !integer(spec.quality.diagonals, 0, 276)
      || !integer(spec.quality.distance, 1, 100)
      || typeof spec.set !== 'string' || !SET_RE.test(spec.set)
      || !integer(spec.target_length, 1, LIMITS.placementCoordinate)) {
    throw new Error(`invalid base item limits for ${itemId}`);
  }
  if (!cache.has(spec.set)) {
    const name = `sets/${spec.set}.json`;
    let set;
    try {
      set = readBaseJson(resolve(specsDir, '..', '..', name));
    } catch (error) {
      throw new Error(`missing or invalid base piece set ${name}: ${error.message}`);
    }
    cache.set(spec.set, prepareSet(set));
  }
  return { quality: spec.quality, setName: spec.set, preparedSet: cache.get(spec.set), target: spec.target_length };
}

function fields(value, allowed, label) {
  if (!isObject(value)) throw new Error(`${label} must be an object`);
  if (Object.keys(value).some((key) => !allowed.includes(key))) {
    throw new Error(`${label} contains an unknown field; use only ${allowed.join(', ')}`);
  }
}

function parseLayout(text, expectedId) {
  if (typeof text !== 'string') throw new Error('layout input must be text');
  if (text.length > LIMITS.bytes || Buffer.byteLength(text, 'utf8') > LIMITS.bytes) {
    throw new Error(`layout is too large (max ${LIMITS.bytes} bytes)`);
  }
  let data;
  try {
    data = parseStrictJson(text, { maxDepth: LIMITS.depth, maxLength: LIMITS.bytes, unsignedIntegers: true });
  } catch (error) {
    throw new Error(`invalid layout JSON: ${safeText(error.message, 150)}`);
  }
  fields(data, ['id', 'title', 'placements'], 'layout');
  if (typeof data.id !== 'string' || !ID_RE.test(data.id)) throw new Error('id must be t001 through t033');
  if (data.id !== expectedId) throw new Error(`id must equal the file name (${safeText(expectedId)})`);
  if (typeof data.title !== 'string' || [...data.title].length > LIMITS.title
      || data.title !== data.title.trim() || !TITLE_RE.test(data.title)
      || !/[\p{L}\p{N}]/u.test(data.title) || /\p{Default_Ignorable_Code_Point}/u.test(data.title)) {
    throw new Error('title must be 1 to 60 plain characters with a letter or number and no surrounding spaces; see docs/FORMAT.md');
  }
  return data;
}

function placePieces(placements, set, target) {
  if (!Array.isArray(placements) || placements.length !== set.pieces.size) {
    throw new Error(`placements must be an array containing exactly ${set.pieces.size} pieces from this item’s set`);
  }
  const seen = new Set();
  const polygons = [];
  let length = 0;
  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    const label = `placement ${i + 1}`;
    fields(p, ['piece', 'turn', 'flip', 'x', 'y'], label);
    const shape = set.pieces.get(p.piece);
    if (!shape) throw new Error(`${label}: unknown piece; use the ids in the base piece set`);
    if (seen.has(p.piece)) throw new Error(`piece ${p.piece} is already placed; include every id once`);
    seen.add(p.piece);
    if (!turns.includes(p.turn)) throw new Error(`piece ${p.piece}: turn must be 0, 90, 180 or 270`);
    if (p.flip !== undefined && typeof p.flip !== 'boolean') throw new Error(`piece ${p.piece}: flip must be true or false`);
    if (!integer(p.x, 0, LIMITS.placementCoordinate) || !integer(p.y, 0, LIMITS.placementCoordinate)) {
      throw new Error(`piece ${p.piece}: x and y must be integers from 0 to ${LIMITS.placementCoordinate}`);
    }
    const vertices = transform(shape.vertices, p);
    const box = bounds(vertices);
    if (box.bottom > set.width) {
      throw new Error(`piece ${p.piece} crosses the strip width of ${set.width} (maximum y is ${box.bottom})`);
    }
    length = Math.max(length, box.right);
    const sums = vertices.map(([x, y]) => x + y);
    const differences = vertices.map(([x, y]) => x - y);
    const diagonal = { lowSum: Math.min(...sums), highSum: Math.max(...sums),
      lowDiff: Math.min(...differences), highDiff: Math.max(...differences) };
    polygons.push({ id: p.piece, vertices, box, diagonal, triangles: shape.triangles.map((t) => t.map((j) => vertices[j])) });
  }
  if (length > target) throw new Error(`used length ${length} exceeds this item’s target ${target}`);
  return { polygons, length };
}

function checkOverlaps(polygons, remaining) {
  for (let i = 0; i < polygons.length; i++) {
    const a = polygons[i];
    for (let j = i + 1; j < polygons.length; j++) {
      if (--remaining < 0) throw new Error('layout is too large to verify within the geometry work budget');
      const b = polygons[j];
      if (!boxesOverlap(a.box, b.box)) continue;
      // A diagonal projection separates many thin cuts whose boxes intersect.
      // Charge every triangle pair the original verifier would have visited.
      const first = a.diagonal, second = b.diagonal;
      if (first.highSum <= second.lowSum || second.highSum <= first.lowSum ||
          first.highDiff <= second.lowDiff || second.highDiff <= first.lowDiff) {
        remaining -= a.triangles.length * b.triangles.length;
        if (remaining < 0) throw new Error('layout is too large to verify within the geometry work budget');
        continue;
      }
      for (const p of a.triangles) {
        for (const q of b.triangles) {
          if (--remaining < 0) throw new Error('layout is too large to verify within the geometry work budget');
          if (trianglesOverlap(p, q)) throw new Error(`pieces ${a.id} and ${b.id} overlap; move or turn one of them`);
        }
      }
    }
  }
}

export function checkLayout(text, { expectedId, target, set, preparedSet, quality, existing = [], maxTrianglePairs = LIMITS.trianglePairs } = {}) {
  try {
    const data = parseLayout(text, expectedId);
    if (!integer(target, 1, LIMITS.placementCoordinate)) throw new Error('missing or invalid base target length');
    if (!integer(maxTrianglePairs, 0, LIMITS.trianglePairs)) throw new Error('invalid geometry work budget');
    const fixture = preparedSet ?? prepareSet(set);
    const { polygons, length } = placePieces(data.placements, fixture, target);
    checkOverlaps(polygons, maxTrianglePairs);
    const key = canonicalKey(polygons.map((p) => p.vertices));
    if (existing.length > LIMITS.slots) throw new Error('layout is too large to verify against the base registry');
    const match = existing.find((entry) => entry.key === key);
    if (match) throw new Error(`layout is a copy of layouts/${match.name}; change the relative placement or orientation of pieces`);
    const stats = { length, width: fixture.width, pieces: polygons.length, area2: fixture.area2 };
    const profile = quality && packingProfile(polygons);
    if (quality) {
      checkCraft({ stats, profile }, quality);
      for (const peer of existing) checkDistance(profile, peer.profile, Math.max(quality.distance, peer.distance ?? 0), peer.name);
    }
    return {
      ok: true, errors: [], key, title: data.title,
      stats, profile,
      polygons: polygons.map(({ id, vertices }) => ({ id, vertices })).sort((a, b) => a.id.localeCompare(b.id, 'en')),
    };
  } catch (error) {
    return { ok: false, errors: [error.message], stats: null };
  }
}

function readLayoutBytes(file) {
  return readBoundedFile(file, LIMITS.bytes, 'layout', { rejectExecutable: true });
}

export function layoutText(bytes) {
  if (bytes.length === 0) throw new Error('layout file is empty');
  const decoded = decodeUtf8(bytes);
  if (decoded.reason) throw new Error(decoded.reason);
  return decoded.text;
}

export function checkFile(file, { itemId, specsDir, existingDir, gated, published = false }) {
  try {
    const bytes = readLayoutBytes(file);
    if (gated && (gated.bytes !== bytes.length || gated.sha256 !== createHash('sha256').update(bytes).digest('hex'))) {
      throw new Error('submission does not match the file extracted by the gate');
    }
    const cache = new Map();
    const spec = loadSpec(specsDir, itemId, cache);
    const legacy = readBaseJson(join(specsDir, '..', 'legacy.json'));
    const archived = (id, content) => legacy[id] === createHash('sha256').update(content).digest('hex');
    const historical = !gated && published && archived(itemId, bytes);
    const result = checkLayout(layoutText(bytes), { expectedId: itemId, ...spec, quality: undefined });
    if (result.ok) result.profile = packingProfile(result.polygons);
    if (!result.ok) return result;
    // Only these 33 exact paths can have a merged layout. Ignore the generated index.
    if (!lstatSync(existingDir).isDirectory()) throw new Error('merged layouts path must be a directory');
    const candidatePath = resolve(file instanceof URL ? fileURLToPath(file) : file);
    const mergedKeys = new Map();
    for (let slot = 1; slot <= LIMITS.slots; slot++) {
      const id = `t${String(slot).padStart(3, '0')}`;
      const name = `${id}.json`;
      const path = join(existingDir, name);
      if (!gated && id === itemId && resolve(path) === candidatePath) continue;
      if (!lstatSync(path, { throwIfNoEntry: false })) continue;
      if (id === itemId) throw new Error(`layouts/${name} is already on the base branch`);
      const peerBytes = readLayoutBytes(path);
      const peerSpec = loadSpec(specsDir, id, cache);
      const peerArchived = archived(id, peerBytes);
      const previous = checkLayout(layoutText(peerBytes), {
        expectedId: id, ...peerSpec, quality: peerArchived ? undefined : peerSpec.quality,
      });
      if (!previous.ok) throw new Error(`base layout ${name} is invalid: ${previous.errors[0]}`);
      const original = mergedKeys.get(previous.key);
      if (original) throw new Error(`base layout ${name} is a copy of layouts/${original}`);
      mergedKeys.set(previous.key, name);
      if (previous.key === result.key) throw new Error(`layout is a copy of layouts/${name}; change the relative placement or orientation of pieces`);
      if (!historical) {
        const minimum = Math.max(spec.quality.distance, peerArchived ? 0 : peerSpec.quality.distance);
        checkDistance(result.profile, previous.profile ?? packingProfile(previous.polygons), minimum, name);
      }
    }
    if (!historical) checkCraft(result, spec.quality);
    return result;
  } catch (error) {
    return { ok: false, errors: [error.message], stats: null };
  }
}

export function layoutVerdict(itemId, r) {
  const stats = r.stats;
  return {
    stage: 'layout', accepted: r.ok, item_id: itemId, reason: r.errors[0],
    summary: stats && `${itemId} (length ${stats.length}, width ${stats.width}, ${stats.pieces} pieces)`,
  };
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { gate: { type: 'string' }, out: { type: 'string' }, id: { type: 'string' }, existing: { type: 'string' }, specs: { type: 'string' } },
  });
  const out = values.out ? resolve(values.out) : null;
  const report = (verdict) => {
    const message = verdict.accepted ? verdict.summary : verdict.reason;
    summary(`### desk-check: ${verdict.accepted ? 'accepted' : 'rejected'}\n\n${safeText(message)}`);
    process.exitCode = finish(out, verdict);
  };
  let file = positionals[0];
  let itemId = values.id ?? basename(file ?? '', '.json');
  let gated;
  try {
    if (values.gate) {
      gated = JSON.parse(readFileSync(values.gate, 'utf8'));
      if (gated?.kind !== 'add' && gated?.kind !== 'remove') throw new Error('gate.json has an unknown kind');
      itemId = gated.item_id;
      if (typeof itemId !== 'string' || !ID_RE.test(itemId) || gated.path !== `layouts/${itemId}.json`) {
        throw new Error('gate.json does not identify a valid layout slot');
      }
      if (gated.kind === 'remove') {
        report({ stage: 'layout', kind: 'remove', accepted: true, item_id: itemId, summary: `removal of ${gated.path} by the desk` });
        return;
      }
      if (gated.file !== 'submission.json') throw new Error('gate.json must identify submission.json');
      if (!values.existing || !values.specs) throw new Error('the layout step needs --existing and --specs from the base checkout');
      file = join(dirname(values.gate), 'submission.json');
    }
    if (!file) {
      console.log('usage: node tools/desk-check/layout.mjs <layout.json> [--id t004] [--existing layouts] [--specs desk/items]');
      process.exitCode = 2;
      return;
    }
    const result = checkFile(file, {
      itemId, gated,
      specsDir: values.specs ?? join(ROOT, 'desk', 'items'),
      existingDir: values.existing ?? join(ROOT, 'layouts'),
    });
    report(layoutVerdict(itemId, result));
  } catch (error) {
    report({ stage: 'layout', accepted: false, item_id: itemId, reason: error.message });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
