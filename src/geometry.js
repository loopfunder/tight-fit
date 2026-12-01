// Integer poses shared by the verifier and the static seed preview.
export const turns = [0, 90, 180, 270];

export function turnPoint(x, y, turn, flip) {
  if (flip) x = -x;
  switch (turn) {
    case 0: return [x, y];
    case 90: return [-y, x];
    case 180: return [-x, -y];
    case 270: return [y, -x];
  }
  throw new Error('invalid turn');
}

export function bounds(points) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const [x, y] of points) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  return { left, top, right, bottom };
}

export function transform(vertices, { x, y, turn, flip }) {
  const points = vertices.map(([u, v]) => turnPoint(u, v, turn, flip));
  const { left, top } = bounds(points);
  return points.map(([u, v]) => [u - left + x, v - top + y]);
}

export function signedArea2(vertices) {
  let area2 = 0;
  for (let i = 0; i < vertices.length; i++) {
    const [x, y] = vertices[i];
    const [u, v] = vertices[(i + 1) % vertices.length];
    area2 += x * v - y * u;
  }
  return area2;
}
