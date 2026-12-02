// Development-only capture of the same history scrubber that visitors use.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: {
  playwright: { type: 'string' }, chromium: { type: 'string' },
  'single-process': { type: 'boolean' }, history: { type: 'string' },
} });
const root = fileURLToPath(new URL('../', import.meta.url));
const site = 'http://localhost/tight-fit/';
const output = join(root, 'shots');
const { chromium } = await import(values.playwright ? pathToFileURL(resolve(values.playwright)).href : 'playwright');
const recording = values.history ? JSON.parse(readFileSync(values.history)) : null;
const timeline = recording ? recording :
  await fetch('https://loopfunder.com/api/desk?action=timeline&project=tight-fit', {
    credentials: 'omit', signal: AbortSignal.timeout(8000),
  }).then(r => { if (!r.ok) throw Error('History unavailable'); return r.json(); });
if (timeline?.project !== 'tight-fit' || !Array.isArray(timeline.items)) throw Error('Missing Tight Fit history');
if (!existsSync(join(root, 'layouts/index.json'))) throw Error('Serve a generated layouts/index.json before recording');
const browser = await chromium.launch({ headless: true, executablePath: values.chromium,
  args: values['single-process'] ? ['--single-process', '--no-zygote', '--disable-gpu'] : [] });
const temp = mkdtempSync(join(output, '.replay-'));
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.href === 'https://loopfunder.com/api/desk?action=timeline&project=tight-fit') {
      return route.fulfill({ json: timeline, headers: { 'Access-Control-Allow-Origin': '*' } });
    }
    if (url.href === 'https://loopfunder.com/api/desk?action=activity&project=tight-fit') {
      return route.fulfill({json:{cursor:'capture',live:[],events:[]},headers:{'Access-Control-Allow-Origin':'*'}});
    }
    if (url.href.startsWith(site)) {
      const file = url.pathname.slice('/tight-fit/'.length) || 'index.html';
      if (/^(?:index\.html|(?:src|thumbs|sets|layouts)\/[a-zA-Z0-9._-]+)$/.test(file) && existsSync(join(root, file))) {
        return route.fulfill({ path: join(root, file) });
      }
    }
    return route.abort();
  });
  await page.goto(site + '?replay=1');
  const slider = page.locator('#replay-scrub');
  await page.waitForSelector('#replay-scrub:not([disabled])');
  const length = Number(await slider.getAttribute('max'));
  // Bind frame count and duration even for a truncated 5,000-entry history.
  const duration = Math.max(1, Math.min(40, length * .25));
  const frames = Math.ceil(duration * 12);
  await page.addStyleTag({content:`
    .masthead,.admission,.footer,.room-links,.frontispiece,.intro-copy p {display:none}
    .intro {display:block;margin:0;padding:20px 0 8px}
    .intro h1 {font-size:42px;margin:0}
    #cutting-room {margin:0;padding-top:8px}
  `});
  await page.evaluate(() => scrollTo(0,0));
  for (let i = 0; i <= frames; i++) {
    await slider.evaluate((node, n) => {
      node.value = String(n);
      node.dispatchEvent(new Event('input', { bubbles: true }));
    }, Math.floor(i * length / frames));
    await page.evaluate(() => Promise.all([...document.querySelectorAll('#sheet-rack img')].map(img => img.decode().catch(() => {}))));
    await page.screenshot({ path: join(temp, 'frame-' + String(i).padStart(4, '0') + '.jpg'), quality: 90 });
  }
  const result = spawnSync('ffmpeg', ['-hide_banner','-loglevel','error','-framerate','12','-i',join(temp,'frame-%04d.jpg'),
    '-c:v','libvpx-vp9','-pix_fmt','yuv420p','-b:v','0','-crf','32',join(temp,'replay.webm')], { stdio: 'inherit' });
  if (result.error || result.status !== 0) throw result.error || Error('Video encoding failed');
  renameSync(join(temp, 'replay.webm'), join(output, 'workshop-history.webm'));
  renameSync(join(temp, 'frame-' + String(frames).padStart(4, '0') + '.jpg'), join(output,'workshop-history.jpg'));
  console.log(length + ' steps rendered to shots/workshop-history.webm and shots/workshop-history.jpg');
} finally {
  await browser.close();
  rmSync(temp, { recursive: true, force: true });
}
