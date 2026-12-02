import { bindWorkshopSkip, fillPercent, layoutDescription, linkedLayout, loadGallery, seedIds, selectedLayout } from './gallery.js';
import { CuttingRoom, claimLink, handle, label, readDesk, relative, watchRoom } from './cutting-room.js';
import { boardSummary, builtPieces, countLine, foundingIds, heroPicks, openLine } from './count-line.js';
import { replayControls } from './sheet-replay.js';
import { presence } from './sheet-presence.js';
import { signedArea2 } from './geometry.js';

const byId = (id) => document.getElementById(id);
bindWorkshopSkip(document.querySelector('.skip'),byId('workshop'));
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
  byId('layout-author').textContent = entry.author === 'unknown' ? 'Layout maker’s name unavailable in this export' : `By ${handle(entry.author) || 'the workshop'}`;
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
  text.append(html('h3', null, entry.title), html('p', null, entry.author === 'unknown' ? 'Layout maker’s name unavailable' : `By ${handle(entry.author) || 'the workshop'}`));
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

function slotCard(slot, status, inDialog = false) {
  const { detail } = slot;
  const row = html(inDialog ? 'article' : 'li', 'slot-card');
  row.dataset.sheet = slot.id;
  const header = html('div', 'card-header');
  header.append(html('span', null, slot.id.toUpperCase()), html('span', null, detail.tier));
  const image = html('img', 'slot-study');
  image.src = './' + detail.preview;
  image.alt = `Cut profile study for ${slot.setTitle}, sheet ${slot.id}`;
  image.loading = 'lazy';
  const body = html('div', 'brief-body');
  const title = html('h3', null, slot.title);
  if (inDialog) title.id = 'sheet-dialog-title';
  body.append(title, html('p', null, detail.summary));
  const details = html('details');
  const needs = html('ul');
  needs.append(...detail.needs.map(line => html('li', null, line)));
  details.append(html('summary', null, 'Sheet requirements'), needs, html('p', null, detail.effort.why));
  body.append(details);
  const footer = html('div', 'slot-action');
  const link = status ? html('strong',null,label(status)) : html('a',null,'Claim this spot');
  if (!status) link.href = claimLink(slot.id);
  body.append(html('p',null,'How it works · Reserve this sheet on the desk and give its packing brief to your agent.'));
  footer.append(html('span', 'card-metrics', `About ${detail.effort.minutes} min · ${detail.effort.model} effort`), link);
  row.append(header, image, body, footer);
  return row;
}

const room = new CuttingRoom();
room.publish(await loadGallery());
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const visitors = presence(byId,motion);
const dialog = byId('sheet-dialog');
const rack = byId('sheet-rack');
const buttons = new Map();
const rackKeys = new WeakMap();
let frame = null, openSheet, dialogKey, collectionKey, slotsKey;
let currentEntries = [];
let board = null;

function showDetails() {
  if (!currentEntries.length) return;
  const selected = selectedLayout(currentEntries,location.hash);
  if (activeEntry !== selected) renderDetail(selected);
  for (const link of byId('gallery').querySelectorAll('a')) {
    if (link.dataset.layoutId === selected.id) link.setAttribute('aria-current','true');
    else link.removeAttribute('aria-current');
  }
}
function revealSheet() {
  byId('viewer').scrollIntoView({block:'start'});
  heading.focus({preventScroll:true});
}
function inspectLayout(id) {
  if (location.hash !== '#'+id) history.pushState(null,'','#'+id);
  showDetails();
  revealSheet();
}
function drawCount(pieces) {
  const line = pieces.length ? countLine(pieces,board,seedIds) : '';
  for (const id of ['count-line','workshop-count']) {
    const el = byId(id);
    if (el.textContent !== line) el.textContent = line;
    el.hidden = !line;
  }
}
let heroKey;
function drawHero(pieces) {
  const ordered = [...pieces].reverse().sort((a,b) => Number(b.tier === 'showcase')-Number(a.tier === 'showcase'));
  const picks = heroPicks(ordered,foundingIds(pieces,board,seedIds));
  const key = JSON.stringify(picks.map(p => p.id));
  if (key === heroKey) return;
  heroKey = key;
  const shelf = byId('hero-sheets');
  shelf.replaceChildren(...picks.map(entry => {
    const link = html('a','hero-sheet');
    link.href = '#'+entry.id;
    link.setAttribute('aria-label',`${entry.title}, sheet ${entry.id.toUpperCase()}`);
    link.append(drawing(entry,false));
    link.addEventListener('click',event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      inspectLayout(entry.id);
    });
    return link;
  }));
  const lead = picks[0];
  byId('hero-caption').textContent = lead ? `${lead.title}${handle(lead.author) ? ' by '+handle(lead.author) : ''}, and other checked sheets` : '';
  byId('hero').hidden = !picks.length;
}
function drawArchive(pieces) {
  const preview = room.catalogue.preview;
  const status = byId('status');
  status.className = 'status';
  const message = preview ? 'Showing the workshop seeds. The full index is unavailable.' :
    pieces.length ? '' : 'The drawer is empty. The first checked layout will appear here.';
  status.hidden = !!frame || !message;
  if (status.textContent !== message) status.textContent = message;
  byId('viewer').hidden = byId('collection').hidden = !!frame || !pieces.length;
  if (!frame && pieces.length) {
    const signature = JSON.stringify(pieces);
    if (signature !== collectionKey) {
      collectionKey = signature;
      currentEntries = [...pieces].reverse().sort((a,b) => Number(b.tier === 'showcase')-Number(a.tier === 'showcase'));
      const gallery = byId('gallery');
      const focused = gallery.contains(document.activeElement) ? document.activeElement.dataset.layoutId : '';
      gallery.replaceChildren(...currentEntries.map(entry => card(entry,showDetails)));
      if (focused) gallery.querySelector('[data-layout-id="'+focused+'"]')?.focus({preventScroll:true});
      showDetails();
    }
  } else if (!frame) {
    collectionKey = null;
    currentEntries = [];
    activeEntry = null;
  }
}
function drawCommissions(slots) {
  byId('commissions').hidden = !!frame || !slots.length;
  if (frame) return;
  const tier = byId('tier-filter').value;
  const visible = slots.filter(s => tier === 'all' || s.detail.tier === tier);
  const available = visible.filter(s => !room.status(s.id)).length;
  const slotLine = tier === 'all' ? openLine(board) : available+' open '+tier+' '+(available === 1 ? 'sheet' : 'sheets')+' listed';
  if (byId('slot-count').textContent !== slotLine) byId('slot-count').textContent = slotLine;
  const signature = JSON.stringify(visible.map(s => [s,room.status(s.id)]));
  if (signature === slotsKey) return;
  slotsKey = signature;
  const list = byId('open-slots');
  const previous = document.activeElement;
  const focusedId = list.contains(previous) ? previous.closest('[data-sheet]')?.dataset.sheet : null;
  const expanded = new Set([...list.querySelectorAll('details[open]')].map(d => d.closest('[data-sheet]').dataset.sheet));
  list.replaceChildren(...visible.map(s => slotCard(s,room.status(s.id))));
  for (const details of list.querySelectorAll('details')) details.open = expanded.has(details.closest('[data-sheet]').dataset.sheet);
  if (focusedId) list.querySelector('[data-sheet="'+focusedId+'"] '+(previous.tagName==='SUMMARY'?'summary':'a'))?.focus({preventScroll:true});
}
function updateDialog() {
  if (!openSheet || !dialog.open) return;
  const slot = room.catalogue.openSlots?.find(s => s.id === openSheet);
  if (!slot || frame || room.pieces().some(p => p.id === openSheet)) {dialog.close();return;}
  const status = room.status(openSheet);
  const signature = JSON.stringify([slot,status]);
  if (signature === dialogKey) return;
  dialogKey = signature;
  const body = byId('sheet-dialog-body');
  const expanded = body.querySelector('details')?.open === true;
  const focused = body.contains(document.activeElement) ? document.activeElement.tagName : '';
  body.replaceChildren(slotCard(slot,status,true));
  body.querySelector('details').open = expanded;
  if (focused) (body.querySelector(focused === 'SUMMARY' ? 'summary' : 'a') || dialog.querySelector('button')).focus();
}
function selectSheet(id) {
  if (frame) return;
  if (builtPieces(room.pieces(),board).some(e => e.id === id)) {inspectLayout(id);return;}
  if (!room.catalogue.openSlots?.some(s => s.id === id)) return;
  openSheet = id;
  dialogKey = null;
  if (!dialog.open) dialog.showModal();
  updateDialog();
}
dialog.addEventListener('close',() => {buttons.get(openSheet)?.focus({preventScroll:true});openSheet = null;});
function updateRack(pieces, slots) {
  const installed = new Map(pieces.map(e => [e.id,e]));
  const historical = new Map((frame?.historical ?? []).map(e => [e.item_id,e]));
  const briefs = new Map(slots.map(s => [s.id,s]));
  const ids = [...new Set([...room.catalogue.entries.map(e => e.id),...briefs.keys(),...historical.keys()])].sort();
  for (const [id,button] of buttons) if (!ids.includes(id)) {button.remove();buttons.delete(id);}
  for (const [index,id] of ids.entries()) {
    const entry = installed.get(id), former = historical.get(id), slot = briefs.get(id);
    const status = !frame || frame.end ? room.status(id) : null;
    const showLive = !frame || frame.end;
    const state = entry ? 'placed' : former ? 'historical' : status?.state || (!showLive ? 'empty' : slot ? 'open' : 'unlisted');
    const maker = entry && room.placed(id).handle;
    const caption = entry ? (maker ? 'Placed by '+maker : 'Layout maker’s name unavailable') : former ? 'Earlier packing'+(handle(former.handle) ? ' by '+handle(former.handle) : '') :
      status ? label(status) : !showLive ? 'Empty sheet' : slot ? 'Open sheet' : 'Awaiting a published brief';
    let button = buttons.get(id);
    if (!button) {
      button = html('button','rack-sheet');button.type='button';button.dataset.sheet=id;
      button.addEventListener('click',() => selectSheet(id));
      buttons.set(id,button);rack.insertBefore(button,rack.children[index] || null);
    }
    const key = JSON.stringify([entry,former,slot?.title,state,caption,!!frame]);
    if (rackKeys.get(button) === key) continue;
    const previous = button.dataset.state;
    rackKeys.set(button,key);button.dataset.state=state;
    const title = entry?.title || former?.title || slot?.title || id.toUpperCase();
    button.title = title+' · '+caption;
    button.setAttribute('aria-label',id.toUpperCase()+' · '+button.title);
    button.disabled = !!frame || (!entry && !slot);
    const plate = html('span','rack-plate');
    if (entry) plate.append(drawing(entry,false));
    else if (showLive && slot) {
      const picture=html('img');picture.src='./'+slot.detail.preview;picture.alt='';picture.loading='lazy';plate.append(picture);
    }
    button.replaceChildren(html('strong',null,id.toUpperCase()),plate,html('small',null,caption));
    if (previous && previous!=='placed' && state==='placed' && !frame) {
      button.classList.remove('arrival');void button.offsetWidth;button.classList.add('arrival');
    }
  }
}
function activityStrip(pieces) {
  if (frame) return;
  const lines=[];
  for(const [id,row] of room.live) lines.push(id.toUpperCase()+' · '+label(row)+' · '+relative(row.since));
  const arrivals=pieces.map(e => ({e,info:room.placed(e.id)})).filter(x => x.info.at).sort((a,b) => Date.parse(b.info.at)-Date.parse(a.info.at)).slice(0,5);
  for(const {e,info} of arrivals) lines.push(e.title+' · '+(info.handle?'Placed by '+info.handle:'Placed')+' · '+relative(info.at));
  for(const [id,row] of room.accepted) if (!pieces.some(e => e.id===id)) lines.push(id.toUpperCase()+' · Accepted, awaiting published packing · '+relative(row.at));
  if (!lines.length) lines.push(room.online ? 'No recent activity.' : 'Showing the published cutting sheets.');
  const list=byId('room-activity'),key=JSON.stringify(lines);
  if (list.dataset.content !== key) {list.dataset.content=key;list.replaceChildren(...lines.map(t => html('li',null,t)));}
}
function draw(nextFrame=frame) {
  frame=nextFrame;
  byId('cutting-room').hidden=false;
  const livePieces=builtPieces(room.pieces(),board),slots=room.catalogue.openSlots || [];
  drawCount(livePieces);drawHero(livePieces);drawArchive(livePieces);drawCommissions(slots);updateRack(frame?.pieces ?? livePieces,slots);
  activityStrip(livePieces);updateDialog();visitors.draw();
}
const watch = watchRoom(room, signal => loadGallery(signal,{fallback:false}), () => draw());
let replayMode=false;
function syncWatch() {
  const enabled = !document.hidden && !replayMode;
  watch(enabled);visitors.sync(enabled);byId('people-toggle').hidden=replayMode;
  byId('room-help').hidden=replayMode;
}
const replay = replayControls(byId,room,draw,active => {replayMode=active;syncWatch();},motion);
window.addEventListener('hashchange', () => {
  if (frame) return;
  const id=location.hash.slice(1);
  if(room.catalogue.openSlots?.some(s=>s.id===id))selectSheet(id);
  else {showDetails();if (linkedLayout(currentEntries,location.hash)) revealSheet();}
});
byId('tier-filter').addEventListener('change',() => draw());
zoom.addEventListener('click',() => setMagnified(zoom.getAttribute('aria-pressed') !== 'true'));
picker.addEventListener('change',() => {if(activeEntry)inspectCut(picker.value);});
byId('copy').addEventListener('click',async () => {
  if (!activeEntry) return;
  const id=activeEntry.id,url=new URL(location.href);url.hash=id;
  try {await navigator.clipboard.writeText(url.href);if (id===activeEntry?.id) byId('copy-status').textContent='Link copied.';}
  catch {if(id!==activeEntry?.id)return;const field=byId('manual-link');field.value=url.href;field.hidden=false;field.focus();field.select();byId('copy-status').textContent='Copy the selected address.';}
});
document.addEventListener('visibilitychange',syncWatch);
window.addEventListener('pagehide',()=>{watch(false);visitors.sync(false);});
window.addEventListener('pageshow',syncWatch);
draw();void replay.sync();syncWatch();
// A deep link opens that sheet: a published layout on the cutting table, an open sheet as its brief.
if (!replayMode && room.catalogue.openSlots?.some(s=>s.id===location.hash.slice(1)))selectSheet(location.hash.slice(1));
else if (!replayMode && linkedLayout(currentEntries,location.hash)) revealSheet();
readDesk('board',null,AbortSignal.timeout(8000)).then(data => {
  const slug = typeof data?.project === 'string' ? data.project : data?.project?.slug;
  if (slug !== 'tight-fit') return;
  board = boardSummary(data);
  draw();
}).catch(() => {});
