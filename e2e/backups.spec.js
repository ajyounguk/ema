// Backup & restore, the JSON export, and starting a new Ema from a backup.
import fs from 'node:fs';
import path from 'node:path';
import { test, expect, LOGIN } from './fixtures.js';

const rows = (page) => page.locator('.backups li[data-name]');
const button = (page, name) => page.getByRole('button', { name, exact: true });
const seedFile = () => path.join(process.env.EMA_E2E_SEED, 'ema.db'); // a plain copy of a database restores too

async function openBackups(page, ema) {
  await ema.open('Tasks', '/settings/stages');
  await expect(page.getByRole('heading', { name: 'Stages', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Backup & restore' }).click();
}
async function confirm(page, name, password = LOGIN.password) {
  const ask = page.getByRole('dialog');
  await ask.getByLabel('Your login password').fill(password);
  await ask.getByRole('button', { name, exact: true }).click();
}
async function logIn(page) {
  await page.getByLabel('Login name').fill(LOGIN.login);
  await page.getByLabel('Password').fill(LOGIN.password);
  await button(page, 'Log in').click();
}

test('back up, change a board, restore: it is back, and so is a copy from before the restore', async ({ page, ema }) => {
  await openBackups(page, ema);
  await expect(page.getByText('No backups yet.')).toBeVisible();
  await button(page, 'Back up now').click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText('Made by you');

  await page.getByRole('link', { name: 'Name & appearance' }).click();
  await page.locator('#board-form [name=name]').fill('Renamed since');
  await button(page, 'Save').click();
  await expect(page.locator('#settings-board option:checked')).toHaveText('Renamed since');

  await page.getByRole('link', { name: 'Backup & restore' }).click();
  await button(page, 'Restore').click();
  await confirm(page, 'Restore', 'not-the-password');
  await expect(page.locator('.toast.error')).toContainText('wrong password');
  await confirm(page, 'Restore');
  await expect(page.getByText('The backup is restored.')).toBeVisible();
  await logIn(page);
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).first()).toContainText('Before a restore');
  await expect(page.locator('#settings-board option', { hasText: 'Renamed since' })).toHaveCount(0);
  await expect(page.locator('#settings-board option', { hasText: 'Tasks' })).toHaveCount(1);
});

test('downloads: a backup and the JSON export, each for the login password; then the backup is deleted', async ({ page, ema }) => {
  await openBackups(page, ema);
  await button(page, 'Back up now').click();
  await button(page, 'Download').click();
  let [file] = await Promise.all([page.waitForEvent('download'), confirm(page, 'Download')]);
  expect(file.suggestedFilename()).toMatch(/^ema-.*-manual\.db$/);
  expect(fs.readFileSync(await file.path()).subarray(0, 15).toString()).toBe('SQLite format 3');

  await button(page, 'Export everything').click();
  [file] = await Promise.all([page.waitForEvent('download'), confirm(page, 'Export')]);
  expect(file.suggestedFilename()).toMatch(/^ema-export-.*\.json$/);
  const out = JSON.parse(fs.readFileSync(await file.path(), 'utf8'));
  expect(out.boards.map((b) => b.board.name)).toEqual(expect.arrayContaining(['Tasks', 'Presents']));

  await button(page, 'Delete').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('No backups yet.')).toBeVisible();
});

test('restoring from a file: what’s in it is shown first, and a wrong file says why', async ({ page, ema }) => {
  await openBackups(page, ema);
  const choose = async (file) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button(page, 'Choose a file').click()]);
    await chooser.setFiles(file);
  };
  await choose({ name: 'export.json', mimeType: 'application/json', buffer: Buffer.from('{ "format": "ema-boards" }') });
  await expect(page.locator('.toast.error')).toContainText('JSON export');
  await choose(seedFile());
  await expect(page.getByRole('dialog').locator('.inside')).toContainText(/\d+ boards, \d+ cards/);
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('heading', { name: 'Backups', exact: true })).toBeVisible();
});

test.describe('a new Ema', () => {
  test.use({ seeded: false });

  test('starts from a backup instead of a new login', async ({ page, ema }) => {
    await page.goto(ema.url);
    await expect(page.getByRole('heading', { name: 'Set up your login' })).toBeVisible();
    await button(page, 'Restore a backup').click();
    await button(page, 'Set up a new login instead').click();
    await button(page, 'Restore a backup').click();
    const choose = async (name, file) => {
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button(page, name).click()]);
      await chooser.setFiles(file);
    };
    await choose('Choose a file', { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
    await expect(page.getByRole('alert')).toContainText('isn’t an Ema backup');
    await choose('Choose a file', seedFile());
    await expect(page.locator('.inside')).toContainText(/\d+ boards, \d+ cards/);
    await button(page, 'Restore').click();
    await expect(page.getByText('The backup is restored.')).toBeVisible();
    await logIn(page);
    await expect(page.locator('.board .card').first()).toBeVisible();
  });
});
