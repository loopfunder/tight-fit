import { fillPercent, layoutDescription, loadGallery, selectedLayout } from './gallery.js';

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
const palette = ['#a896ef', '#f3bc80', '#91cabb', '#e7d295', '#dcaac4', '#8db4e0', '#cebcae'];
const miniatureScale = { bench: 26, joinery: 78, mill: 192 };

function drawing(entry, detail) {
  const svg = svgTag('svg');
  const distance = detail ? entry.length : Math.max(entry.length, miniatureScale[entry.set] ?? entry.length);
  svg.setAttribute('viewBox', `0 0 ${distance} ${entry.width}`);
  svg.setAttribute('preserveAspectRatio', 'xMinYMid meet');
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
  entry.polygons.forEach(({ vertices }, i) => {
    const polygon = svgTag('polygon');
    polygon.setAttribute('points', vertices.map((point) => point.join(',')).join(' '));
    polygon.setAttribute('fill', palette[i % palette.length]);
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
  byId('layout-source').textContent = `${entry.setTitle} / ${entry.id.toUpperCase()}`;
  heading.textContent = entry.title;
  byId('layout-author').textContent = `By ${entry.author}`;
  byId('strip-content').style.setProperty('--fit-width', `${entry.length * 232 / entry.width}px`);
  byId('strip-art').replaceChildren(drawing(entry, true));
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
  thumbnail.append(drawing(entry, false));
  const footer = html('div', 'card-footer');
  const text = html('div');
  text.append(html('h3', null, entry.title), html('p', null, `By ${entry.author}`));
  const meta = html('div', 'card-metrics');
  meta.append(html('strong', null, `${entry.length} units`), html('span', null, `${entry.pieces} pieces · ${fillPercent(entry)}`));
  footer.append(text, meta);
  link.append(info, thumbnail, footer);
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

const { entries, preview } = await loadGallery();
if (entries.length === 0) {
  byId('status').textContent = 'The workshop could not load. Reload the page to try again.';
} else {
  if (preview) {
    byId('status').textContent = 'Showing the workshop seeds. The full index is unavailable.';
  } else {
    byId('status').hidden = true;
  }
  byId('layout-count').textContent = String(entries.length).padStart(2, '0');
  byId('layout-count-label').textContent = entries.length === 1 ? 'verified layout' : 'verified layouts';
  const gallery = byId('gallery');
  const update = () => {
    const active = selectedLayout(entries, location.hash);
    renderDetail(active);
    for (const link of gallery.querySelectorAll('a')) {
      if (link.dataset.layoutId === active.id) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    }
  };
  gallery.replaceChildren(...entries.map((entry) => card(entry, update)));
  byId('workshop-count').hidden = false;
  byId('viewer').hidden = false;
  byId('collection').hidden = false;
  zoom.addEventListener('click', () => setMagnified(zoom.getAttribute('aria-pressed') !== 'true'));
  window.addEventListener('hashchange', update);
  update();
}
