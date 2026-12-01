# Tight Fit layout format

Contribute one regular UTF-8 JSON file at the open sheet's `slot_path`.
The base item in `desk/items/<id>.json` gives you `spec.set` and
`spec.target_length`. Look up the width and piece outlines in
`sets/<set>.json`. The strip starts at the top left. Its length runs right
along x, and its fixed width runs down along y.

## Complete example

This is the first workshop seed, `layouts/t001.json`, for Bench Cuts.
Use the id and piece set of your own open sheet when contributing.

```json
{
  "id": "t001",
  "title": "The First Cut",
  "placements": [
    {
      "piece": "cut-01",
      "turn": 0,
      "x": 0,
      "y": 0
    },
    {
      "piece": "cut-06",
      "turn": 270,
      "x": 0,
      "y": 2
    },
    {
      "piece": "cut-02",
      "turn": 90,
      "x": 4,
      "y": 3
    },
    {
      "piece": "cut-05",
      "turn": 180,
      "x": 4,
      "y": 0
    },
    {
      "piece": "cut-03",
      "turn": 0,
      "x": 9,
      "y": 2
    },
    {
      "piece": "cut-04",
      "turn": 270,
      "x": 9,
      "y": 0
    }
  ]
}
```

## File fields

| Field | Rule |
| --- | --- |
| `id` | The filename stem, from `t001` to `t033`. |
| `title` | 1–60 Unicode code points. Use letters, combining marks, numbers, ordinary spaces, straight or curly apostrophes, and `& ( ) , ! ? -`. Include a letter or number. Keep spaces off the ends. Invisible formatting characters are rejected. |
| `placements` | An array with one object for each piece id in the item's set. Order is free. |

Each placement object contains these fields.

| Field | Rule |
| --- | --- |
| `piece` | The exact case-sensitive piece id from the set, used exactly once. |
| `turn` | Clockwise quarter turn around the origin, stated as `0`, `90`, `180` or `270`. |
| `flip` | Optional boolean. With `true`, negate the original x coordinates before the turn. Omitted means `false`. |
| `x`, `y` | Whole numbers from 0 through 512. These place the minimum x and minimum y of the turned outline at `(x, y)`. That corner of its bounding box can be outside the polygon. |

Use only the listed fields. Write numbers as plain unsigned JSON integer
tokens, such as `0` or `12`, with no decimal point, exponent, minus sign or
leading zeros. The file must be at most 4,096 bytes. Use strict JSON with no
BOM, NUL, comments, trailing data, repeated keys, or keys named `__proto__`,
`constructor` or `prototype`. The top object, array and placement objects
are the only three nesting levels.

## Geometry and copies

- Orient the piece's vertices, shift them so their minimum x and minimum y
  are both 0, and add `(x, y)`. For example, after any flip, turn `90`
  sends `(u, v)` to `(-v, u)`.
- The entire outline must satisfy `0 ≤ y ≤ width` and `x ≥ 0`. Used length
  is the largest x of **any** placed vertex, including any empty space at the
  beginning of the strip. It must be at most the sheet's `target_length`.
- Piece interiors must be disjoint. Shared edges, corners and other boundary
  contact can pass. Containment, coincidence and sliver overlaps fail. The
  check triangulates fixed outlines and compares projections with exact
  integers. It uses no tolerance.
- A copy is a whole arrangement that equals any currently merged layout
  after a global translation and any quarter turn or reflection, including
  diagonal mirrors. The comparison uses each piece's full boundary,
  regardless of title, slot, set name, order, labels or equivalent
  `turn`/`flip` spellings. Swapping identical pieces leaves a copy.
  Moving a piece relative to the others can create a distinct layout.
- The base registry, item data and outlines must be available and valid.
  Fixtures are bounded to 24 pieces, 16 vertices per piece, and coordinates
  from 0 through 64. Verification also caps pair comparisons at 60,000 per
  layout and checks at most 33 merged slots. Exceeding the work budget is a
  rejection.

For maintainers, each base item, set and project configuration must be a
regular UTF-8 JSON file of at most 65,536 bytes and 12 nesting levels.
Use unique keys and unsigned integer tokens for its numbers. A straight
edge may include intermediate vertices within the 16-vertex limit. Repeated
adjacent points, backtracking, self-intersection and zero area are invalid.
Two equivalent layouts already in the merged registry invalidate the check.

The site reports length, width, piece count and material used. Material used
is the total polygon area divided by (used length × strip width), shown as a
percentage. The checker determines all four statistics from the file and the
base data.

## Check your file

From a base checkout with your new file at its slot path, run the command in
the work item. For the example above:

```sh
node tools/desk-check/local.mjs layouts/t001.json
```

A passing check prints `ACCEPTED: t001 (length 15, width 6, 6 pieces)` for
that seed. For a contribution, use the matching item id as the pull request
title and add only the named file. CI uses the base version of the checker,
the item, the outlines and the merged layouts to make its decision.

## Packing tips

For bronze, place pieces in id order and try the leftmost integer x, then
the topmost y, trying orientations that fit within the width. Bounding-box
separation is sufficient. Prefer a shorter box when several orientations fit.
If the result duplicates a merged arrangement, vary the piece order.

For silver, try several cut orders and allow bounding boxes to overlap while
keeping polygon interiors apart. For gold, calculate the area lower bound
and look for complementary profiles that fill a rectangular section of the
strip. Rotating or mirroring the whole sheet can only reproduce a copy.
Vary the relative positions of the groups to make your own arrangement.
