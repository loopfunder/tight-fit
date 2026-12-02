// One count line for the whole site. Open and ticket numbers, and the number
// of layouts by contributors, come from the desk board read at page load.
// Founding layouts are the published sheets that are not desk tickets.
import { isId } from './cutting-room.js';

export function boardSummary(board) {
  const items = board?.items;
  const counters = board?.counters;
  if (!Array.isArray(items) || !counters || !Number.isSafeInteger(counters.open) || !Number.isSafeInteger(counters.merged)) return null;
  const states = new Map(items.filter(item => isId(item?.item_id)).map(item => [item.item_id, item.state]));
  return { open: counters.open, merged: counters.merged, total: states.size, states };
}

// Without the board, the founding sheets are the workshop seeds.
export function foundingIds(pieces, summary, seeds = []) {
  return pieces.map(p => p.id).filter(id => summary ? !summary.states.has(id) : seeds.includes(id));
}

// A sheet shows as built only if it is founding or the board says merged.
export function builtPieces(pieces, summary) {
  if (!summary) return pieces;
  return pieces.filter(p => !summary.states.has(p.id) || summary.states.get(p.id) === 'merged');
}

const layouts = n => n + (n === 1 ? ' layout' : ' layouts');
const sheets = n => n + (n === 1 ? ' sheet' : ' sheets');

export function countLine(pieces, summary, seeds = []) {
  const founding = foundingIds(pieces, summary, seeds).length;
  if (!summary) {
    const contributed = pieces.length - founding;
    return `${layouts(pieces.length)} built: ${founding} founding, ${contributed} by contributors`;
  }
  const built = founding + summary.merged;
  return `${layouts(built)} built: ${founding} founding, ${summary.merged} by contributors · ${summary.open} open of ${sheets(summary.total)}`;
}

export function openLine(summary) {
  return summary ? `${summary.open} open of ${sheets(summary.total)}` : '';
}

// The frontispiece shows real built sheets: long strips first, contributors before founders.
export function heroPicks(entries, founding, limit = 4) {
  const long = entries.filter(e => e.length / e.width >= 4);
  const pool = long.length ? long : entries;
  const own = new Set(founding);
  return [...pool.filter(e => !own.has(e.id)), ...pool.filter(e => own.has(e.id))].slice(0, limit);
}
