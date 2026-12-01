import { fillPercent, layoutDescription, loadGallery, selectedLayout } from './gallery.js';
import { signedArea2 } from './geometry.js';

const byId = (id) => document.getElementById(id);
// The fragment selects a sheet. Keyboard navigation should preserve that route.
document.querySelector('.skip').addEventListener('click', (event) => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
  event.preventDefault();
  byId('workshop').focus();
});
const html = (tag, className, value) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
};
const svgTag = (tag) => document.createElementNS('http://www.w3.org/2000/svg', tag);
const sheet = byId('cut-sheet');
const zoom = byId('zoom');
const heading = byId('layout-title');
const palette = ['#a3b090', '#839397', '#c9c6a3', '#c59e72', '#acb5aa', '#7f8c73', '#c2ab95'];
const picker = byId('cut-picker');
let activeEntry;

function inspectCut(id) {
  const cut = activeEntry.polygons.find(polygon => polygon.id === id);
  if (!cut) return;
  picker.value = id;
  byId('cut-info').textContent = `${cut.vertices.length} vertices · ${Math.abs(signedArea2(cut.vertices)) / 2} square units`;
  for (const polygon of byId('strip-art').querySelectorAll('polygon')) {
    polygon.classList.toggle('selected', polygon.dataset.cut === id);
  }
}

function drawing(entry, detail) {
  const svg = svgTag('svg');
  svg.setAttribute('viewBox', `0 0 ${entry.length} ${entry.width}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('focusable', 'false');
  if (detail) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-labelledby', 'drawing-title');
    const title = svgTag('title');
    title.id = 'drawing-title';
    title.textContent = layoutDescription(entry);
    svg.append(title);
  } else {
    svg.setAttribute('aria-hidden', 'true');
  }
  const outline = svgTag('rect');
  outline.setAttribute('width', entry.length);
  outline.setAttribute('height', entry.width);
  outline.classList.add('strip');
  svg.append(outline);
  entry.polygons.forEach(({ id, vertices }, index) => {
    const polygon = svgTag('polygon');
    polygon.setAttribute('points', vertices.map((point) => point.join(',')).join(' '));
    polygon.setAttribute('fill', palette[index % palette.length]);
    if (detail) {
      polygon.dataset.cut = id;
      const label = svgTag('title');
      label.textContent = `Inspect ${id}`;
      polygon.append(label);
      polygon.addEventListener('click', () => inspectCut(id));
    }
    svg.append(polygon);
  });
  return svg;
}

function setMagnified(magnified) {
  sheet.classList.toggle('magnified', magnified);
  zoom.setAttribute('aria-pressed', String(magnified));
  if (!magnified) sheet.scrollLeft = 0;
}

function renderDetail(entry) {
  activeEntry = entry;
  byId('layout-source').textContent = `${entry.setTitle} / ${entry.id.toUpperCase()}`;
  byId('sheet-number').textContent = `Sheet ${entry.id.slice(1)}`;
  heading.textContent = entry.title;
  document.title = `${entry.title} · Tight Fit`;
  byId('layout-author').textContent = entry.author === 'unknown' ? 'Maker credit unavailable in this export' : `By ${entry.author}`;
  const minimum = Math.ceil(entry.area2 / (2 * entry.width));
  const unused = entry.length * entry.width - entry.area2 / 2;
  const largest = entry.polygons.reduce((best, cut) =>
    Math.abs(signedArea2(cut.vertices)) > Math.abs(signedArea2(best.vertices)) ? cut : best);
  const fit = unused === 0 ? `Every square unit is occupied. This sheet reaches the shortest possible length of ${minimum}.`
    : `The outlines leave ${unused} square units of open stock. Their combined area alone needs a strip at least ${minimum} units long.`;
  byId('packing-note').textContent = `${fit} Inspect ${largest.id}, the largest cut at ${Math.abs(signedArea2(largest.vertices)) / 2} square units.`;
  byId('strip-content').style.setProperty('--fit-width', `${entry.length * 194 / entry.width}px`);
  byId('strip-art').replaceChildren(drawing(entry, true));
  picker.replaceChildren(...entry.polygons.map(cut => new Option(cut.id, cut.id)));
  inspectCut(entry.polygons[0].id);
  byId('data-link').href = `./layouts/${entry.id}.json`;
  byId('copy-status').textContent = '';
  byId('manual-link').hidden = true;
  setMagnified(false);
  byId('ruler-end').textContent = `${entry.length} units`;
  byId('metrics').replaceChildren(...[
    ['Length', `${entry.length} units`],
    ['Width', `${entry.width} units`],
    ['Pieces', entry.pieces],
    ['Material used', fillPercent(entry)],
  ].map(([label, value]) => {
    const group = html('div', 'metric');
    group.append(html('dt', null, label), html('dd', null, value));
    return group;
  }));
}

function card(entry, viewLayout) {
  const item = html('li');
  const link = html('a', 'card');
  link.href = `#${entry.id}`;
  link.dataset.layoutId = entry.id;
  const info = html('div', 'card-header');
  info.append(html('span', null, entry.setTitle), html('span', null, entry.id.toUpperCase()));
  const thumbnail = html('div', 'thumbnail');
  const image = html('img');
  image.src = `./thumbs/${entry.id}.svg`;
  image.alt = `Packing plan of ${entry.title}`;
  image.loading = 'lazy';
  thumbnail.append(image);
  const footer = html('div', 'card-footer');
  const text = html('div');
  text.append(html('h3', null, entry.title), html('p', null, entry.author === 'unknown' ? 'Maker credit unavailable' : `By ${entry.author}`));
  const meta = html('div', 'card-metrics');
  meta.append(html('span', null, `${entry.length} × ${entry.width} units`), html('span', null, `${entry.pieces} cuts · ${fillPercent(entry)} fill`));
  footer.append(text);
  link.append(info, thumbnail, footer, meta);
  link.addEventListener('click', (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    if (location.hash !== link.hash) history.pushState(null, '', link.hash);
    viewLayout();
    heading.focus();
  });
  item.append(link);
  return item;
}

function slotCard(slot) {
  const { detail } = slot;
  const row = html('li', 'slot-card');
  const header = html('div', 'card-header');
  header.append(html('span', null, slot.id.toUpperCase()), html('span', null, detail.tier));
  const image = html('img', 'slot-study');
  image.src = './' + detail.preview;
  image.alt = `Cut profile study for ${slot.setTitle}, sheet ${slot.id}`;
  image.loading = 'lazy';
  const body = html('div', 'brief-body');
  body.append(html('h3', null, slot.title), html('p', null, detail.summary));
  const details = html('details');
  const needs = html('ul');
  needs.append(...detail.needs.map(line => html('li', null, line)));
  details.append(html('summary', null, 'Sheet requirements'), needs, html('p', null, detail.effort.why));
  body.append(details);
  const footer = html('div', 'slot-action');
  const link = html('a', null, 'Add this piece with your own agent');
  link.href = 'https://loopfunder.com/help-build/tight-fit';
  footer.append(html('span', 'card-metrics', `About ${detail.effort.minutes} min · ${detail.effort.model} model`), link);
  row.append(header, image, body, footer);
  return row;
}

const { entries, preview, openSlots } = await loadGallery();
if (openSlots) {
  const select = byId('tier-filter');
  function renderSlots() {
    const slots = openSlots.filter(slot => select.value === 'all' || slot.detail.tier === select.value);
    byId('open-slots').replaceChildren(...slots.map(slotCard));
    byId('slot-count').textContent = slots.length === 1 ? '1 open sheet' : `${slots.length} open sheets`;
  }
  select.addEventListener('change', renderSlots);
  byId('commissions').hidden = false;
  renderSlots();
}
byId('status').className = 'status';
if (entries.length === 0) {
  byId('status').textContent = preview ? 'The layout drawer could not be opened. Reload the page to try again.' : 'The drawer is empty. The first checked layout will appear here.';
} else {
  if (preview) {
    byId('status').textContent = 'Showing the workshop seeds. The full index is unavailable.';
  } else {
    byId('status').hidden = true;
  }
  byId('workshop-count').textContent = `${String(entries.length).padStart(2, '0')} checked ${entries.length === 1 ? 'layout' : 'layouts'}`;
  const newestFirst = [...entries].reverse().sort((a, b) => Number(b.tier === 'showcase') - Number(a.tier === 'showcase'));
  const gallery = byId('gallery');
  const update = () => {
    const active = selectedLayout(newestFirst, location.hash);
    renderDetail(active);
    for (const link of gallery.querySelectorAll('a')) {
      if (link.dataset.layoutId === active.id) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    }
  };
  gallery.replaceChildren(...newestFirst.map((entry) => card(entry, update)));
  byId('workshop-count').hidden = false;
  byId('viewer').hidden = false;
  byId('collection').hidden = false;
  zoom.addEventListener('click', () => setMagnified(zoom.getAttribute('aria-pressed') !== 'true'));
  picker.addEventListener('change', () => inspectCut(picker.value));
  byId('copy').addEventListener('click', async () => {
    const url = new URL(location.href);
    url.hash = activeEntry.id;
    const copiedId = activeEntry.id;
    try {
      await navigator.clipboard.writeText(url.href);
      if (copiedId === activeEntry.id) byId('copy-status').textContent = 'Link copied.';
    } catch {
      if (copiedId !== activeEntry.id) return;
      const field = byId('manual-link');
      field.value = url.href;
      field.hidden = false;
      field.focus();
      field.select();
      byId('copy-status').textContent = 'Copy the selected address.';
    }
  });
  window.addEventListener('hashchange', update);
  update();
}
