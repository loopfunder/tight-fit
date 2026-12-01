import { mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bounds } from '../src/geometry.js';
import { readBaseJson } from './desk-check/lib/common.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const palette = ['#aabd99', '#95aeb0', '#d6bc8d', '#dda876', '#bbb29b', '#91a18b', '#bca4a6'];
const escape = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function plate(title, header, footer, art) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 148" width="320" height="148">
<title>${escape(title)}</title>
<defs><pattern id="grid" width="14" height="14" patternUnits="userSpaceOnUse"><path d="M0 14V0h14" fill="none" stroke="#dadcca"/></pattern></defs>
<rect width="320" height="148" fill="#f6f3e9"/><rect y="33" width="320" height="82" fill="url(#grid)"/>
<g fill="#283629" font-family="ui-monospace,monospace"><text x="12" y="23" font-size="17" font-weight="bold">${escape(header)}</text>
<text x="12" y="136" font-size="16">${escape(footer)}</text></g>
${art}
</svg>\n`;
}

function cutDrawing(polygons, box, { ghost = false, strip = false, viewport = [9, 37, 302, 73] } = {}) {
  const width = box.right - box.left, height = box.bottom - box.top;
  const [x, y, w, h] = viewport;
  const stroke = (1.6 / Math.min(w / width, h / height)).toFixed(3);
  const art = polygons.map(({ id, vertices, focus }, i) =>
    `<polygon points="${vertices.map(p => p.join(',')).join(' ')}" fill="${focus ? '#d99e42' : palette[i % palette.length]}" fill-opacity="${ghost && !focus ? 0.45 : 1}" stroke="#344435" stroke-width="${stroke}" stroke-linejoin="round"><title>${escape(id)}</title></polygon>`).join('\n');
  const backing = strip ? `<rect width="${width}" height="${height}" fill="#fffdf6" stroke="#67775e" stroke-width=".12"/>` : '';
  return `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="${box.left} ${box.top} ${width} ${height}" overflow="visible">${backing}${art}</svg>`;
}

function acceptedPlate(layout) {
  const box = { left: 0, top: 0, right: layout.length, bottom: layout.width };
  const strip = cutDrawing(layout.polygons, box, { strip: true });
  return plate(layout.title, `${layout.id.toUpperCase()}  /  ${layout.setTitle}`, `${layout.length} × ${layout.width} units   ·   ${layout.pieces} cuts`, strip);
}

// Each sketch has an enlarged joint and an ordered row of complementary
// modules. Module 1 contains cut-01 and its mate; a minus sign turns it 180°.
// The first value selects the joint to enlarge. Orders follow the sheet briefs.
const studies = {
  t004: [1, [1, -3, 2]],
  t005: [2, [-4, 1, 2, -5, 6, 3]],
  t006: [4, [2, -5, 1, 3, -8, 6, 4, -9, 7, 11, -10, 12]],
  t007: [2, [3, -2, 1]],
  t008: [3, [2, -6, 3, -4, 5, -1]],
  t009: [12, [12, -1, 11, 3, -2, 9, 4, 10, -5, 8, 6, 7]],
  t010: [3, [3, -1, 2]],
  t011: [6, [-1, 3, 6, -5, 2, 4]],
  t012: [11, [1, -12, 2, 11, -3, 10, 4, -9, 5, 8, -6, 7]],
  t013: [1, [1, -2, -3]],
  t014: [4, [5, 1, 3, -4, 2, 6]],
  t015: [5, [2, -8, 12, -4, 5, -10, 7, -1, 9, -3, 11, -6]],
  t016: [3, [-3, -1, 2]],
  t017: [6, [1, -4, 6, 3, -5, 2]],
  t018: [2, [-2, 1, 4, -3, 5, -6, 8, 7, 9, 10, -12, 11]],
  t019: [1, [-1, 3, -2]],
  t020: [3, [2, -5, 4, 1, -3, 6]],
  t021: [4, [3, -6, 1, 4, -9, 7, 10, -8, 2, 12, -5, 11]],
  t022: [2, [2, -3, 1]],
  t023: [5, [-5, 6, -1, -4, 3, 2]],
  t024: [12, [2, -7, 3, 8, -4, 1, 12, -5, 9, 6, -10, 11]],
  t025: [3, [1, -3, -2]],
  t026: [1, [1, -3, 5, 6, -4, 2]],
  t027: [12, [1, -3, 5, 7, -9, 11, 12, -10, 8, 6, -4, 2]],
  t028: [1, [-1, -2, 3]],
  t029: [3, [4, -5, 3, 1, -2, 6]],
  t030: [12, [7, -5, 8, 6, -2, 4, 1, -10, 3, 9, -12, 11]],
  t031: [2, [-3, 1, -2]],
  t032: [4, [-5, 2, -1, 4, -6, 3]],
  t033: [11, [2, 5, -12, 3, 6, -11, 1, 8, -10, 4, 7, -9]],
};

export function buildStudy(id, seed) {
  const [focusNumber, order] = studies[id];
  const cuts = [], focus = [];
  let start = 0;
  for (const signedNumber of order) {
    const number = Math.abs(signedNumber);
    const pair = [seed.polygons[number - 1], seed.polygons[seed.pieces - number]];
    const box = bounds(pair.flatMap(cut => cut.vertices));
    for (const cut of pair) {
      const vertices = cut.vertices.map(([x, y]) => signedNumber < 0
        ? [start + box.right - x, seed.width - y]
        : [start + x - box.left, y]);
      const posed = { id: cut.id, vertices, focus: number === focusNumber };
      cuts.push(posed);
      if (posed.focus) focus.push(posed);
    }
    start += box.right - box.left;
  }
  return { cuts, focus };
}

function openPlate(slot, example, fixture) {
  const ordinal = Number(slot.id.slice(1)) - 1;
  const study = example ? buildStudy(slot.id, example) : { focus: [fixture.pieces[ordinal % fixture.pieces.length]] };
  const viewport = example ? [8, 37, 119, 73] : [9, 37, 302, 73];
  let drawing = cutDrawing(study.focus, bounds(study.focus.flatMap(cut => cut.vertices)), { ghost: true, viewport });
  if (example) {
    const box = { left: 0, top: 0, right: slot.fitLength, bottom: fixture.width };
    drawing += cutDrawing(study.cuts, box, { ghost: true, strip: true, viewport: [143, 43, 166, 58] });
  }
  return plate(`${slot.setTitle} cutting study, ${slot.id}`, `${slot.id.toUpperCase()}  /  ${slot.detail.tier.toUpperCase()}`,
    `${fixture.pieces.length} cuts   ·   ≤ ${slot.fitLength} × ${fixture.width}`, drawing);
}

export function writeThumbnails(index, { directory = join(root, 'thumbs'), check = false } = {}) {
  const files = new Map(), sets = new Map();
  for (const record of index.layouts) {
    const svg = acceptedPlate(record);
    files.set(record.id + '.svg', svg);
    files.set('slot-' + record.id + '.svg', svg);
  }
  for (const slot of index.openSlots) {
    if (!sets.has(slot.set)) sets.set(slot.set, readBaseJson(join(root, 'sets', slot.set + '.json')));
    const seed = index.layouts.find(row => row.set === slot.set && /^t00[123]$/.test(row.id));
    files.set('slot-' + slot.id + '.svg', openPlate(slot, seed, sets.get(slot.set)));
  }
  if (!check) mkdirSync(directory, { recursive: true });
  for (const [name, content] of files) {
    if (Buffer.byteLength(content) >= 20000) throw new Error(name + ' exceeds thumbnail size limit');
    const path = join(directory, name);
    let old;
    try { old = readFileSync(path, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    if (content === old) continue;
    if (check) throw new Error(name + ' needs regeneration');
    writeFileSync(path, content);
  }
  for (const name of readdirSync(directory)) {
    if (!/^(slot-)?t\d{3}\.svg$/.test(name) || files.has(name)) continue;
    if (check) throw new Error('Obsolete thumbnail ' + name);
    unlinkSync(join(directory, name));
  }
  return files.size;
}

if (import.meta.main) {
  const { buildLayoutsIndex } = await import('./registry/registry-format.mjs');
  const entries = readdirSync(join(root, 'layouts')).filter(name => /^t\d{3}\.json$/.test(name))
    .map(file => ({ file, bytes: readFileSync(join(root, 'layouts', file)) }));
  const { index, skipped } = buildLayoutsIndex(entries);
  if (skipped.length) throw new Error(skipped[0].file + ' ' + skipped[0].reason);
  console.log(writeThumbnails(index, { check: process.argv.includes('--check') }) + ' thumbnails verified');
}
