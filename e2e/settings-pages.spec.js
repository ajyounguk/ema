// The settings' own frame: the list of pages, the board picker, unsaved edits, reordering by dragging, and the phone layout.
import { test, expect } from './fixtures.js';

const heading = (page, name) => page.locator('.page').getByRole('heading', { name, exact: true });
const picker = (page) => page.locator('#settings-board');
const names = (page) => page.locator('.items .input').evaluateAll((els) => els.map((el) => el.value));
const link = (page, name) => page.getByRole('navigation', { name: 'Settings' }).getByRole('link', { name, exact: true });

test('the cog opens the first page for the board on screen, and every page opens from the list', async ({ page, ema }) => {
  await ema.open('Issues: web app');
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(heading(page, 'Name & appearance')).toBeVisible();
  await expect(picker(page).locator('option:checked')).toHaveText('Issues: web app');
  for (const [name, title] of [['Stages', 'Stages'], ['Card fields', 'Card fields'], ['Lanes', 'Lanes (optional)'], ['Archived cards', 'Archived cards'],
    ['Board password', 'Board password (optional)'], ['History', 'Settings changes'], ['Archive or delete', 'Archive or delete this board'],
    ['Your account', 'Your account'], ['Backup & restore', 'Backups'], ['Archived boards', 'Archived boards'], ['AI rules for this board', 'AI rules for Issues: web app'], ['Access tokens', 'Access tokens']]) {
    await link(page, name).click();
    await expect(heading(page, title)).toBeVisible();
    await expect(link(page, name)).toHaveAttribute('aria-current', 'page');
    await expect(picker(page).locator('option:checked')).toHaveText('Issues: web app');
  }
});

test('the user guide link is last, opens in a new tab and matches the version running', async ({ page, ema }) => {
  await ema.open('Tasks', '/settings/stages');
  const { version } = await (await page.request.get(`${ema.url}/health`)).json();
  const guide = link(page, 'User guide');
  await expect(guide).toHaveAttribute('href', `https://github.com/ajyounguk/ema/blob/v${version}/docs/guide.md`);
  await expect(guide).toHaveAttribute('target', '_blank');
  await expect(page.getByRole('navigation', { name: 'Settings' }).getByRole('link').last()).toHaveText('User guide');
});

test('the board picker keeps the page and changes the board', async ({ page, ema }) => {
  await ema.open('Issues: web app', '/settings/stages');
  await expect.poll(() => names(page)).toContain('In review');
  await picker(page).selectOption({ label: 'Tasks' });
  await expect.poll(() => names(page)).toEqual(['To do', 'This week', 'Doing', 'Done']);
  await expect(heading(page, 'Stages')).toBeVisible();
  await page.getByRole('link', { name: 'Back to board' }).click();
  await expect(page.getByTitle('Switch board')).toHaveText('Tasks');
});

test('picking a board with a password asks for it first, then shows the page', async ({ page, ema }) => {
  await ema.open('Tasks', '/settings/lanes');
  await picker(page).selectOption({ label: 'Presents' });
  await page.getByLabel('Board password').fill('password');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(heading(page, 'Lanes (optional)')).toBeVisible();
  await expect.poll(() => names(page)).toContain('Sam');
});

test('older addresses still work', async ({ page, ema }) => {
  await ema.open('Tasks', '/archive');
  await expect(heading(page, 'Archived cards')).toBeVisible();
  await page.goto(`${ema.url}/#/archived`);
  await expect(heading(page, 'Archived boards')).toBeVisible();
  await page.goto(`${ema.url}/#/tokens`);
  await expect(heading(page, 'Access tokens')).toBeVisible();
});

test('saving the name shows it everywhere; leaving with unsaved edits asks first', async ({ page, ema }) => {
  await ema.open('Tasks', '/settings/name');
  const name = page.locator('#board-form [name=name]'), ask = page.getByRole('dialog');
  await name.fill('Jobs');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(picker(page).locator('option:checked')).toHaveText('Jobs');

  await name.fill('Chores');
  await link(page, 'Stages').click();
  await ask.getByRole('button', { name: 'Cancel' }).click();
  await expect(name).toHaveValue('Chores');
  await expect(page).toHaveURL(/settings\/name$/);

  await picker(page).selectOption({ label: 'Trip planning' });
  await ask.getByRole('button', { name: 'Cancel' }).click();
  await expect(picker(page).locator('option:checked')).toHaveText('Jobs');

  await link(page, 'Stages').click();
  await ask.getByRole('button', { name: 'Discard' }).click();
  await expect(heading(page, 'Stages')).toBeVisible();
  await link(page, 'Name & appearance').click();
  await expect(name).toHaveValue('Jobs');
});

test('Esc goes back to the board, asking first if there are unsaved edits', async ({ page, ema }) => {
  await ema.open('Tasks', '/settings/name');
  const name = page.locator('#board-form [name=name]'), ask = page.getByRole('dialog'), onBoard = page.getByTitle('Switch board');
  await name.fill('Chores');
  await page.keyboard.press('Escape');
  await expect(ask).toBeVisible();
  await page.keyboard.press('Escape'); // closes the question, not the settings
  await expect(ask).toBeHidden();
  await expect(name).toHaveValue('Chores');
  await page.keyboard.press('Escape');
  await ask.getByRole('button', { name: 'Discard' }).click();
  await expect(onBoard).toHaveText('Tasks');

  await page.getByRole('link', { name: 'Settings' }).click();
  await link(page, 'Access tokens').click(); // an app page goes back to the same board
  await expect(heading(page, 'Access tokens')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(onBoard).toHaveText('Tasks');
});

test('Esc in a box that saves by itself puts the old text back; the next one leaves', async ({ page, ema }) => {
  await ema.open('Tasks', '/settings/stages');
  const stage = page.locator('.items .input').first();
  await stage.fill('Half a na');
  await page.keyboard.press('Escape');
  await expect(stage).toHaveValue('To do');
  await page.keyboard.press('Escape');
  await expect(page.getByTitle('Switch board')).toHaveText('Tasks');
  await expect(page.locator('.board')).toContainText('To do');
  await expect(page.locator('.board')).not.toContainText('Half a na');
});

test('Esc keeps its other jobs in the settings: an open card, a search, a new token', async ({ page, ema }) => {
  await ema.open('Tasks');
  const { id } = ema.core.listBoards('ui').find((b) => b.name === 'Tasks');
  const c = ema.core.createCard('ui', id, { title: 'Put away for later' });
  ema.core.archiveCard('ui', c.id, { version: c.version });
  await page.getByRole('link', { name: 'Settings' }).click();
  await link(page, 'Archived cards').click();
  const found = page.locator('#list').getByText('Put away for later'), search = page.getByLabel('Search archived cards');
  await found.click();
  await expect(page.locator('.drawer')).toBeVisible();
  // Closing the card draws the page again: typing in the search before that would be lost.
  await Promise.all([page.waitForResponse((r) => r.url().includes('archived=1')), page.keyboard.press('Escape')]);
  await expect(page.locator('.drawer')).toHaveCount(0);
  await expect(heading(page, 'Archived cards')).toBeVisible();

  await search.fill('nothing like this');
  await expect(found).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(search).toHaveValue('');
  await expect(found).toBeVisible();

  await link(page, 'Access tokens').click();
  await page.locator('#new-token [name=name]').fill('a-script');
  await page.getByRole('button', { name: 'Create token' }).click();
  await expect(page.locator('.secret')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  await expect(page.locator('.secret')).toBeVisible();
  await page.getByRole('button', { name: 'Done, hide it' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByTitle('Switch board')).toHaveText('Tasks');
});

test('AI rules: ticking a finished stage saves at once and keeps rules being written', async ({ page, ema }) => {
  await ema.open('Tasks', '/settings/ai-rules');
  const rules = page.getByRole('textbox', { name: 'Rules' }), doing = page.getByRole('checkbox', { name: 'Doing' });
  await rules.fill('- One job per card.');
  await Promise.all([page.waitForResponse((r) => r.request().method() === 'PATCH' && r.ok()), doing.check()]);
  await expect(rules).toHaveValue('- One job per card.');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status')).toHaveText('Saved');
  await page.reload();
  await expect(rules).toHaveValue('- One job per card.');
  await expect(doing).toBeChecked();
});

// Drags the grip of one row to just past the middle of another, and lets go.
async function dragRow(page, rows, from, to, drop = true) {
  const a = await rows.nth(from).locator('.grip').boundingBox(), b = await rows.nth(to).boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + 10, b.y + b.height * (to > from ? 0.8 : 0.2), { steps: 5 });
  if (!drop) await page.keyboard.press('Escape');
  await page.mouse.up();
}

test('dragging reorders stages, down and up, and Esc gives up', async ({ page, ema }) => {
  await ema.open('Issues: web app', '/settings/stages');
  const rows = page.locator('.items > li');
  await expect(rows).toHaveCount(5);
  const before = await names(page);
  await dragRow(page, rows, 0, 2, false);
  await expect(page.locator('li.dragging')).toHaveCount(0);
  await expect(heading(page, 'Stages')).toBeVisible(); // gives up the drag, not the settings
  expect(await names(page)).toEqual(before);
  await dragRow(page, rows, 0, 2);
  await expect.poll(() => names(page)).toEqual([before[1], before[2], before[0], before[3], before[4]]);
  await dragRow(page, rows, 2, 0);
  await expect.poll(() => names(page)).toEqual(before);
});

test('dragging reorders fields, with a retired one left out of the count', async ({ page, ema }) => {
  await ema.open('Issues: web app', '/settings/fields');
  const rows = page.locator('.flist > li'), order = () => page.locator('.flist .fname').allTextContents();
  await expect(rows.first()).toBeVisible();
  const before = await order();
  await rows.nth(1).locator('.frow').click();
  await rows.nth(1).getByRole('button', { name: 'Retire field' }).click();
  await expect(rows).toHaveCount(before.length - 1);
  const live = await order();
  await dragRow(page, rows, 0, 2);
  await expect.poll(order).toEqual([live[1], live[2], live[0], ...live.slice(3)]);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });

  test('the cog opens the list; a page has a way back to it', async ({ page, ema }) => {
    await ema.open('Tasks');
    await page.getByRole('link', { name: 'Settings' }).click();
    await expect(link(page, 'Stages')).toBeVisible();
    await expect(page.locator('.page')).toBeHidden();
    await picker(page).selectOption({ label: 'Issues: web app' });
    await expect(page.locator('.page')).toBeHidden(); // still the list
    await link(page, 'Stages').click();
    await expect(heading(page, 'Stages')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Settings' })).toBeHidden();
    await expect.poll(() => names(page)).toContain('In review');
    await page.getByRole('link', { name: 'All settings' }).click();
    await expect(link(page, 'Stages')).toBeVisible();
  });

  test('a finger drags a stage by its grip', async ({ page, ema }) => {
    await ema.open('Tasks', '/settings/stages');
    const rows = page.locator('.items > li');
    await expect(rows).toHaveCount(4);
    const a = await rows.nth(0).locator('.grip').boundingBox(), b = await rows.nth(1).boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: a.x + a.width / 2, y }] });
    const start = a.y + a.height / 2, end = b.y + b.height * 0.8;
    await touch('touchStart', start);
    for (let i = 1; i <= 5; i++) await touch('touchMove', start + ((end - start) * i) / 5);
    await touch('touchEnd');
    await expect.poll(() => names(page)).toEqual(['This week', 'To do', 'Doing', 'Done']);
  });
});
