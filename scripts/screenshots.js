// Retakes docs/screenshots/ from a fresh demo database: starts Ema on a spare port with a temporary data folder, drives
// a headless Edge / Chrome / Chromium over its DevTools protocol, then cleans up. Nothing to install.
// Usage: npm run screenshots                     every picture
//        npm run screenshots -- settings fields  only these
// BROWSER = the browser's path, if it isn't found; SHOTS_PORT = the port for the demo (default 3917).
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(root, 'docs', 'screenshots');
const PORT = process.env.SHOTS_PORT || '3917';
const BASE = `http://localhost:${PORT}`;
const TRIPS = 'Trip planning', ISSUES = 'Issues: web app', TRAIN = 'Steam train over the viaduct';

// Each picture: its height, and the steps that lead to it. All are in the dark theme and 1280 wide, unless it has its own
// width and scale (1.5: sharper, for the README's opening picture). Those with `light` get a <name>-light.png as well: the
// README shows the one that matches the reader's theme. Taken in this order, logged in after the first.
const SHOTS = {
  login: { height: 440, loggedOut: true, steps: () => wait('#auth') },
  board: { height: 760, steps: () => open(TRIPS, '', '.board .card') },
  'new-card': { height: 900, steps: async () => {
    await open(TRIPS, '', '.board .card');
    await run(`document.querySelector('.qadd').click()`);
    await wait('.drawer #dtitle');
    await run(`document.querySelector('#dtitle').value = 'Boat trip to see the seals'; document.activeElement.blur()`);
  } },
  card: { width: 1440, height: 810, scale: 1.5, light: true, steps: () => openCard(TRIPS, TRAIN) },
  issue: { height: 900, steps: () => openCard(ISSUES, 'Checkout fails') },
  settings: { height: 760, light: true, steps: () => open(TRIPS, '/settings/stages', '[data-kind=stages]') },
  fields: { height: 900, steps: async () => {
    await open(TRIPS, '/settings/fields', '[data-kind=fields] .frow');
    await run(`document.querySelector('[data-kind=fields] .frow').click()`);
    await wait('.fedit:not([hidden])');
    await run('document.activeElement.blur()');
  } },
  tokens: { height: 760, steps: async () => {
    await run(`(async () => {
      const boards = await (await fetch('api/boards')).json();
      const have = (await (await fetch('api/tokens')).json()).map((t) => t.name);
      for (const [name, access, board] of [['ci-agent', 'write', ${JSON.stringify(ISSUES)}], ['trip-planner', 'settings', ${JSON.stringify(TRIPS)}]]) {
        if (have.includes(name)) continue;
        const r = await fetch('api/tokens', { method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name, access, boards: [boards.find((b) => b.name === board).id] }) });
        if (!r.ok) throw new Error('token: ' + await r.text());
      }
    })()`);
    await load('#/settings/tokens', '.tokens [data-id]');
  } },
};

const wanted = process.argv.slice(2);
const unknown = wanted.filter((n) => !SHOTS[n]);
if (unknown.length) { console.error(`screenshots: no picture called ${unknown.join(', ')}. There are: ${Object.keys(SHOTS).join(', ')}`); process.exit(1); }

function findBrowser() {
  const list = [process.env.BROWSER,
    ...[process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean)
      .flatMap((d) => [path.join(d, 'Microsoft/Edge/Application/msedge.exe'), path.join(d, 'Google/Chrome/Application/chrome.exe')]),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'];
  const found = list.find((p) => p && fs.existsSync(p));
  if (!found) throw new Error('no Edge, Chrome or Chromium found: set BROWSER to its path');
  return found;
}

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
async function until(what, fn, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { const v = await fn(); if (v) return v; } catch { /* not yet */ }
    await sleep(100);
  }
  throw new Error(`timed out waiting for ${what}`);
}

// ---------- the browser, over CDP ----------
let ws; let nextId = 0; const pending = new Map();
const cdp = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++nextId;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});
async function run(expression) {
  const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}
const wait = (selector) => until(selector, () => run(`!!document.querySelector(${JSON.stringify(selector)})`));
// A full page load each time, so nothing is left over from the picture before. The old page is marked, so that
// waiting can't be satisfied by it.
async function load(hash, selector) {
  await run('window.stale = true');
  await cdp('Page.navigate', { url: `${BASE}/?${++nextId}${hash}` });
  await until('the page to load', () => run('!window.stale && document.readyState === "complete"'));
  await wait(selector);
}
async function open(board, page, selector) {
  const id = await run(`fetch('api/boards').then((r) => r.json()).then((l) => l.find((b) => b.name === ${JSON.stringify(board)}).id)`);
  await load(`#/b/${id}${page}`, selector);
}
// Opens the card whose title starts so; it has to have a comment, the last part of the panel to arrive.
async function openCard(board, title) {
  await open(board, '', '.board .card');
  await run(`[...document.querySelectorAll('.card')].find((c) => c.querySelector('.title').textContent.startsWith(${JSON.stringify(title)})).click()`);
  await wait('.drawer .comments li');
}
const scheme = (value) => cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] });
const viewport = ({ width = 1280, height, scale = 1 }) => cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false });

// ---------- run ----------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ema-shots-'));
const data = path.join(tmp, 'data');
const env = { ...process.env, PORT, EMA_DEMO_URL: BASE, DATA_DIR: data };
let server; let browser;
try {
  const exe = findBrowser();
  if (await fetch(`${BASE}/health`).then(() => true, () => false)) throw new Error(`port ${PORT} is in use: set SHOTS_PORT`);
  fs.mkdirSync(data);
  const seed = spawnSync(process.execPath, ['scripts/demo-seed.js', data], { cwd: root, env, encoding: 'utf8' });
  if (seed.status !== 0) throw new Error(`the demo seed failed: ${seed.stderr}`);
  server = spawn(process.execPath, ['src/server.js'], { cwd: root, env, stdio: ['ignore', 'ignore', 'inherit'] });
  await until('Ema to start', async () => (await fetch(`${BASE}/health`)).ok);

  const profile = path.join(tmp, 'browser');
  browser = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run',
    '--no-default-browser-check', '--hide-scrollbars', '--lang=en-GB', 'about:blank'], { stdio: 'ignore', env: { ...process.env, LANGUAGE: 'en_GB' } });
  const port = await until('the browser', () => fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
  const page = await until('a page', async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page'));
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('no DevTools connection')); });
  ws.onmessage = (m) => {
    const { id, result, error } = JSON.parse(m.data);
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    if (error) p.reject(new Error(error.message)); else p.resolve(result);
  };

  await cdp('Page.enable');
  await scheme('dark');
  await viewport({ height: 760 });
  await cdp('Page.navigate', { url: BASE });
  await wait('#auth');
  let loggedIn = false;
  for (const [name, shot] of Object.entries(SHOTS)) {
    if (wanted.length && !wanted.includes(name)) continue;
    if (!shot.loggedOut && !loggedIn) {
      await run(`fetch('api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ login: 'demo', password: 'password' }) }).then((r) => { if (!r.ok) throw new Error('login failed'); })`);
      loggedIn = true;
    }
    await viewport(shot);
    for (const theme of shot.light ? ['dark', 'light'] : ['dark']) {
      await scheme(theme);
      await shot.steps();
      // Pictures in view loaded, fonts ready, transitions over.
      await until('pictures', () => run(`[...document.images].every((i) => i.complete || i.getBoundingClientRect().top > innerHeight)`));
      await run('document.fonts.ready.then(() => true)');
      await sleep(400);
      const { data: png } = await cdp('Page.captureScreenshot', { format: 'png' });
      const file = `${name}${theme === 'light' ? '-light' : ''}.png`;
      fs.writeFileSync(path.join(OUT, file), Buffer.from(png, 'base64'));
      console.log(`screenshots: ${file}`);
    }
  }
} catch (e) {
  console.error(`screenshots: ${e.message}`);
  process.exitCode = 1;
} finally {
  if (ws?.readyState === WebSocket.OPEN) await Promise.race([cdp('Browser.close').catch(() => {}), sleep(2000)]);
  ws?.close();
  browser?.kill();
  server?.kill();
  await sleep(500);
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { console.error(`screenshots: couldn't delete ${tmp}`); }
}
