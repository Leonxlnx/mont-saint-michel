// Headless GPU render harness (Chrome via puppeteer-core, ANGLE d3d11). Never opens a visible window.
//
//   node tools/render.mjs --shot S01                    -> out/S01.png
//   node tools/render.mjs --shot S01,S02 --round r01    -> cook/stills/r01/S01.png ... (+ compare images if refs exist)
//   node tools/render.mjs --shot all --round r01
//   node tools/render.mjs --test abbey --view 0         -> out/test_abbey_v0.png (module in isolation, see src/main.js)
//   node tools/render.mjs --shot S01 --params "debug=normals&tod=day"
//
// Options: --w --h (default: shot preset size, else 1600x900) --spp N --quality preview|high|final
//          --out file (single job) --outdir dir --params "a=b&c=d" --timeout sec --keep (keep browser profile)
// Env: GPU_SLOTS (default 2) concurrent renders across all processes (lock files in out/.gpu.lock.N).
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'out');
const TMP = path.join(ROOT, '.cache', 'tmp');
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(TMP, { recursive: true });

function parseArgs(argv) {
  const a = {};
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (!k.startsWith('--')) continue;
    const key = k.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) a[key] = true;
    else { a[key] = next; i++; }
  }
  return a;
}
const args = parseArgs(process.argv);
const timeoutMs = Number(args.timeout || 1800) * 1000;
const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));

// ---------------------------------------------------------------- GPU lock (shared by all agents)
const LOCK_SLOTS = Number(process.env.GPU_SLOTS || 3);
let LOCK = null;
async function acquireLock() {
  const t0 = Date.now();
  let warned = false;
  for (;;) {
    for (let s = 0; s < LOCK_SLOTS; s++) {
      const p = path.join(OUT, '.gpu.lock.' + s);
      try {
        const fd = fs.openSync(p, 'wx');
        fs.writeSync(fd, JSON.stringify({ pid: process.pid, time: Date.now(), args: process.argv.slice(2).join(' ') }));
        fs.closeSync(fd);
        LOCK = p; return;
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        try {
          const st = fs.statSync(p);
          let alive = true;
          try { const info = JSON.parse(fs.readFileSync(p, 'utf8')); process.kill(info.pid, 0); } catch { alive = false; }
          if (!alive || Date.now() - st.mtimeMs > 45 * 60 * 1000) fs.rmSync(p, { force: true });
        } catch { /* raced */ }
      }
    }
    if (!warned) { console.log('[render] waiting for GPU lock...'); warned = true; }
    if (Date.now() - t0 > 90 * 60 * 1000) throw new Error('GPU lock wait timeout');
    await new Promise((r) => setTimeout(r, 1500));
  }
}
function releaseLock() {
  if (!LOCK) return;
  try { const info = JSON.parse(fs.readFileSync(LOCK, 'utf8')); if (info.pid === process.pid) fs.rmSync(LOCK, { force: true }); } catch { /* ignore */ }
  LOCK = null;
}
process.on('exit', releaseLock);
process.on('SIGINT', () => { releaseLock(); process.exit(130); });

function findRef(id) {
  const shots = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'world', 'shots.json'), 'utf8'));
  const s = shots.find((x) => x.id === id);
  if (!s || !s.ref) return null;
  const p = path.join(ROOT, 'cook', 'refs', s.ref);
  return fs.existsSync(p) ? p : null;
}
function writeCompare(refPng, renderPng, outPng) {
  try {
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', refPng, '-i', renderPng, '-filter_complex',
      '[0]scale=-2:720[a];[1]scale=-2:720[b];[a][b]hstack', '-q:v', '3', outPng]);
  } catch (e) { console.log('[render] compare failed', e.message); }
}

async function main() {
  const server = await startServer(0);
  await acquireLock();
  const profile = path.join(TMP, 'chrome-' + process.pid);
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    userDataDir: profile,
    protocolTimeout: timeoutMs,
    env: { ...process.env, TEMP: TMP, TMP: TMP },
    args: [
      '--use-angle=' + (process.env.ANGLE || 'd3d11'), '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl',
      '--disable-gpu-watchdog', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows', '--js-flags=--max-old-space-size=16384', '--no-sandbox',
      '--disk-cache-dir=' + path.join(TMP, 'chrome-cache'), '--force-gpu-mem-available-mb=6000',
      '--window-size=1280,720',
    ],
    defaultViewport: { width: 1280, height: 720 },
  });
  const t0 = Date.now();
  try {
    const page = await browser.newPage();
    page.on('console', (m) => console.log(`[page:${m.type()}] ${m.text()}`));
    page.on('pageerror', (e) => console.log('[page:error]', e.message, e.stack || ''));
    page.on('requestfailed', (r) => console.log('[page:reqfail]', r.url(), r.failure()?.errorText));

    const qs = new URLSearchParams(args.params || '');
    qs.set('mode', 'still');
    if (args.quality) qs.set('quality', args.quality);
    if (args.w) qs.set('w', String(args.w));
    if (args.h) qs.set('h', String(args.h));
    if (args.spp) qs.set('spp', String(args.spp));
    for (const k of ['only', 'skip', 'tod', 'sunEl', 'sunAz']) if (args[k] !== undefined) qs.set(k, String(args[k]));

    const jobs = [];
    let outdir = args.outdir ? path.resolve(args.outdir) : (args.round ? path.join(ROOT, 'cook', 'stills', args.round) : OUT);
    if (args.test) {
      qs.set('test', args.test);
      if (args.view !== undefined) qs.set('view', String(args.view));
      jobs.push({ kind: 'test', view: args.view ?? 0, out: args.out ? path.resolve(args.out) : path.join(outdir, `test_${args.test}_v${args.view ?? 0}.png`) });
    } else {
      let ids = String(args.shot || 'S01');
      if (ids === 'all') ids = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'world', 'shots.json'), 'utf8')).filter((s) => s.still !== false).map((s) => s.id).join(',');
      for (const id of ids.split(',')) jobs.push({ kind: 'shot', id, out: args.out && !ids.includes(',') ? path.resolve(args.out) : path.join(outdir, `${id}.png`) });
    }

    for (const job of jobs) {
      // fresh page per job: every shot builds its own level of detail around its camera
      if (job.kind === 'shot') qs.set('shot', job.id);
      const url = `http://127.0.0.1:${server.port}/index.html?${qs.toString()}`;
      console.log('[render] loading', url);
      const tb = Date.now();
      await page.goto(url, { waitUntil: 'load', timeout: timeoutMs });
      await page.waitForFunction('window.__READY === true || !!window.__RENDER_ERROR', { timeout: timeoutMs, polling: 250 });
      const err0 = await page.evaluate(() => window.__RENDER_ERROR || null);
      if (err0) throw new Error('page error: ' + err0);
      console.log('[render] GPU:', await page.evaluate(() => window.__GPU_INFO || '?'), `| build ${((Date.now() - tb) / 1000).toFixed(1)}s`);
      const t1 = Date.now();
      const dataUrl = await page.evaluate(async (job) => (job.kind === 'shot' ? window.__renderShot(job.id) : window.__renderTest(Number(job.view))), job);
      if (!dataUrl || !String(dataUrl).startsWith('data:image/png')) throw new Error('no image returned for ' + JSON.stringify(job) + ': ' + String(dataUrl).slice(0, 200));
      fs.mkdirSync(path.dirname(job.out), { recursive: true });
      fs.writeFileSync(job.out, Buffer.from(dataUrl.split(',')[1], 'base64'));
      console.log(`[render] wrote ${path.relative(ROOT, job.out)} in ${((Date.now() - t1) / 1000).toFixed(1)}s`);
      if (job.kind === 'shot' && args.round) {
        const ref = findRef(job.id);
        if (ref) {
          const cdir = path.join(ROOT, 'cook', 'compare', args.round);
          fs.mkdirSync(cdir, { recursive: true });
          writeCompare(ref, job.out, path.join(cdir, `${job.id}.jpg`));
        }
      }
      const stats = await page.evaluate(() => window.__STATS || null);
      if (stats) console.log('[render] stats', JSON.stringify(stats));
    }
  } finally {
    await Promise.race([browser.close().catch(() => {}), new Promise((res) => setTimeout(res, 2000))]);
    try { browser.process()?.kill('SIGKILL'); } catch { /* ignore */ }
    await server.close();
    releaseLock();
    if (!args.keep) { try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* locked files */ } }
    console.log(`[render] total ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
}
main().catch((e) => { console.error('[render] FAILED:', e.message); releaseLock(); process.exit(1); });
