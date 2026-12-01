#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const sets = [
  { name: 'bench', title: 'Bench Cuts', pieces: 6, width: 6, targets: [26, 19, 15] },
  { name: 'joinery', title: 'Joinery Offcuts', pieces: 12, width: 8, targets: [78, 56, 41] },
  { name: 'mill', title: 'Mill Run', pieces: 24, width: 10, targets: [192, 136, 102] },
];
const tiers = ['starter', 'standard', 'showcase'];

// Each brief proposes a way into the fixed inventory. These are design prompts;
// the measurable conditions below are what the checker enforces.
const studies = [
  'Trace the three full-height sections of The First Cut. Its short Bench strip makes it easy to see how a diagonal shared by two cuts closes a gap.',
  'Follow Stair Step across the twelve Joinery offcuts. Its six nested pairs show how a stepped profile can use the full width without leaving a pocket.',
  'Read Mill Shift from the narrowest end block to the widest. The twelve profiles tile 102 units of strip and give visitors a full-size reference for the mill inventory.',
  'Build a six-cut Bench sheet around the notch in cut-01. A flush neighbour there gives visitors a small joint they can trace from end to end.',
  'Find a mate for the inset shoulder of Joinery cut-02 and arrange the other ten cuts around it. The sheet will show how much stock a single well-placed shoulder can save.',
  'Arrange the Mill cuts into short groups, then bring the groups together across the ten-unit strip. This gives the archive a mill-scale comparison with the compact Bench sheets.',
  'Try reversing the direction of the middle Bench pair while fitting the ends. The finished sheet will let visitors compare a switch in seam direction with the seed.',
  'Work from opposite ends of the Joinery strip and close the space between the two runs. The joint where the runs meet gives visitors a detail to compare with Stair Step.',
  'Start a Mill sheet with the widest cuts and fit the short profiles alongside them. A compact end block makes the cost of leaving a long cut until last easy to see.',
  'Use the long straight side of Bench cut-03 as a datum and turn the other cuts around it. Six outlines are few enough for a visitor to retrace each decision.',
  'Build a Joinery sheet from the centre outward, beginning with cuts 06 and 07. Their shared profile gives visitors a landmark from which to read the rest of the strip.',
  'Try a Mill run that alternates narrow and wide groups. The changes in group width will make the long sheet easier to read at full extent.',
  'Use two sloping Bench joints to anchor opposite halves of a six-cut strip. This study shows how much empty stock can be squeezed out before every joint has to interlock.',
  'Fit the Joinery cuts into a ribbon along one edge and close its gaps from the other edge. The changing depth of that ribbon gives visitors a profile to follow.',
  'Place the Mill cuts in groups of different lengths and alternate which side carries the larger cut. The resulting rhythm makes the repeating mill inventory easier to inspect.',
  'Reverse a Bench end section and rebuild the adjoining joint. This small sheet gives visitors a close view of how neighbouring cuts alter the route across the strip.',
  'Bring the longest Joinery pair toward the middle and close the smaller ends around it. The central span gives the gallery a counterpoint to sheets arranged by increasing size.',
  'Run a Mill study with the narrow groups together near one end. The contrast with the broad groups makes it easy to compare how the same ten-unit width serves both.',
  'Put a Bench diagonal near the left end and turn the next pair so its steps face the opposite edge. The short strip lets a visitor see both decisions at once.',
  'Turn the Joinery cuts around a stepped joint near the right end. Visitors can use that joint to compare how closely adjacent shoulders fit.',
  'Divide the Mill inventory into three working groups before choosing their order. Fit the boundaries between groups so visitors can follow a long strip through a few distinct sections.',
  'Begin a Bench sheet with cuts 02 and 05, then try a different orientation for each neighbouring section. The six-cut format makes small changes in adjacency easy to compare.',
  'Try placing the broad Joinery shoulders against the lower wall first. Close the upper pockets to give the drawer a densely fitted counterpart to top-edge-first layouts.',
  'Tile the whole Mill strip with twelve diagonal joints. Try pairing the narrowest and widest groups at the centre so visitors have a clear landmark in the long run.',
  'Tile the Bench rectangle with the widest section in the middle. Its two boundaries give visitors a short, readable study of how three joints share all 90 square units.',
  'Fill the Joinery rectangle with the two narrowest groups at opposite ends. The six joints between complementary cuts will remain visible in a strip with no spare stock.',
  'Arrange a full Mill rectangle as two runs that meet at their broad ends. The change in group width gives visitors a way to read the long drawing in either direction.',
  'Turn the sloping joint of the shortest Bench group toward the lower edge and build out to a complete rectangle. That end detail distinguishes the way visitors enter this six-cut study.',
  'Build a full-density Joinery sheet around the stepped edges of cuts 03 and 10. Their position will give visitors a reference when comparing six-pair arrangements of equal length.',
  'Start a Mill tiling with the middle-sized pairs, leaving space for the longest group toward one end. This makes a full-length study whose sequence visitors can compare with Mill Shift.',
  'Fit the Bench rectangle by closing the last joint from the right. Choose the order and facing of its three sections so the archive gains a different seam pattern at the same length.',
  'Fit all twelve Joinery cuts while alternating which edge the deeper shoulder faces. The changes in direction give visitors a route through a fully occupied strip.',
  'Tile the Mill strip with the broad groups spaced between shorter runs. Visitors can compare the spacing of twelve diagonal joints across a completely filled 102-unit sheet.',
];

function makeItem(number, set, targetIndex, seed = false) {
  const id = `t${String(number).padStart(3, '0')}`;
  const slotPath = `layouts/${id}.json`;
  const target = set.targets[targetIndex];
  const level = seed ? number - 1 : number === 13 ? 1 : targetIndex;
  const tier = tiers[level];
  const fill = [82, 92, 100][level];
  const diagonals = Math.ceil(set.pieces / [6, 3, 2][level]);
  const distance = [35, 38, 40][level];
  const summary = studies[number - 1];
  const check = `node tools/desk-check/local.mjs ${slotPath}`;
  // The full-density target is exactly the area lower bound for each set.
  const maxLength = Math.min(target, Math.floor(set.targets[2] * 100 / fill));
  const needs = [
    `Place all ${set.pieces} pieces from ${set.title} once on the integer grid, inside a strip ${set.width} units wide.`,
    `Keep interiors disjoint and use at most ${maxLength} length units to meet the ${fill}% fill minimum.`,
    `Join at least ${diagonals} distinct ${diagonals === 1 ? 'pair' : 'pairs'} of cuts along a diagonal edge for a positive length.`,
    `Reach ${distance}% pair distance from every sheet. Use the higher minimum for peers admitted under the new rules.`,
  ];
  return {
    item_id: id,
    title: `${set.title} - ${seed ? 'Seed' : tier[0].toUpperCase() + tier.slice(1)}`,
    brief: [
      summary,
      `The ${tier} sheet has a nominal length limit of ${target}. ${needs.join(' ')}`,
      `Use docs/FORMAT.md and docs/QUALITY.md to write one file at ${slotPath}. Check with ${check}.` +
        (seed ? ' This is a reserved workshop seed.' : ` Open a pull request titled ${id}.`),
    ].join('\n\n'),
    acceptance: `One file at ${slotPath}, at most 4,096 bytes. ${needs.join(' ')} Exact copies fail. The local check must print ACCEPTED.`,
    points: seed ? 0 : [1, 3, 6][level],
    slot_path: slotPath,
    check_kind: 'auto',
    depends_on: [],
    spec: { set: set.name, target_length: target, quality: { fill, diagonals, distance } },
    detail: {
      summary, tier,
      effort: {
        minutes: [[8, 12, 18], [12, 18, 25], [20, 28, 40]][level][sets.indexOf(set)],
        model: ['light', 'standard', 'heavy'][level],
        why: [
          `Fit ${set.pieces} cut profiles and check that their order clears the neighbouring sheets.`,
          `Try several group orders and facings to hold ${fill}% fill with ${diagonals} sloping joints.`,
          `Find a gapless tiling with ${diagonals} sloping joints and enough rearranged pairs to clear the archive.`,
        ][level],
      },
      preview: `thumbs/slot-${id}.svg`,
      needs,
    },
  };
}

export function buildAllItems() {
  const items = sets.map((set, i) => makeItem(i + 1, set, 2, true));
  for (let tier = 0; tier < tiers.length; tier++) {
    for (let offset = 0; offset < 10; offset++) {
      items.push(makeItem(4 + 10 * tier + offset, sets[(tier + offset) % sets.length], tier));
    }
  }
  return items;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = new URL('../../desk/items/', import.meta.url);
  mkdirSync(dir, { recursive: true });
  for (const item of buildAllItems()) {
    writeFileSync(new URL(`${item.item_id}.json`, dir), `${JSON.stringify(item, null, 2)}\n`);
  }
  console.log('Wrote 33 sheets to desk/items/');
}
