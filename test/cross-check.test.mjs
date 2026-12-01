import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const checker = await import('../tools/desk-check/layout.mjs').catch((error) => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND' || !error.url?.endsWith('/layout.mjs')) throw error;
  return {};
});

const square = [[0, 0], [2, 0], [2, 2], [0, 2]];
const triangle = [[0, 0], [2, 0], [0, 2]];
const concave = [[0, 0], [3, 0], [3, 1], [1, 1], [1, 3], [0, 3]];
const oblique = [[0, 0], [3, 1], [0, 2]];
const fixture = (a = triangle, b = concave, width = 7) => ({
  title: 'Test cut', width, pieces: [{ id: 'a', vertices: a }, { id: 'b', vertices: b }],
});
const place = (piece, x, y, turn = 0, flip = false) => ({ piece, turn, flip, x, y });
const layout = (placements = [place('a', 0, 0), place('b', 2, 0)]) => ({
  id: 't004', title: 'Test cut', placements,
});
const check = (data, { set = fixture(), target = 9, ...options } = {}) => {
  assert.equal(typeof checker.checkLayout, 'function', 'the layout checker must expose checkLayout');
  return checker.checkLayout(typeof data === 'string' ? data : JSON.stringify(data), {
    expectedId: 't004', set, target, ...options,
  });
};
const reject = (data, expression, options) => {
  const result = check(data, options);
  assert.equal(result.ok, false, JSON.stringify(data).slice(0, 120));
  assert.match(result.errors[0], expression);
  assert.doesNotMatch(result.errors[0], /[\r\n]/);
};

// Independent oracle for the generated fixtures. A horizontal, vertical or 45-degree
// grid edge can only follow boundaries of the four triangles in each unit cell.
const directions = [
  [[1, 0], [0, 1]], [[0, 1], [-1, 0]], [[-1, 0], [0, -1]], [[0, -1], [1, 0]],
];
function oraclePolygon(vertices, placement) {
  const [[xx, xy], [yx, yy]] = directions[placement.turn / 90];
  const points = vertices.map(([x, y]) => {
    const u = placement.flip ? -x : x;
    return [u * xx + y * yx, u * xy + y * yy];
  });
  const left = Math.min(...points.map((p) => p[0]));
  const top = Math.min(...points.map((p) => p[1]));
  return points.map(([x, y]) => [x - left + placement.x, y - top + placement.y]);
}

function isInside(px, py, poly) {
  // Input sample is scaled by eight, and the sample heights avoid all vertices.
  let inside = false;
  let [ax, ay] = poly.at(-1).map((n) => n * 8);
  for (const vertex of poly) {
    const [bx, by] = vertex.map((n) => n * 8);
    if ((ay > py) !== (by > py)) {
      const comparison = (bx - ax) * (py - ay) - (px - ax) * (by - ay);
      if ((by > ay && comparison > 0) || (by < ay && comparison < 0)) inside = !inside;
    }
    [ax, ay] = [bx, by];
  }
  return inside;
}

function oracle(data, set, target) {
  const polys = data.placements.map((p) => oraclePolygon(set.pieces.find((v) => v.id === p.piece).vertices, p));
  const points = polys.flat();
  if (points.some(([x, y]) => x < 0 || y < 0 || x > target || y > set.width)) return false;
  for (let x = 0; x < target; x++) {
    for (let y = 0; y < set.width; y++) {
      for (const [sx, sy] of [[4, 1], [7, 4], [4, 7], [1, 4]]) {
        if (polys.filter((p) => isInside(x * 8 + sx, y * 8 + sy, p)).length > 1) return false;
      }
    }
  }
  return true;
}

test('exact check agrees with independently rasterized triangle atoms on 864 generated cases', () => {
  let accepted = 0;
  for (let i = 0; i < 864; i++) {
    const shapes = [triangle, concave, square];
    const set = fixture(shapes[i % 3], shapes[Math.floor(i / 3) % 3], 4 + i % 4);
    const placements = [
      place('a', i % 2, Math.floor(i / 23) % 4, (i % 4) * 90, Boolean(i & 8)),
      place('b', Math.floor(i / 7) % 6, Math.floor(i / 13) % 5, (Math.floor(i / 11) % 4) * 90, Boolean(i & 16)),
    ];
    const data = layout(placements);
    const target = 4 + Math.floor(i / 19) % 5;
    const expected = oracle(data, set, target);
    assert.equal(check(data, { set, target }).ok, expected, `case ${i}`);
    accepted += Number(expected);
  }
  assert.ok(accepted > 100 && accepted < 764, `both outcomes exercised (${accepted} accepted)`);
});

test('strict JSON and exact unsigned integer tokens reject ambiguous or malformed input', () => {
  const valid = JSON.stringify(layout());
  for (const [data, reason] of [
    ['', /JSON/], ['[]', /object/], [valid + ' {}', /JSON/],
    ['\ufeff' + valid, /JSON|order mark/], [valid + '\0', /JSON|NUL/],
    ['['.repeat(20) + ']'.repeat(20), /nesting/],
    [valid.replace('"id":', '"id":"t005","\\u0069d":'), /duplicate/],
    [valid.replace('"id":', '"__proto__":{},"id":'), /forbidden/],
    [valid.replace('"id":', '"target":99,"id":'), /unknown field/],
    [valid.replace('"turn":0', '"turn":0,"width":99'), /unknown field/],
    [valid.padEnd(4097), /too large/],
    ...['0.0000000000000000000000001', '0e-999', '1.000000000000000000001', '1e0', '-0', '-1', '1e999', '9007199254740993']
      .map((number) => [valid.replace('"x":0', `"x":${number}`), /unsigned integer|safe integer/]),
  ]) reject(data, reason);
  assert.equal(check(valid.padEnd(4096)).ok, true);
});

test('layout fields, titles, placement types and fixed inventory are enforced', () => {
  for (const [data, reason] of [
    [{ ...layout(), id: 't034' }, /id/], [{ ...layout(), id: 't005' }, /file name/],
    ...[undefined, '', ' ', 'x'.repeat(61), 'Title\nNext', 'Title\u202e', 'A\u200bZ', 'A\u034fZ', '<svg>', 'x.org', 'https://x', {}, '🎉'].map((title) => [{ ...layout(), title }, /title/]),
    [{ ...layout(), placements: null }, /placements/],
    [layout([place('a', 0, 0)]), /exactly 2/],
    [layout([place('a', 0, 0), place('a', 2, 0)]), /already placed/],
    [layout([place('a', 0, 0), place('c', 2, 0)]), /unknown piece/],
    [layout([null, place('b', 2, 0)]), /object/],
    [layout([place('a', 0, 0, 45), place('b', 2, 0)]), /turn/],
    [layout([place('a', 0, 0, 0, 'false'), place('b', 2, 0)]), /flip/],
    [layout([place('a', '0', 0), place('b', 2, 0)]), /x and y/],
    [layout([place('a', 0, 513), place('b', 2, 0)]), /x and y/],
    [layout([place('a', 0, 0), { piece: 'b', turn: 0, y: 0 }]), /x and y/],
  ]) reject(data, reason);
  assert.equal(check({ ...layout(), title: 'Équerre d’atelier', placements: [{ piece: 'a', turn: 0, x: 0, y: 0 }, place('b', 2, 0)] }).ok, true);
});

test('edge, corner, diagonal seam and concavity contact pass, positive area never does', () => {
  assert.equal(check(layout(), { set: fixture(square, square), target: 4 }).ok, true);
  assert.equal(check(layout([place('a', 0, 0), place('b', 2, 2)]), { set: fixture(square, square) }).ok, true);
  assert.equal(check(layout([place('a', 0, 0), place('b', 0, 0, 180)]), { set: fixture(triangle, triangle) }).ok, true);
  assert.equal(check(layout([place('a', 0, 0), place('b', 1, 1)]), { set: fixture(concave, square) }).ok, true);
  reject(layout([place('a', 0, 0), place('b', 0, 0)]), /overlap/, { set: fixture(square, square) });
  reject(layout([place('a', 0, 0), place('b', 1, 0)]), /overlap/, { set: fixture(square, square) });
  reject(layout([place('a', 0, 0), place('b', 0, 0)]), /overlap/, { set: fixture(square, triangle) });
  reject(layout([place('a', 0, 0), place('b', 1, 1, 90)]), /overlap/, { set: fixture(oblique, oblique) });
  reject(layout([place('a', 0, 6), place('b', 2, 0)]), /strip width/);
  reject(layout(), /used length 5.*target 4/, { target: 4 });
  reject(layout(), /too large to verify/, { maxTrianglePairs: 0 });
});

test('duplicates are geometry equivalence under all eight symmetries, with translated and swapped pieces', () => {
  const set = fixture(triangle, triangle);
  const original = layout([place('a', 0, 0), place('b', 3, 2)]);
  const existing = [{ name: 't001.json', key: check(original, { set }).key }];
  assert.ok(existing[0].key);
  for (let flip = 0; flip < 2; flip++) {
    for (let turn = 0; turn < 360; turn += 90) {
      const points = oraclePolygon(triangle, place('a', 0, 0, turn, Boolean(flip)));
      const offset = oraclePolygon(triangle.map(([x, y]) => [x + 3, y + 2]), place('a', 0, 0, turn, Boolean(flip)));
      // Transform the relative offset as a vector; separately normalized polygons have identical vertices.
      assert.deepEqual(points, offset);
      const [[xx, xy], [yx, yy]] = directions[turn / 90];
      const dx = (flip ? -3 : 3) * xx + 2 * yx;
      const dy = (flip ? -3 : 3) * xy + 2 * yy;
      const px = 1 - Math.min(0, dx);
      const py = 1 - Math.min(0, dy);
      const transformed = layout([place('b', px + dx, py + dy, turn, Boolean(flip)), place('a', px, py, turn, Boolean(flip))]);
      reject({ ...transformed, title: 'Renamed' }, /copy.*t001/, { set, existing });
    }
  }
  assert.equal(check(layout([place('a', 0, 0), place('b', 3, 3)]), { set, existing }).ok, true);
});

test('arbitrary diagonal triangles agree with an independent rational intersection oracle', (context) => {
  // All possible vertices of a convex intersection are corners or intersections
  // of two boundary lines. Positive area requires three non-collinear vertices.
  const cross = ([a, b, c], [d, e, f]) => [b * f - c * e, c * d - a * f, a * e - b * d];
  const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0n);
  const lift = ([x, y]) => [BigInt(x), BigInt(y), 1n];
  const sides = (triangle) => triangle.map((a, i) => {
    const line = cross(a, triangle[(i + 1) % 3]);
    return dot(line, triangle[(i + 2) % 3]) > 0n ? line : line.map((x) => -x);
  });
  function overlap(a, b) {
    const left = a.map(lift), right = b.map(lift);
    const aSides = sides(left), bSides = sides(right);
    const possible = [...left, ...right];
    for (const l of aSides) {
      for (const r of bSides) {
        const p = cross(l, r);
        if (p[2] !== 0n) possible.push(p[2] > 0n ? p : p.map((x) => -x));
      }
    }
    const inner = possible.filter((p) => [...aSides, ...bSides].every((line) => dot(line, p) >= 0n));
    return inner.some((p) => inner.some((q) => inner.some((r) => dot(cross(p, q), r) !== 0n)));
  }
  let state = 42953314;
  const rand = (max) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state >>> 16) % max;
  };
  let compared = 0, collisions = 0;
  for (let i = 0; i < 720; i++) {
    const triangles = Array.from({ length: 2 }, () => Array.from({ length: 3 }, () => [rand(7), rand(7)]));
    if (triangles.some(([a, b, c]) => dot(cross(lift(a), lift(b)), lift(c)) === 0n)) continue;
    const [a, b] = triangles;
    const poses = ['a', 'b'].map((id) => place(id, rand(6), rand(3), rand(4) * 90, Boolean(rand(2))));
    const collision = overlap(oraclePolygon(a, poses[0]), oraclePolygon(b, poses[1]));
    const result = check(layout(poses), { set: fixture(a, b, 12), target: 16 });
    assert.equal(result.ok, !collision, `case ${i}: ${JSON.stringify({ triangles, poses, errors: result.errors })}`);
    compared++;
    collisions += Number(collision);
  }
  context.diagnostic(`${compared} comparisons with ${collisions} interior intersections`);
  assert.ok(compared >= 550 && collisions >= 100 && compared - collisions >= 100);
});

test('fixture corruption fails closed before geometry is used', () => {
  reject(layout(), /target/, { target: 0 });
  const set = fixture();
  for (const badSet of [
    { ...set, width: 0 }, { ...set, pieces: [] }, { ...set, pieces: [...set.pieces, set.pieces[0]] },
    fixture([[0, 0], [2, 2], [0, 2], [2, 0]], square),
    fixture([[0, 0], [1, 1], [2, 2]], square),
    fixture([[0, 0], [65, 0], [0, 2]], square),
    fixture([[0, 0], [1.5, 0], [0, 2]], square),
    fixture([[0, 0], [0, 0], [0, 2]], square),
  ]) reject(layout(), /base piece/, { set: badSet });
  reject(layout(), /too large to verify/, { existing: Array.from({ length: 34 }, () => ({ key: 'x' })) });
});

test('copy detection preserves boundary edges even when two outlines use the same vertices', () => {
  const a = [[0, 0], [2, 1], [5, 0], [5, 4], [0, 4]];
  const b = [[0, 0], [5, 0], [2, 1], [5, 4], [0, 4]];
  const data = layout([place('a', 0, 0), place('b', 6, 0)]);
  const original = check(data, { set: fixture(a, square) });
  assert.ok(original.ok);
  const existing = [{ name: 't001.json', key: original.key }];
  reject(data, /copy/, { set: fixture([...a].reverse(), square), existing });
  assert.ok(check(data, { set: fixture(b, square), existing }).ok);
});

test('the independent atom oracle checks the actual launch geometry', (context) => {
  const withWitnesses = process.env.TIGHT_FIT_VERIFY_WITNESSES === '1';
  const count = withWitnesses ? 33 : 3;
  const json = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url)));
  const sets = new Map();
  for (let i = 1; i <= count; i++) {
    const id = `t${String(i).padStart(3, '0')}`;
    const { set, target_length: target } = json(`desk/items/${id}.json`).spec;
    if (!sets.has(set)) sets.set(set, json(`sets/${set}.json`));
    const data = json(`${i <= 3 ? 'layouts' : 'witnesses'}/${id}.json`);
    assert.equal(oracle(data, sets.get(set), target), true, id);
  }
  context.diagnostic(`${count} launch layouts checked on the independent grid`);
});
