import { bounds, signedArea2, transform } from './geometry.js';

const seedSets = [['t001', 'bench'], ['t002', 'joinery'], ['t003', 'mill']];
export const seedIds = seedSets.map(([id]) => id);
const idPattern = /^t(?:00[1-9]|0[12][0-9]|03[0-3])$/;

export function selectedLayout(entries, hash) {
  let id;
  try {
    id = decodeURIComponent(hash.slice(1)).toLowerCase();
  } catch {
    return entries[0];
  }
  return entries.find((entry) => entry.id === id) ?? entries[0];
}

// A fragment naming a published layout is a deep link to its sheet.
export function linkedLayout(entries, hash) {
  try {
    const id = decodeURIComponent(hash.slice(1)).toLowerCase();
    return entries.find((entry) => entry.id === id) ?? null;
  } catch {
    return null;
  }
}

export function fromSeed(layout, set, setName) {
  const pieces = new Map(set.pieces.map((piece) => [piece.id, piece.vertices]));
  const polygons = layout.placements.map((placement) => ({
    id: placement.piece, vertices: transform(pieces.get(placement.piece), placement),
  })).sort((a, b) => a.id.localeCompare(b.id, 'en'));
  return {
    tier: { t001: 'starter', t002: 'standard', t003: 'showcase' }[layout.id],
    id: layout.id, title: layout.title, author: 'Loopfunder', set: setName, setTitle: set.title,
    length: bounds(polygons.flatMap((polygon) => polygon.vertices)).right,
    width: set.width, pieces: polygons.length,
    area2: polygons.reduce((area, polygon) => area + Math.abs(signedArea2(polygon.vertices)), 0),
    polygons,
  };
}

export function fillPercent({ area2, width, length }) {
  const percent = (area2 * 50) / (width * length);
  return `${Number(percent.toFixed(1))}%`;
}

export function layoutDescription(entry) {
  return `${entry.title} by ${entry.author}. ${entry.setTitle}, sheet ${entry.id}. ${entry.pieces} pieces in a strip ${entry.length} units long and ${entry.width} units wide, ${fillPercent(entry)} material used.`;
}

const positiveInteger = (n) => Number.isSafeInteger(n) && n > 0;
function isEntry(value) {
  return value && idPattern.test(value.id) && typeof value.title === 'string'
    && typeof value.author === 'string' && typeof value.setTitle === 'string'
    && positiveInteger(value.length) && positiveInteger(value.width) && positiveInteger(value.area2)
    && positiveInteger(value.pieces) && Array.isArray(value.polygons) && value.polygons.length === value.pieces
    && value.polygons.every((p) => p && typeof p.id === 'string' && Array.isArray(p.vertices)
      && p.vertices.length >= 3 && p.vertices.every((point) => Array.isArray(point) && point.length === 2
        && point.every(Number.isSafeInteger)));
}

async function fetchJson(path, signal) {
  const response = await fetch(path,{signal,cache:'no-cache'});
  if (!response.ok) throw new Error(`Could not load ${path}`);
  return response.json();
}

export async function loadGallery(signal, {fallback = true} = {}) {
  try {
    const index = await fetchJson('./layouts/index.json',signal);
    if (index.version !== 1 || !Array.isArray(index.layouts)
        || !index.layouts.every(isEntry) || new Set(index.layouts.map((entry) => entry.id)).size !== index.layouts.length) {
      throw new Error('Invalid layout index');
    }
    return { entries: index.layouts, preview: false, ...(Array.isArray(index.openSlots) ? { openSlots: index.openSlots } : {}) };
  } catch (error) {
    if (!fallback || signal?.aborted) throw error;
    const loads = await Promise.allSettled(seedSets.map(async ([id, name]) => {
      const [layout, set] = await Promise.all([fetchJson(`./layouts/${id}.json`,signal), fetchJson(`./sets/${name}.json`,signal)]);
      const seed = fromSeed(layout, set, name);
      if (seed.id !== id || !isEntry(seed)) throw new Error(`Invalid seed ${id}`);
      return seed;
    }));
    return { entries: loads.filter((result) => result.status === 'fulfilled').map((result) => result.value), preview: true };
  }
}

export function bindWorkshopSkip(link,workshop) {
// The fragment selects a sheet. Keyboard navigation should preserve that route.
link.addEventListener('click', (event) => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
  event.preventDefault();
  workshop.focus();
});
}
