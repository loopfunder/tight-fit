// The checker bounds fixture coordinates at 64 and placements at 512.
// Cross products, projections and twice-areas therefore fit exactly in safe JS integers.
import { bounds, signedArea2, turnPoint, turns } from '../../../src/geometry.js';
export { bounds, signedArea2, transform, turns } from '../../../src/geometry.js';

function cross([ax, ay], [bx, by], [cx, cy]) {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

function onSegment([x, y], [ax, ay], [bx, by]) {
  return x >= Math.min(ax, bx) && x <= Math.max(ax, bx) && y >= Math.min(ay, by) && y <= Math.max(ay, by);
}

function segmentsMeet(a, b, c, d) {
  const u = cross(a, b, c), v = cross(a, b, d);
  const s = cross(c, d, a), t = cross(c, d, b);
  return (u * v < 0 && s * t < 0)
    || (u === 0 && onSegment(c, a, b)) || (v === 0 && onSegment(d, a, b))
    || (s === 0 && onSegment(a, c, d)) || (t === 0 && onSegment(b, c, d));
}

// Remove only intermediate points on straight edges. A reversal or repeated
// adjacent point is a malformed outline, even when the remaining ring is simple.
export function outlineCorners(vertices) {
  return vertices.filter((b, i) => {
    const a = vertices[(i + vertices.length - 1) % vertices.length];
    const c = vertices[(i + 1) % vertices.length];
    if (cross(a, b, c) !== 0) return true;
    if ((a[0] === b[0] && a[1] === b[1]) || !onSegment(b, a, c)) {
      throw new Error('zero-length or backtracking edge');
    }
    return false;
  });
}

// Called only for bounded fixtures, after straight-edge normalization.
export function triangulate(vertices) {
  const n = vertices.length;
  for (let i = 0; i < n; i++) {
    const a = vertices[i], b = vertices[(i + 1) % n];
    if (cross(a, b, vertices[(i + 2) % n]) === 0) throw new Error('zero-length or collinear edges');
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segmentsMeet(a, b, vertices[j], vertices[(j + 1) % n])) throw new Error('outline intersects itself');
    }
  }
  const area2 = signedArea2(vertices);
  if (area2 === 0) throw new Error('outline has zero area');
  const ring = vertices.map((_, i) => i);
  if (area2 < 0) ring.reverse();

  const triangles = [];
  for (let round = 0; round < n - 2; round++) {
    let clipped = false;
    for (let i = 0; i < ring.length; i++) {
      const prev = ring[(i + ring.length - 1) % ring.length], curr = ring[i], next = ring[(i + 1) % ring.length];
      const a = vertices[prev], b = vertices[curr], c = vertices[next];
      const signed = cross(a, b, c);
      if (signed < 0) continue;
      if (signed === 0) {
        // Clipping an earlier ear can expose a straight run along a new edge.
        if (!onSegment(b, a, c)) continue;
      } else {
        const containsVertex = ring.some((j) => j !== prev && j !== curr && j !== next
          && cross(a, b, vertices[j]) >= 0 && cross(b, c, vertices[j]) >= 0 && cross(c, a, vertices[j]) >= 0);
        if (containsVertex) continue;
        triangles.push([prev, curr, next]);
      }
      ring.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) throw new Error('outline could not be triangulated');
  }
  const coveredArea2 = triangles.reduce((sum, [a, b, c]) => sum + cross(vertices[a], vertices[b], vertices[c]), 0);
  if (coveredArea2 !== Math.abs(area2)) throw new Error('triangulation area mismatch');
  return { triangles, area2: coveredArea2 };
}

export function boxesOverlap(a, b) {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

function separatedOnEdgeNormals(edges, other) {
  for (let i = 0; i < 3; i++) {
    const [ax, ay] = edges[i];
    const [bx, by] = edges[(i + 1) % 3];
    const normalX = ay - by, normalY = bx - ax;
    const line = ax * normalX + ay * normalY;
    const [cx, cy] = edges[(i + 2) % 3];
    const opposite = cx * normalX + cy * normalY;
    const low = Math.min(line, opposite), high = Math.max(line, opposite);
    const [p, q, r] = other.map(([x, y]) => x * normalX + y * normalY);
    // Closed intervals touching at a single value have disjoint interiors.
    if (Math.max(p, q, r) <= low || Math.min(p, q, r) >= high) return true;
  }
  return false;
}

export function trianglesOverlap(a, b) {
  return !separatedOnEdgeNormals(a, b) && !separatedOnEdgeNormals(b, a);
}

export function canonicalKey(polygons) {
  let key;
  for (const flip of [false, true]) {
    for (const turn of turns) {
      const transformed = polygons.map((poly) => poly.map(([x, y]) => turnPoint(x, y, turn, flip)));
      const { left, top } = bounds(transformed.flat());
      const pieces = transformed.map((poly) => {
        const points = poly.map(([x, y]) => `${x - left},${y - top}`);
        // The undirected boundary preserves the polygon's actual edges and ignores winding/start vertex.
        return points.map((point, i) => [point, points[(i + 1) % points.length]].sort().join('/')).sort().join(';');
      });
      const candidate = pieces.sort().join('|');
      if (key === undefined || candidate < key) key = candidate;
    }
  }
  return key;
}
