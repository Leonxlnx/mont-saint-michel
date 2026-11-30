// Offline film renderer: one page build per film shot, frames written to disk, resumable.
//
//   node tools/render-video.mjs --shots F01,F02 --w 1920 --h 1080 --spp 24 --out frames/test
//   node tools/render-video.mjs --shots all --w 3840 --h 2160 --spp 40 --out D:/fabletests5.2/test1/frames/final
//   node tools/render-video.mjs --shots F05 --from 0 --to 30 --every 10   (sparse test frames)
// Frames: <out>/<shotId>/f_00000.png (local frame index within the shot). Existing frames are skipped.
// Film shots are entries in src/world/shots.json with a `film` block: { dur, keys:[{t,pos,target,fov}], start, ... }.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(ROOT, '.cache', 'tmp');
fs.mkdirSync(TMP, { recursive: true });
const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const k = process.argv[i]; if (!k.startsWith('--')) continue;
  const n = process.argv[i + 1]; if (n === undefined || n.startsWith('--')) args[k.slice(2)] = true; else { args[k.slice(2)] = n; i++; }
}
const FPS = Number(args.fps || 30);
const W = Number(args.w || 1920), H = Number(args.h || 1080);
const OUTDIR = path.resolve(args.out || path.join(ROOT, 'frames', 'test'));
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const shots = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'world', 'shots.json'), 'utf8'));
let ids = String(args.shots || 'all');
const filmShots = shots.filter((s) => s.film);
const list = ids === 'all' ? filmShots : ids.split(',').map((id) => shots.find((s) => s.id === id)).filter(Boolean);
const LOCK = path.join(ROOT, 'out', '.gpu.lock.0');

async function lock() {
  fs.mkdirSync(path.dirname(LOCK), { recursive: true });
  for (;;) {
    try { const fd = fs.openSync(LOCK, 'wx'); fs.writeSync(fd, JSON.stringify({ pid: process.pid, time: Date.now(), args: 'render-video' })); fs.closeSync(fd); return; } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      try { const info = JSON.parse(fs.readFileSync(LOCK, 'utf8')); process.kill(info.pid, 0); } catch { fs.rmSync(LOCK, { force: true }); }
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}
const unlock = () => { try { const info = JSON.parse(fs.readFileSync(LOCK, 'utf8')); if (info.pid === process.pid) fs.rmSync(LOCK, { force: true }); } catch { /* */ } };
process.on('exit', unlock);
process.on('SIGINT', () => { unlock(); process.exit(130); });

async function main() {
  const server = await startServer(0);
  const log = fs.createWriteStream(path.join(OUTDIR + '.log'), { flags: 'a' });
  fs.mkdirSync(OUTDIR, { recursive: true });
  const say = (...a) => { const s = a.join(' '); console.log(s); log.write(new Date().toISOString() + ' ' + s + '\n'); };
  for (const shot of list) {
    const dir = path.join(OUTDIR, shot.id); fs.mkdirSync(dir, { recursive: true });
    const n = Math.round(shot.film.dur * FPS);
    const from = Number(args.from || 0), to = Math.min(Number(args.to ?? n - 1), n - 1), every = Number(args.every || 1);
    const todo = [];
    for (let f = from; f <= to; f += every) if (!fs.existsSync(path.join(dir, `f_${String(f).padStart(5, '0')}.png`))) todo.push(f);
    if (!todo.length) { say(`[video] ${shot.id} complete`); continue; }
    await lock();
    const profile = path.join(TMP, 'chrome-video-' + process.pid);
    const browser = await puppeteer.launch({
      executablePath: CHROME, headless: true, userDataDir: profile, protocolTimeout: 3600000, env: { ...process.env, TEMP: TMP, TMP },
      args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--disable-gpu-watchdog', '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--js-flags=--max-old-space-size=16384', '--no-sandbox',
        '--disk-cache-dir=' + path.join(TMP, 'chrome-cache'), '--force-gpu-mem-available-mb=6000', '--window-size=1280,720'],
      defaultViewport: { width: 1280, height: 720 },
    });
    try {
      const page = await browser.newPage();
      page.on('console', (m) => { const t = m.text(); if (!t.includes('X4122')) say(`[page:${m.type()}] ${t.slice(0, 400)}`); });
      page.on('pageerror', (e) => say('[page:error]', e.message));
      const qs = new URLSearchParams(args.params || '');
      qs.set('mode', 'film'); qs.set('shot', shot.id); qs.set('w', String(W)); qs.set('h', String(H)); qs.set('quality', args.quality || 'final');
      if (args.spp) qs.set('spp', String(args.spp));
      const t0 = Date.now();
      await page.goto(`http://127.0.0.1:${server.port}/index.html?${qs}`, { waitUntil: 'load', timeout: 3600000 });
      await page.waitForFunction('window.__READY === true || !!window.__RENDER_ERROR', { timeout: 3600000, polling: 500 });
      const err = await page.evaluate(() => window.__RENDER_ERROR || null);
      if (err) throw new Error(err);
      say(`[video] ${shot.id} built in ${((Date.now() - t0) / 1000).toFixed(1)}s, ${todo.length} frames to render`);
      for (const f of todo) {
        const t1 = Date.now();
        const tLocal = f / FPS;
        const url = await page.evaluate(async (id, t, f, spp, shutter) => window.__renderFilmFrame(id, t, f, { spp, shutter }), shot.id, tLocal, f + (shot.film.start || 0) * FPS, args.spp ? Number(args.spp) : undefined, args.shutter !== undefined ? Number(args.shutter) : 0.5);
        fs.writeFileSync(path.join(dir, `f_${String(f).padStart(5, '0')}.png`), Buffer.from(url.split(',')[1], 'base64'));
        say(`[video] ${shot.id} f${f}/${n - 1} ${((Date.now() - t1) / 1000).toFixed(2)}s`);
      }
    } finally {
      await Promise.race([browser.close().catch(() => {}), new Promise((r) => setTimeout(r, 2000))]);
      try { browser.process()?.kill('SIGKILL'); } catch { /* */ }
      unlock();
      try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* */ }
    }
  }
  await server.close();
  log.end();
}
main().catch((e) => { console.error('[video] FAILED', e.message); unlock(); process.exit(1); });
