#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const sets = [
  { name: 'bench', title: 'Bench Cuts', pieces: 6, width: 6, targets: [26, 19, 15] },
  { name: 'joinery', title: 'Joinery Offcuts', pieces: 12, width: 8, targets: [78, 56, 41] },
  { name: 'mill', title: 'Mill Run', pieces: 24, width: 10, targets: [192, 136, 102] },
];
const medals = ['Bronze', 'Silver', 'Gold'];
const advice = [
  'A warm-up. Scan left to right and place each cut at the first available integer position. Keeping bounding boxes apart is enough for this target.',
  'Try several piece orders and allow bounding boxes to meet and nest where the outlines permit it.',
  'Look for matching edges and plan groups of cuts before placing them. This target packs the full strip area.',
];

function makeItem(number, set, tier, seed = false) {
  const id = `t${String(number).padStart(3, '0')}`;
  const slotPath = `layouts/${id}.json`;
  const target = set.targets[tier];
  const check = `node tools/desk-check/local.mjs ${slotPath}`;
  return {
    item_id: id,
    title: `${set.title} - ${seed ? 'Seed' : medals[tier]}`,
    brief: [
      `Pack the ${set.pieces} cuts defined in sets/${set.name}.json into a strip ${set.width} units wide. Use at most ${target} units of length.`,
      seed ? 'This sheet documents a workshop seed.' : advice[tier],
      `Use docs/FORMAT.md to write one file at ${slotPath}. Check with ${check}. Open a pull request titled ${id}.`,
    ].join('\n\n'),
    acceptance: `One new file at ${slotPath}, at most 4,096 bytes. Use every fixed piece once on the integer grid. Stay inside the strip, keep piece interiors disjoint, use at most ${target} units of length, and submit a layout distinct from those already merged. The local check must print ACCEPTED.`,
    points: seed ? 0 : 10 * (tier + 1),
    slot_path: slotPath,
    check_kind: 'auto',
    depends_on: [],
    spec: { set: set.name, target_length: target },
  };
}

export function buildAllItems() {
  const items = sets.map((set, i) => makeItem(i + 1, set, 2, true));
  for (let tier = 0; tier < medals.length; tier++) {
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
