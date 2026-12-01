// The verifier supplies simple, disjoint polygons with at most 16 corners.
import { bounds, turns, turnPoint } from '../../../src/geometry.js';

function gcd(a, b) {
  while (b) [a, b] = [b, a % b];
  return a;
}

// Index diagonal edges by their exact lattice line. Intervals on one line
// only share a seam when their open x projections overlap.
function countDiagonalPairs(polygons) {
  const lines = new Map(), joined = new Set();
  for (const [i, { vertices }] of polygons.entries()) {
    for (let j = 0; j < vertices.length; j++) {
      const [x, y] = vertices[j], [u, v] = vertices[(j + 1) % vertices.length];
      const dx = u - x, dy = v - y;
      if (!dx || !dy) continue;
      const divisor = Math.sign(dx) * gcd(Math.abs(dx), Math.abs(dy));
      const a = dx / divisor, b = dy / divisor;
      const key = [a, b, a * y - b * x].join(',');
      const edges = lines.get(key) ?? [];
      const lo = Math.min(x, u), hi = Math.max(x, u);
      for (const edge of edges) {
        if (edge.i !== i && edge.lo < hi && lo < edge.hi) joined.add(edge.i + ',' + i);
      }
      edges.push({ i, lo, hi });
      lines.set(key, edges);
    }
  }
  return joined.size;
}

// Compute the eight directed outlines once per cut. Each unordered pair then
// needs only the two outline signatures and their relative displacement.
function poses(vertices) {
  return [false, true].flatMap(flip => turns.map(turn => {
    const points = vertices.map(([x,y]) => turnPoint(x, y, turn, flip));
    const { left, top } = bounds(points);
    const local = points.map(([x,y]) => [x - left, y - top].join(','));
    const shape = local.map((p, i) => [p, local[(i + 1) % local.length]].sort().join('/')).sort().join(';');
    return { left, top, shape };
  }));
}

// Shape names come first in the canonical tuple, followed by displacement.
// Choose the least tuple before constructing its (potentially long) string.
function pairKey(first, second) {
  let bestA, bestB, bestX, bestY;
  for (let pose = 0; pose < first.length; pose++) {
    let a = first[pose], b = second[pose];
    if (a.shape > b.shape || (a.shape === b.shape &&
        (a.left < b.left || (a.left === b.left && a.top < b.top)))) [a, b] = [b, a];
    const dx = b.left - a.left, dy = b.top - a.top;
    if (bestA === undefined || a.shape < bestA ||
        (a.shape === bestA && (b.shape < bestB || (b.shape === bestB &&
        (dx < bestX || (dx === bestX && dy < bestY)))))) {
      bestA = a.shape;
      bestB = b.shape;
      bestX = dx;
      bestY = dy;
    }
  }
  return [bestA, bestB, bestX, bestY].join('|');
}

// Closing a completely empty band preserves every cut and every seam. Use
// both views so opening a gap between complete blocks earns no originality.
function closedOffsets(boxes, start, end) {
  const offsets = new Map();
  let frontier = 0, removed = 0;
  for (const box of boxes.toSorted((a, b) => a[start] - b[start])) {
    removed += Math.max(0, box[start] - frontier);
    offsets.set(box, removed);
    frontier = Math.max(frontier, box[end]);
  }
  return boxes.map(box => offsets.get(box));
}

function relations(polygons) {
  const oriented = polygons.map(p => poses(p.vertices));
  const pairs = new Map();
  for (let i = 0; i < polygons.length; i++) {
    for (let j = 0; j < i; j++) {
      const key = pairKey(oriented[i], oriented[j]);
      pairs.set(key, (pairs.get(key) ?? 0) + 1);
    }
  }
  return pairs;
}

export function packingProfile(polygons) {
  const diagonals = countDiagonalPairs(polygons);
  const boxes = polygons.map(p => bounds(p.vertices));
  const dx = closedOffsets(boxes, 'left', 'right'), dy = closedOffsets(boxes, 'top', 'bottom');
  const pairs = relations(polygons);
  const hasGap = dx.some(n => n !== dx[0]) || dy.some(n => n !== dy[0]);
  const closed = hasGap ? relations(polygons.map(({ vertices }, i) => ({
    vertices: vertices.map(([x, y]) => [x - dx[i], y - dy[i]]),
  }))) : pairs;
  return { pairs, closed, count: polygons.length * (polygons.length - 1) / 2, diagonals };
}

function commonPairs(a, b) {
  let common = 0;
  for (const [key, n] of a) common += Math.min(n, b.get(key) ?? 0);
  return common;
}

export function pairDistance(a, b) {
  const raw = commonPairs(a.pairs, b.pairs);
  const shared = a.pairs === a.closed && b.pairs === b.closed ? raw : Math.max(raw, commonPairs(a.closed, b.closed));
  const total = Math.max(a.count, b.count);
  return total ? 100 * (total - shared) / total : 0;
}

export function checkDistance(candidate, peer, minimum, name) {
  const distance = pairDistance(candidate, peer);
  if (distance < minimum) throw new Error(
    `pair distance to layouts/${name} is ${distance.toFixed(2)}%, needs at least ${minimum}% (rearrange groups of cuts)`
  );
}

export function checkCraft({ stats, profile }, quality) {
  const fill = 50 * stats.area2 / (stats.width * stats.length);
  if (fill < quality.fill) throw new Error(`material fill is ${Number(fill.toFixed(2))}%, needs at least ${quality.fill}% (shorten the strip)`);
  if (profile.diagonals < quality.diagonals) throw new Error(
    `${profile.diagonals} diagonal seam pairs, needs at least ${quality.diagonals} (join ${quality.diagonals - profile.diagonals} more)`
  );
}
