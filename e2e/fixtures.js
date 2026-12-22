// What every browser test starts with: `ema`, its own server on a free port with a fresh copy of the demo boards.
// An uncaught error in the page fails the test, even if everything it looked at was right.
import { test as base, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, closeDb } from '../src/db.js';
import { createCore } from '../src/core.js';
import { createApp } from '../src/app.js';
import { PICTURES } from './seed.js';

export { expect };
export const LOGIN = { login: 'demo', password: 'demo-password' };
const PUBLIC = fileURLToPath(new URL('../public', import.meta.url));

export const test = base.extend({
  ema: async ({ page }, use, testInfo) => {
    const dir = testInfo.outputPath('data');
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(path.join(process.env.EMA_E2E_SEED, 'ema.db'), path.join(dir, 'ema.db'));
    const db = openDb(path.join(dir, 'ema.db'));
    const server = createApp({ core: createCore({ db }) }).listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
    const url = `http://127.0.0.1:${server.address().port}`;

    const errors = [];
    page.on('pageerror', (e) => errors.push(e.stack ?? e.message));
    await page.route(`${PICTURES}/**`, (route) => route.fulfill({ path: path.join(PUBLIC, new URL(route.request().url()).pathname) }));

    await use({
      url,
      // Logs in without the login page, then opens a board, or one of its pages ('/settings').
      async open(name, sub = '') {
        const login = await page.request.post(`${url}/api/auth/login`, { data: LOGIN });
        expect(login.ok(), 'logged in').toBe(true);
        const boards = await (await page.request.get(`${url}/api/boards`)).json();
        await page.goto(`${url}/#/b/${boards.find((b) => b.name === name).id}${sub}`);
      },
    });

    server.closeAllConnections();
    await new Promise((resolve) => { server.close(resolve); });
    closeDb(db);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    expect(errors, 'uncaught errors in the page').toEqual([]);
  },
});

// ---------- finding things on a board ----------
export const card = (page, title) => page.locator('.board .card').filter({ has: page.getByRole('heading', { name: title, exact: true }) });

// The cell where a stage (by its place, from 0) crosses a lane (by its name; leave it out on a board with one lane).
export const cell = (page, stage, lane) => laneOf(page, lane).locator('.cell').nth(stage);
export const laneOf = (page, lane) => {
  const lanes = page.locator('.board .lane');
  return lane ? lanes.filter({ has: page.locator('.lanehead').getByText(lane, { exact: true }) }) : lanes;
};
