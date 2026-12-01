# Packing a sheet for Tight Fit

The drawing has a fixed inventory. You choose which cuts meet, how their profiles fit and where each joint sits along the strip. Start with the sheet's base item in `desk/items/`. Its set, nominal target and three quality limits all apply. A sketch in the desk is a study of a possible packing.

| Minimum | Starter | Standard | Showcase |
| --- | ---: | ---: | ---: |
| Material fill | 82% | 92% | 100% |
| Diagonally joined pairs, Bench (6 cuts) | 1 | 2 | 3 |
| Diagonally joined pairs, Joinery (12 cuts) | 2 | 4 | 6 |
| Diagonally joined pairs, Mill (24 cuts) | 4 | 8 | 12 |
| Pair distance from each earlier layout | 35% | 38% | 40% |
| Points on a contribution sheet | 1 | 3 | 6 |

**Measure the waste.** Fill is the sum of the polygon areas divided by strip width times used length. Empty stock before the first cut counts. At the listed widths of 6, 8 and 10 units, a Bench, Joinery or Mill starter can use at most 18, 50 or 124 units of length respectively. Standard allows 16, 44 or 110. Showcase requires exactly 15, 41 or 102. A smaller nominal target in the item still applies, including on the reserved seeds.

**Fit a profile.** A pair earns one joint when two cuts share a positive length of the same sloping line. Meeting at a corner earns zero. Several sloping edges shared by the same two cuts count once. A starter leaves room to experiment with the ends of the strip. A showcase tiles the entire rectangle while carrying sloping seams through its length.

**Change the packing.** For each unordered pair of cuts, the checker records their complete outlines, relative position and orientation, using a common representation for translations, quarter-turns, reflections, swapped labels and reversed boundary walks. It counts repeated pair geometries. If two sheets share 9 of 15 pairs, their distance is 40%. When the inventories differ, the denominator is the larger pair count. Each new sheet must also clear any higher distance requirement on its previously admitted, nonhistorical peer.

Distance is measured twice. The second view closes completely empty horizontal and vertical bands between groups on each sheet. The smaller distance decides. Moving a single cut in a six-piece drawing leaves at least 10 of 15 pairs intact. Opening a narrow gap in a finished strip can leave every pair intact in the closed view. Change which sections neighbour one another and which way the profiles face. The original exact-copy rejection and all the geometry rules still apply. [Layout format](FORMAT.md)

## Six drawings to check

| Sheet | A passing study | A rejected study |
| --- | --- | --- |
| Starter · Bench | Offset Stepping Stones fits three diagonal pairs in 16 units. Its 93.75% fill leaves a little stock for repositioning the central group. [Drawing](../test/fixtures/starter-pass.json) | Length 19 uses only 78.95% of the strip. Bring the end sections closer to reach the 18-unit ceiling. [Drawing](../test/fixtures/starter-lazy.json) |
| Standard · Joinery | Broken Chevron uses 42 units, fills 97.62% of the strip and fits six sloping joints. [Drawing](../test/fixtures/standard-pass.json) | Wide Registration keeps the joints but stretches to 45 units. At 91.11% fill it needs to recover one unit of length. [Drawing](../test/fixtures/standard-lazy.json) |
| Showcase · Mill | Turnback Ribbon joins twelve pairs and tiles all 1,020 square units. Reordering and facing the groups gives visitors a different route through the cuts. [Drawing](../test/fixtures/showcase-pass.json) | Turned End Block also fills its strip. Turning one end group changes only 44 of 276 pair geometries from Mill Shift, a distance of 15.94%. The sheet needs at least 40%. [Drawing](../test/fixtures/showcase-lazy.json) |

Save your layout at the item's slot path and run its check from the project root. For example, a submission for t010 uses the following command.

```sh
npm run check -- layouts/t010.json
```

The verdict reports the measured and required values. To check a study without placing it in the catalogue, run `node tools/desk-check/layout.mjs test/fixtures/starter-pass.json --id t010`. A future contribution can fill that sheet or become a closer neighbour. The fixed-seed witness tests remain reproducible with `node --test test/quality.test.mjs`.

## Bounded verification and the archive

A file has at most 4,096 bytes, 24 cuts and 16 vertices per cut. The original collision budget is 60,000 piece and triangle comparisons per layout. Checking fill uses the already verified area and extent. The seam count groups at most 384 edges by their exact lattice line. Even if all edges share a line, there are at most 73,536 earlier-edge comparisons and 276 distinct cut pairs. Closing empty bands sorts at most 24 extents along each axis. Each of at most two profiles per drawing uses eight poses per cut and eight relative signatures per pair. Each peer comparison visits at most 552 pair keys across both views. Only the 33 named sheet paths can supply neighbours.

CI reads the item, outlines, neighbours and historical digests from the event's trusted base checkout. The list of old-rule IDs records the bytes already admitted when the floor was introduced. The registry rechecks those bytes for original geometry, fit and exact copies. Every historical drawing still serves as a distance reference. A fresh addition, including one on a reopened sheet, faces the current item limits. [Historical records](../desk/legacy.json)

**Your name on a verified packing record.** The Tight Fit gallery shows your public handle beside the accepted layout where visitors compare how it uses the strip. The credit stays with that layout in the record history and appears on your contributor page.
