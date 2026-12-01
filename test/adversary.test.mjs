import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { checkFile, checkLayout } from '../tools/desk-check/layout.mjs';

// Independent oracle: partition the plane into horizontal bands. Inside a band
// no two boundary edges change order. A single exact scan line decides whether
// the polygon interiors share positive area. No ears, triangles or projections.
const matrices = [
  [1, 0, 0, 1],
  [0, -1, 1, 0],
  [-1, 0, 0, -1],
  [0, 1, -1, 0],
  [-1, 0, 0, 1],
  [0, -1, -1, 0],
  [1, 0, 0, -1],
  [0, 1, 1, 0],
];
const mapPoint = ([a, b, c, d], [x, y]) => [a * x + b * y, c * x + d * y];
function posed(vertices, pose) {
  const m = matrices[pose.turn / 90 + (pose.flip ? 4 : 0)];
  const points = vertices.map((point) => mapPoint(m, point));
  const left = Math.min(...points.map((p) => p[0]));
  const top = Math.min(...points.map((p) => p[1]));
  return points.map(([x, y]) => [x - left + pose.x, y - top + pose.y]);
}

// All fractions have a positive denominator. A mediant lies strictly between
// distinct fractions. BigInt keeps even nearly coincident crossings exact.
const compare = ([n, d], [m, e]) => n * e < m * d ? -1 : n * e > m * d ? 1 : 0;
function overlaps(first, second) {
  const levels = [];
  const edges = [];
  for (const [side, poly] of [first, second].entries()) {
    for (let i = 0; i < poly.length; i++) {
      let [a, b] = [poly[i], poly[(i + 1) % poly.length]];
      levels.push([BigInt(a[1]), 1n]);
      if (a[1] === b[1]) continue;
      if (a[1] > b[1]) [a, b] = [b, a];
      const [x, y] = a.map(BigInt), [u, v] = b.map(BigInt);
      edges.push({ side, low: y, high: v, dx: u - x, dy: v - y, intercept: x * v - u * y });
    }
  }
  for (const a of edges.filter((e) => e.side === 0)) {
    for (const b of edges.filter((e) => e.side === 1)) {
      let n = b.intercept * a.dy - a.intercept * b.dy;
      let d = a.dx * b.dy - b.dx * a.dy;
      if (d < 0n) {
        n = -n;
        d = -d;
      }
      if (d && a.low * d < n && n < a.high * d && b.low * d < n && n < b.high * d) levels.push([n, d]);
    }
  }
  levels.sort(compare);
  for (let i = 1; i < levels.length; i++) {
    const [n, d] = levels[i], [m, e] = levels[i - 1];
    if (n * e === m * d) continue;
    const y = n + m, den = d + e;
    const spans = [[], []];
    for (const edge of edges) {
      if (edge.low * den < y && y < edge.high * den) {
        spans[edge.side].push([edge.dx * y + edge.intercept * den, edge.dy * den]);
      }
    }
    const [a, b] = spans.map((xs) => xs.sort(compare));
    for (let j = 0; j < a.length; j += 2) {
      for (let k = 0; k < b.length; k += 2) {
        if (compare(a[j], b[k + 1]) < 0 && compare(b[k], a[j + 1]) < 0) return true;
      }
    }
  }
  return false;
}

function sameDrawing(left, right) {
  if (left.length !== right.length) return false;
  // Enumerate boundary walks from a common origin, independent of piece id.
  function rings(polygons) {
    const ox = Math.min(...polygons.flat().map((p) => p[0]));
    const oy = Math.min(...polygons.flat().map((p) => p[1]));
    return polygons.map((poly) => {
      // Walk between changes of direction on the (simple) fixture boundary.
      const points = poly.filter(([x, y], i) => {
        const [a, b] = poly[(i + poly.length - 1) % poly.length];
        const [c, d] = poly[(i + 1) % poly.length];
        return (x - a) * (d - y) !== (y - b) * (c - x);
      }).map(([x, y]) => [x - ox, y - oy]);
      const start = points.findIndex(([x, y]) => points.every(([u, v]) => x < u || (x === u && y <= v)));
      const walk = (step) =>
        JSON.stringify(points.map((_, i) => points[(start + step * i + points.length) % points.length]));
      return [walk(1), walk(-1)].sort()[0];
    }).sort();
  }
  const desired = JSON.stringify(rings(right));
  return matrices.some((m) => JSON.stringify(rings(left.map((poly) => poly.map((p) => mapPoint(m, p))))) === desired);
}

function judge(set, layout, target, merged = []) {
  if (layout.placements.length !== set.pieces.length) return null;
  const polygons = [];
  let length = 0, area2 = 0;
  for (const piece of set.pieces) {
    const entries = layout.placements.filter((p) => p.piece === piece.id);
    if (entries.length !== 1) return null;
    const pose = entries[0];
    if (
      ![0, 90, 180, 270].includes(pose.turn) || (pose.flip !== undefined && typeof pose.flip !== 'boolean') ||
      ![pose.x, pose.y].every((v) => Number.isInteger(v) && v >= 0 && v <= 512)
    ) return null;
    const poly = posed(piece.vertices, pose);
    if (poly.some(([x, y]) => x < 0 || x > target || y < 0 || y > set.width)) return null;
    if (polygons.some((other) => overlaps(other, poly))) return null;
    length = Math.max(length, ...poly.map((p) => p[0]));
    const twice = poly.reduce((sum, [x, y], i) => {
      const [u, v] = poly[(i + 1) % poly.length];
      return sum + (y + v) * (x - u);
    }, 0);
    area2 += Math.abs(twice);
    polygons.push(poly);
  }
  if (merged.some((other) => sameDrawing(polygons, other))) return null;
  return { polygons, stats: { length, width: set.width, pieces: polygons.length, area2 } };
}

const read = (path) => JSON.parse(readFileSync(new URL('../' + path, import.meta.url)));
const sample = (id, x = 0, y = 0, turn = 0) => ({ piece: id, x, y, turn });
const layoutOf = (placements) => ({ id: 't004', title: 'Cut', placements });
const check = (set, layout, target, extra = {}) =>
  checkLayout(JSON.stringify(layout), { set, target, expectedId: layout.id, ...extra });
const square = [[0, 0], [2, 0], [2, 2], [0, 2]];
const makeSet = (shapes, width) => ({
  title: 'Workshop',
  width,
  pieces: shapes.map((vertices, i) => ({ id: 'p' + i, vertices })),
});

test('independent scan-line and boundary-walk judgments on 1536 deterministic layouts', (t) => {
  let state = 137906;
  function pick(n) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return Math.floor(state / 4294967296 * n);
  }
  const shapes = [square, [[1, 0], [6, 4], [0, 5]], [[0, 0], [5, 0], [5, 1], [2, 1], [2, 4], [0, 4]], [
    [0, 0],
    [5, 1],
    [4, 4],
    [2, 2],
    [1, 5],
  ], [[0, 0], [7, 1], [1, 1]]];
  let accepted = 0, rejected = 0, copies = 0;
  for (let i = 0; i < 1536; i++) {
    const set = makeSet([shapes[pick(5)], shapes[pick(5)], shapes[pick(5)]], 12);
    const reference = layoutOf(set.pieces.map(({ id }, j) => sample(id, 8 * j)));
    const registry = judge(set, reference, 24);
    const known = check(set, reference, 24);
    assert.ok(known.ok);
    let target = 24;
    const candidate = structuredClone(reference);
    if (i % 4 === 0) {
      for (const p of candidate.placements) {
        p.x++;
        p.y++;
      }
      candidate.placements.reverse();
      target++;
    } else {
      for (const [j, p] of candidate.placements.entries()) {
        p.x = i % 4 === 1 ? 8 * j : pick(13);
        p.y = pick(8);
        p.turn = 90 * pick(4);
        p.flip = !!pick(2);
      }
      if (i % 13 === 0) target = 12;
    }
    const result = judge(set, candidate, target, [registry.polygons]);
    const actual = check(set, candidate, target, { existing: [{ name: 'reference', key: known.key }] });
    assert.equal(actual.ok, !!result, 'case ' + i + ' ' + actual.errors.join(' '));
    if (result) {
      accepted++;
      assert.deepEqual(actual.stats, result.stats);
    } else {
      rejected++;
      if (actual.errors[0].includes('copy')) copies++;
    }
  }
  assert.ok(accepted > 250 && rejected > 500 && copies >= 384);
  t.diagnostic(accepted + ' accepted, ' + rejected + ' rejected, including ' + copies + ' copies');
});

test('straight boundary subdivisions preserve area, collision and copy identity', () => {
  const subdivided = [[1, 0], [2, 0], [2, 2], [0, 2], [0, 0]];
  const data = layoutOf([sample('p0'), sample('p1', 2)]);
  const simplified = check(makeSet([square, square], 2), data, 4);
  for (const outline of [subdivided, subdivided.toReversed()]) {
    const set = makeSet([outline, square], 2);
    const result = check(set, data, 4);
    assert.ok(result.ok, result.errors.join(' '));
    assert.deepEqual(result.stats, simplified.stats);
    assert.equal(result.key, simplified.key);
    assert.match(check(set, layoutOf([sample('p0'), sample('p1', 1)]), 4).errors[0], /overlap/);
  }
  for (
    const invalid of [
      [[0, 0], [3, 0], [2, 0], [2, 2], [0, 2]],
      [[0, 0], [0, 0], [2, 0], [2, 2], [0, 2]],
      [[0, 0], [1, 1], [2, 2]],
      [[0, 0], [2, 2], [0, 2], [2, 0]],
    ]
  ) assert.equal(check(makeSet([invalid, square], 2), data, 4).ok, false);
});

const root = fileURLToPath(new URL('../', import.meta.url));
function sandbox(t) {
  const dir = mkdtempSync(join(root, '.review-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const existingDir = join(dir, 'layouts'), specsDir = join(dir, 'desk/items');
  mkdirSync(existingDir);
  cpSync(join(root, 'desk/items'), specsDir, { recursive: true });
  cpSync(join(root, 'sets'), join(dir, 'sets'), { recursive: true });
  writeFileSync(join(dir, 'desk/legacy.json'), '{}');
  const file = join(dir, 'candidate.json');
  const data = read('layouts/t001.json');
  data.id = 't004';
  writeFileSync(file, JSON.stringify(data));
  const inspect = () => checkFile(file, { itemId: data.id, specsDir, existingDir });
  return { dir, file, data, specsDir, existingDir, inspect };
}

test('a prior duplicate elsewhere makes the merged registry invalid', (t) => {
  const { existingDir, inspect } = sandbox(t);
  const seed = read('layouts/t002.json');
  writeFileSync(join(existingDir, 't002.json'), JSON.stringify(seed));
  writeFileSync(join(existingDir, 't005.json'), JSON.stringify({ ...seed, id: 't005' }));
  assert.match(inspect().errors[0] ?? '', /base layout t005.*copy.*t002/);
});

test('checking a separate candidate cannot exclude an occupied matching slot', (t) => {
  const { data, existingDir, inspect } = sandbox(t);
  writeFileSync(join(existingDir, 't004.json'), JSON.stringify(data));
  assert.equal(inspect().ok, false);
});

test('ambiguous, malformed UTF-8 and non-regular base metadata fail closed', (t) => {
  const { dir, specsDir, inspect } = sandbox(t);
  for (const [file, key] of [[join(specsDir, 't004.json'), 'title'], [join(dir, 'sets/bench.json'), 'width']]) {
    const original = readFileSync(file, 'utf8');
    writeFileSync(file, original.replace('"' + key + '":', '"' + key + '":0,"' + key + '":'));
    assert.equal(inspect().ok, false, 'duplicate ' + key);
    const split = original.indexOf('"title": "') + '"title": "'.length;
    writeFileSync(
      file,
      Buffer.concat([Buffer.from(original.slice(0, split)), Buffer.from([255]), Buffer.from(original.slice(split))]),
    );
    assert.equal(inspect().ok, false, 'invalid UTF-8 in base title');
    const linkTarget = join(dir, 'regular.json');
    writeFileSync(linkTarget, original);
    rmSync(file);
    symlinkSync(linkTarget, file);
    assert.equal(inspect().ok, false, 'symbolic link in base metadata');
    rmSync(file);
    writeFileSync(file, original);
  }
});

test('the local checker rejects a layout with an executable file mode', (t) => {
  const { dir, data, specsDir, existingDir } = sandbox(t);
  for (const name of ['tools', 'src', 'desk', 'sets']) {
    cpSync(join(root, name), join(dir, name), { recursive: true });
  }
  const file = join(dir, 'layouts/t004.json');
  writeFileSync(file, JSON.stringify(data));
  chmodSync(file, 0o755);
  const run = spawnSync(process.execPath, [join(dir, 'tools/desk-check/local.mjs'), file], {
    encoding: 'utf8',
    timeout: 20000,
  });
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stdout, /executable/);
  assert.match(checkFile(file, { itemId: data.id, specsDir, existingDir }).errors[0] ?? '', /executable/);
});

test('the gate bounds the change list before parsing or touching the repository', async (t) => {
  const { evaluateGate } = await import('../tools/desk-check/gate.mjs');
  const result = evaluateGate({ project: read('desk/project.json'), nameStatus: ' '.repeat(4097) });
  assert.equal(result.ok, false);
  assert.match(result.reason, /too large to verify/);
  const { dir } = sandbox(t);
  const changes = join(dir, 'changes');
  writeFileSync(changes, '');
  truncateSync(changes, 64 * 1024 * 1024);
  const run = spawnSync(process.execPath, [
    join(root, 'tools/desk-check/gate.mjs'),
    '--repo',
    join(dir, 'absent'),
    '--name-status',
    changes,
    '--project',
    join(root, 'desk/project.json'),
    '--out',
    dir,
  ], { encoding: 'utf8', timeout: 20000 });
  assert.equal(run.status, 1);
  assert.match(JSON.parse(readFileSync(join(dir, 'verdict.json'))).reason, /change list too large to verify/);
});

test('local base configuration errors produce a normal rejection', (t) => {
  const { dir, data } = sandbox(t);
  cpSync(join(root, 'tools'), join(dir, 'tools'), { recursive: true });
  cpSync(join(root, 'src'), join(dir, 'src'), { recursive: true });
  const file = join(dir, 'layouts/t004.json');
  writeFileSync(file, JSON.stringify(data));
  const run = spawnSync(process.execPath, [join(dir, 'tools/desk-check/local.mjs'), file], {
    encoding: 'utf8',
    timeout: 20000,
  });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /^REJECTED:/m);
  assert.equal(run.stderr, '');
});

test('format boundaries for bytes, text, fields, IDs and integer spelling', () => {
  const set = makeSet([square], 2), layout = layoutOf([sample('p0')]);
  const valid = JSON.stringify(layout);
  function expectText(text, ok, reason) {
    const result = checkLayout(text, { set, target: 2, expectedId: 't004' });
    assert.equal(result.ok, ok, text.slice(0, 100) + ' ' + result.errors.join(' '));
    if (reason) assert.match(result.errors[0], reason);
  }
  for (const size of [4095, 4096, 4097]) expectText(valid.padEnd(size), size <= 4096);
  for (const title of ['9', '𐐀'.repeat(59), '𐐀'.repeat(60), "É e\u0301 9 &(),!?-'’", 'A' + '\u0301'.repeat(59)]) {
    const text = JSON.stringify({ ...layout, title });
    expectText(text + ' '.repeat(4096 - Buffer.byteLength(text)), true);
    expectText(text + ' '.repeat(4097 - Buffer.byteLength(text)), false, /too large/);
  }
  for (
    const title of [
      '',
      ' 9',
      '9 ',
      '𐐀'.repeat(61),
      '!?',
      '\u0301',
      'A\u00a0B',
      'x\u200d',
      'x\ufe0f',
      'x\u0000',
      'x\ud800',
      'x\nx',
      'x.y',
    ]
  ) {
    expectText(JSON.stringify({ ...layout, title }), false, /title/);
  }
  for (const id of ['t000', 't001', 't033', 't034', 'T001', 't01']) {
    const result = check(set, { ...layout, id }, 2);
    assert.equal(result.ok, ['t001', 't033'].includes(id));
  }
  expectText(valid.replace('t004', 't005'), false, /file name/);
  for (const key of ['id', 'placements', 'title']) {
    const missing = { ...layout };
    delete missing[key];
    expectText(JSON.stringify(missing), false);
  }
  for (const key of ['piece', 'turn', 'x', 'y']) {
    const missing = structuredClone(layout);
    delete missing.placements[0][key];
    expectText(JSON.stringify(missing), false);
  }
  for (const key of ['__proto__', 'prototype', 'constructor', '\\u0069d', 'target_length']) {
    expectText(valid.replace('{', '{"' + key + '":0,'), false, /forbidden|duplicate|unknown/);
  }
  for (
    const value of ['00', '+0', '-0', '-1', '.0', '0.0', '0E0', '1e-9', '9007199254740993', '"0"', 'false', 'null']
  ) {
    expectText(valid.replace('"x":0', '"x":' + value), false);
  }
  for (
    const text of [
      valid + '//x',
      valid + ' null',
      valid.slice(0, -1) + ',}',
      valid.replace(/"turn":0/, '"turn":[]'),
      '['.repeat(2048) + ']'.repeat(2048),
      valid.replace('"piece":"p0"', '"piece":"p0","score":1'),
      valid.replace('"piece":"p0"', '"piece":"p0","\\u0070iece":"p0"'),
      valid.replace('"Cut"', '"bad\\q"'),
    ]
  ) expectText(text, false);
  for (const turn of [0, 90, 180, 270, 45, 360, '90', null]) {
    for (const flip of [true, false, undefined, 0, null, 'true']) {
      const data = layoutOf([{ ...sample('p0'), turn, flip }]);
      assert.equal(check(set, data, 2).ok, [0, 90, 180, 270].includes(turn) && [true, false, undefined].includes(flip));
    }
  }
  for (const placements of [[], [sample('P0')], [sample('p0'), sample('p0')], {}, [[]]]) {
    expectText(JSON.stringify({ ...layout, placements }), false);
  }
});

test('raw file rejection is bounded for malformed encoding and oversized files', (t) => {
  const { file, inspect } = sandbox(t);
  for (
    const [bytes, reason] of [
      [Buffer.alloc(0), /empty/],
      [Buffer.from([0xc0, 0x80]), /UTF-8/],
      [Buffer.from([0xe2, 0x82]), /UTF-8/],
      [Buffer.from([0xff]), /UTF-8/],
      [Buffer.from([0xef, 0xbb, 0xbf, 123, 125]), /order mark/],
      [Buffer.from([123, 0, 125]), /NUL/],
      [Buffer.alloc(4096, 91), /nesting/],
    ]
  ) {
    writeFileSync(file, bytes);
    assert.match(inspect().errors[0], reason);
  }
  truncateSync(file, 64 * 1024 * 1024);
  assert.match(inspect().errors[0], /too large/);
});

test('physical bounds, full inventory, fixture bounds and work budgets', () => {
  const unit = [[0, 0], [1, 0], [0, 1]];
  const set = makeSet([unit], 64);
  for (
    const [x, y, ok, reason] of [
      [0, 0, true],
      [511, 63, true],
      [512, 63, false, /used length 513/],
      [513, 0, false, /integers/],
      [511, 64, false, /strip width/],
      [0, 512, false, /strip width/],
      [0, 513, false, /integers/],
    ]
  ) {
    const result = check(set, layoutOf([sample('p0', x, y)]), 512);
    assert.equal(result.ok, ok);
    if (reason) assert.match(result.errors[0], reason);
  }
  for (const count of [0, 1, 23, 24, 25]) {
    const fixture = makeSet(Array(count).fill(unit), 1);
    const result = check(fixture, layoutOf(fixture.pieces.map(({ id }, i) => sample(id, i))), 24);
    assert.equal(result.ok, count >= 1 && count <= 24);
  }
  for (const extent of [63, 64, 65]) {
    assert.equal(
      check(makeSet([[[0, 0], [extent, 0], [0, extent]]], 64), layoutOf([sample('p0')]), 64).ok,
      extent <= 64,
    );
  }
  for (const [target, ok] of [[0, false], [1, true], [512, true], [513, false]]) {
    assert.equal(check(set, layoutOf([sample('p0')]), target).ok, ok);
  }
  for (const width of [0, 1, 64, 65]) {
    assert.equal(check(makeSet([unit], width), layoutOf([sample('p0')]), 1).ok, width >= 1 && width <= 64);
  }
  const two = makeSet([unit, unit], 1), contact = layoutOf([sample('p0'), sample('p1', 1)]);
  for (const count of [32, 33, 34]) {
    const existing = Array.from({ length: count }, () => ({ key: 'unused', name: 'other' }));
    assert.equal(check(two, contact, 2, { existing }).ok, count <= 33);
  }
  assert.equal(check(two, contact, 2, { maxTrianglePairs: 1 }).ok, true);
  assert.match(check(two, contact, 2, { maxTrianglePairs: 0 }).errors[0], /work budget/);
  const sharedDiagonal = layoutOf([sample('p0'), sample('p1', 0, 0, 180)]);
  assert.equal(check(two, sharedDiagonal, 1, { maxTrianglePairs: 2 }).ok, true);
  assert.match(check(two, sharedDiagonal, 1, { maxTrianglePairs: 1 }).errors[0], /work budget/);
});

test('actual seed boundaries survive every whole-sheet symmetry and inventory reorder', () => {
  for (const [id, name] of [['t001', 'bench'], ['t002', 'joinery'], ['t003', 'mill']]) {
    const seed = read('layouts/' + id + '.json'), original = read('sets/' + name + '.json');
    const known = check(original, seed, 512);
    assert.ok(known.ok);
    const polygons = original.pieces.map((shape) =>
      posed(shape.vertices, seed.placements.find((p) => p.piece === shape.id))
    );
    const existing = [{ key: known.key, name: id + '.json' }];
    for (const matrix of matrices) {
      const all = polygons.map((poly) => poly.map((p) => mapPoint(matrix, p)));
      const x0 = Math.min(...all.flat().map((p) => p[0])), y0 = Math.min(...all.flat().map((p) => p[1]));
      const poses = all.map((poly, i) => {
        const x = Math.min(...poly.map((p) => p[0])), y = Math.min(...poly.map((p) => p[1]));
        for (let m = 0; m < 8; m++) {
          const p = { ...sample(original.pieces[i].id, x - x0 + 1, y - y0), turn: m % 4 * 90, flip: m >= 4 };
          const points = posed(original.pieces[i].vertices, p);
          if (points.every(([u, v], j) => u === poly[j][0] - x0 + 1 && v === poly[j][1] - y0)) return p;
        }
        assert.fail('no equivalent pose');
      });
      const data = { ...layoutOf(poses.reverse()), title: 'New name' };
      // A 90-degree rotation of Mill Run is taller than any legal fixture.
      // In that orientation the same sheet must be rejected by the wall.
      const height = Math.max(...all.flat().map((p) => p[1])) - y0;
      const set = { ...original, width: Math.min(64, height) };
      const verdict = check(set, data, 512, { existing });
      assert.match(verdict.errors[0], height > 64 ? /strip width/ : /copy of/);
    }
  }
});

test('maximum-size legal layouts finish with a populated catalog in a bounded child process', (t) => {
  const { dir, file, specsDir, existingDir } = sandbox(t);
  // Twenty-four thin diagonal strips. Most bounding boxes intersect while
  // all polygon interiors are disjoint, so verification must visit many pairs.
  const top = Array.from({ length: 8 }, (_, i) => [8 * i, 8 * i + i % 2]);
  const shape = [...top, ...top.toReversed().map(([x, y]) => [x, y + 1])];
  const fixture = makeSet(Array(24).fill(shape), 64);
  writeFileSync(join(dir, 'sets/limits.json'), JSON.stringify(fixture));
  for (let slot = 1; slot <= 33; slot++) {
    const id = 't' + String(slot).padStart(3, '0');
    const placements = fixture.pieces.map(({ id }, j) => sample(id, j === 23 ? 69 + slot : (slot === 33 ? 4 : 3) * j));
    const data = { ...layoutOf(placements), id };
    const bytes = JSON.stringify(data).padEnd(4096);
    assert.equal(Buffer.byteLength(bytes), 4096);
    writeFileSync(
      join(specsDir, id + '.json'),
      JSON.stringify({
        item_id: id,
        slot_path: 'layouts/' + id + '.json',
        spec: { set: 'limits', target_length: 158, quality: { fill: 1, diagonals: 0, distance: 1 } },
      }),
    );
    writeFileSync(slot === 33 ? file : join(existingDir, id + '.json'), bytes);
  }
  const start = performance.now();
  const run = spawnSync(process.execPath, [
    join(root, 'tools/desk-check/layout.mjs'),
    file,
    '--id',
    't033',
    '--existing',
    existingDir,
    '--specs',
    specsDir,
  ], { encoding: 'utf8', timeout: 20000 });
  assert.ifError(run.error);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /ACCEPTED: t033 \(length 158, width 64, 24 pieces\)/);
  t.diagnostic(
    '33 maximum-byte layouts, 24 pieces × 16 vertices each, process startup included: ' +
      Math.round(performance.now() - start) + ' ms',
  );
  const single = layoutOf([sample('p0')]);
  assert.match(check(makeSet([[[0, 0], [1, 0]]], 64), single, 64).errors[0], /vertices/);
  const fifteen = [...Array.from({ length: 13 }, (_, x) => [x, 0]), [12, 2], [0, 2]];
  assert.equal(check(makeSet([fifteen], 64), single, 64).ok, true);
  const extra = [...shape.slice(0, 1), [4, 4], ...shape.slice(1)];
  assert.equal(check(makeSet([shape], 64), single, 64).ok, true);
  assert.match(check(makeSet([extra], 64), single, 64).errors[0], /vertices/);
});

test('geometry and quality both constrain changes to the spacing of complete modules', (t) => {
  const { file, data, existingDir, inspect } = sandbox(t);
  cpSync(join(root, 'layouts/t001.json'), join(existingDir, 't001.json'));
  assert.match(inspect().errors[0], /copy/);
  const right = data.placements.filter((p) => p.x === 9);
  assert.equal(right.length, 2);
  for (const p of right) p.x++;
  writeFileSync(file, JSON.stringify(data));
  assert.match(inspect().errors[0], /distance.*0\.00%/);
  rmSync(join(existingDir, 't001.json'));
  assert.equal(inspect().stats?.length, 16);
  for (const p of data.placements) p.x += 10;
  writeFileSync(file, JSON.stringify(data));
  assert.match(inspect().errors[0], /fill.*82/);
  for (const p of data.placements) p.x++;
  writeFileSync(file, JSON.stringify(data));
  assert.match(inspect().errors[0], /used length 27.*target 26/);
});

test('base configuration limits include the final byte and nesting level', (t) => {
  const { specsDir, inspect } = sandbox(t);
  const file = join(specsDir, 't004.json'), item = read('desk/items/t004.json');
  const raw = JSON.stringify(item);
  for (const size of [65535, 65536, 65537]) {
    writeFileSync(file, raw.padEnd(size));
    assert.equal(inspect().ok, size <= 65536);
  }
  for (const levels of [11, 12, 13]) {
    let value = 'end';
    for (let d = 1; d < levels; d++) value = [value];
    writeFileSync(file, JSON.stringify({ ...item, description: value }));
    assert.equal(inspect().ok, levels <= 12);
  }
});

test('the layout check keeps its documented ceiling when a diagnostic budget is supplied', () => {
  const fixture = makeSet([square, square], 2);
  const layout = layoutOf([sample('p0'), sample('p1', 2)]);
  for (const limit of [NaN, Infinity, -1, 0.5, 60001]) {
    assert.match(check(fixture, layout, 4, { maxTrianglePairs: limit }).errors[0] ?? '', /work budget/);
  }
  assert.equal(check(fixture, layout, 4, { maxTrianglePairs: 60000 }).ok, true);
});

test('the independent judge accepts the seeds and optional local witnesses against their earlier peers', (t) => {
  const count = process.env.TIGHT_FIT_VERIFY_WITNESSES === '1' ? 33 : 3;
  const earlier = [], existing = [];
  for (let slot = 1; slot <= count; slot++) {
    const id = 't' + String(slot).padStart(3, '0');
    const { set: name, target_length: target } = read('desk/items/' + id + '.json').spec;
    const fixture = read('sets/' + name + '.json');
    const data = read((slot <= 3 ? 'layouts/' : 'witnesses/') + id + '.json');
    const reference = judge(fixture, data, target, earlier);
    assert.ok(reference, id);
    const actual = check(fixture, data, target, { existing });
    assert.deepEqual(actual.stats, reference.stats, id);
    earlier.push(reference.polygons);
    existing.push({ key: actual.key, name: id + '.json' });
  }
  t.diagnostic(count + ' real layouts agreed on fit, copy decision, length, area, width and inventory');
});

test('a verdict for an open sheet must be refreshed after another sheet merges', (t) => {
  const { file, data, specsDir, existingDir, inspect } = sandbox(t);
  cpSync(join(root, 'layouts/t001.json'), join(existingDir, 't001.json'));
  data.placements = read('test/fixtures/starter-pass.json').placements;
  writeFileSync(file, JSON.stringify(data));
  assert.equal(inspect().ok, true);
  const peer = { ...data, id: 't007', title: 'Another workshop' };
  writeFileSync(file, JSON.stringify(peer));
  const inspectPeer = () => checkFile(file, { itemId: peer.id, specsDir, existingDir });
  assert.equal(inspectPeer().ok, true);
  writeFileSync(join(existingDir, 't004.json'), JSON.stringify(data));
  assert.match(inspectPeer().errors[0], /copy of layouts\/t004.json/);
});
