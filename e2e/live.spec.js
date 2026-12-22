// Live updates: what's on screen follows changes made elsewhere, without getting in the way of what's being done here.
import { test, expect, card, cell } from './fixtures.js';

const board = (ema, name) => ema.core.listBoards('ui').find((b) => b.name === name);
const find = (ema, name, title) => ema.core.listCards('ui', board(ema, name).id, { text: title }).cards[0];
const panelOf = (page) => page.getByRole('complementary', { name: 'Card' });
// The board is drawn before it starts listening: wait for that, so a change isn't simply part of the first load.
const listening = (page) => page.waitForResponse((r) => r.url().endsWith('/events'));
async function open(page, ema, name) {
  const ready = listening(page);
  await ema.open(name);
  await ready;
  await expect(page.locator('.board')).toBeVisible();
}

test('cards added, moved, archived and deleted elsewhere show on the open board', async ({ page, ema }) => {
  await open(page, ema, 'Tasks');
  const { id } = board(ema, 'Tasks');
  const made = ema.core.createCard('some-client', id, { title: 'From a client' });
  await expect(cell(page, 0).locator('.card').first()).toContainText('From a client');
  ema.core.moveCard('some-client', made.id, { stage: 'Done' });
  await expect(cell(page, 3).locator('.card').first()).toContainText('From a client');
  ema.core.archiveCard('some-client', find(ema, 'Tasks', 'Paint the shed').id);
  await expect(card(page, 'Paint the shed')).toHaveCount(0);
  ema.core.deleteCard('some-client', made.id, { confirm: true });
  await expect(card(page, 'From a client')).toHaveCount(0);
  ema.core.updateBoard('some-client', id, { name: 'Jobs' });
  await expect(page.getByRole('button', { name: 'Jobs' })).toBeVisible();
});

test('two browsers: a move in one shows in the other', async ({ page, ema, browser }) => {
  await open(page, ema, 'Tasks');
  const other = await (await browser.newContext({ storageState: await page.context().storageState() })).newPage();
  await other.goto(page.url());
  await card(other, 'Fix the dripping tap').click();
  await panelOf(other).getByLabel('Stage').selectOption('Done');
  await expect(cell(page, 3).locator('.card').filter({ hasText: 'Fix the dripping tap' })).toBeVisible();
  await other.context().close();
});

test('an update leaves the filter being typed, an open menu and the focus alone', async ({ page, ema }) => {
  await open(page, ema, 'Tasks');
  const { id } = board(ema, 'Tasks');
  const filter = page.getByLabel('Filter cards');
  await filter.click();
  await page.keyboard.type('she');
  ema.core.createCard('some-client', id, { title: 'Sweep the shed' });
  await expect(card(page, 'Sweep the shed')).toBeVisible();
  await page.keyboard.type('d');
  await expect(filter).toHaveValue('shed');
  await expect(page.locator('.board .card:visible')).toHaveCount(2);
  await filter.fill('');

  const menu = page.locator('.bswitch .menu');
  await page.getByRole('button', { name: 'Tasks' }).click();
  ema.core.createCard('some-client', id, { title: 'Second' });
  await expect(card(page, 'Second')).toBeVisible();
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('.bsbtn').click();

  await card(page, 'Clear the gutters').focus();
  ema.core.createCard('some-client', id, { title: 'Third' });
  await expect(card(page, 'Third')).toBeVisible();
  await expect(card(page, 'Clear the gutters')).toBeFocused();
});

test('a card being dragged stays in hand, and the board catches up afterwards', async ({ page, ema }) => {
  await open(page, ema, 'Tasks');
  const from = await card(page, 'Clear the gutters').boundingBox();
  const to = await cell(page, 1).boundingBox();
  await page.mouse.move(from.x + 40, from.y + 12);
  await page.mouse.down();
  await page.mouse.move(to.x + 60, to.y + 20, { steps: 5 });
  ema.core.createCard('some-client', board(ema, 'Tasks').id, { title: 'Meanwhile' });
  await page.waitForTimeout(600);
  await expect(page.locator('.ghost')).toBeVisible();
  await expect(card(page, 'Meanwhile')).toHaveCount(0);
  await page.mouse.up();
  await expect(cell(page, 1).locator('.card').filter({ hasText: 'Clear the gutters' })).toBeVisible();
  await expect(card(page, 'Meanwhile')).toBeVisible();
});

test('an open card follows changes and keeps a half-typed comment; deleted elsewhere, it closes', async ({ page, ema }) => {
  await open(page, ema, 'Tasks');
  await card(page, 'Paint the shed').click();
  const panel = panelOf(page);
  await panel.getByLabel('Add a comment').fill('half a tho');
  const { id } = find(ema, 'Tasks', 'Paint the shed');
  ema.core.commentCard('some-client', id, 'Use the green tin');
  await expect(panel.locator('.comments')).toContainText('Use the green tin');
  await expect(panel.getByLabel('Add a comment')).toHaveValue('half a tho');
  await expect(panel.getByLabel('Add a comment')).toBeFocused();
  ema.core.deleteCard('some-client', id, { confirm: true });
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveText('This card has been deleted');
});

test('a card being edited keeps what was typed and says it changed; Cancel shows it as it is now', async ({ page, ema }) => {
  await open(page, ema, 'Tasks');
  await card(page, 'Paint the shed').click();
  const panel = panelOf(page);
  await panel.getByRole('button', { name: 'Edit' }).click();
  await panel.getByLabel('Title').fill('Paint the shed blue');
  const { id, version } = find(ema, 'Tasks', 'Paint the shed');
  ema.core.updateCard('some-client', id, { title: 'Paint the shed green', version });
  await expect(panel.getByRole('alert')).toContainText('changed since you opened it');
  await expect(panel.getByLabel('Title')).toHaveValue('Paint the shed blue');
  await panel.getByRole('button', { name: 'Cancel' }).click();
  await expect(panel.getByRole('heading', { name: 'Paint the shed green' })).toBeVisible();
});

test('"show more" stays as it was, and a card moved out of it is not shown twice', async ({ page, ema }) => {
  await open(page, ema, 'Issues: web app');
  const done = cell(page, 3, 'Normal');
  await done.getByRole('button', { name: /^Show 5 more/ }).click();
  await expect(done.locator('.card')).toHaveCount(30);
  const id = Number(await done.locator('.card').last().getAttribute('data-id'));
  ema.core.moveCard('some-client', id, { stage: 'Backlog' });
  await expect(cell(page, 0, 'Normal').locator(`.card[data-id="${id}"]`)).toBeVisible();
  await expect(done.locator('.card')).toHaveCount(29);
  await expect(page.locator(`.card[data-id="${id}"]`)).toHaveCount(1);
});

test('a board locked elsewhere asks for its password; one deleted elsewhere is left', async ({ page, ema }) => {
  await open(page, ema, 'Tasks');
  const { id } = board(ema, 'Tasks');
  ema.core.setBoardPassword('ui', id, 'sesame');
  await expect(page.getByLabel('Board password')).toBeVisible();
  await expect(page.locator('.board')).toHaveCount(0);
  const ready = listening(page);
  await page.getByLabel('Board password').fill('sesame');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await ready;
  await expect(card(page, 'Paint the shed')).toBeVisible();
  ema.core.deleteBoard('ui', id, { confirm: true });
  await expect(page.locator('.board')).not.toHaveAttribute('data-id', String(id));
  await expect(page.locator('.board')).toBeVisible();
});

test('a page that loads slowly does not draw over the one asked for after it', async ({ page, ema }) => {
  await open(page, ema, 'Tasks');
  const slow = board(ema, 'Trip planning').id;
  const go = (hash) => page.evaluate((h) => { location.hash = h; }, hash);
  const late = async (route) => { await new Promise((r) => { setTimeout(r, 700); }); await route.continue().catch(() => {}); };
  await page.route(`**/api/boards/${slow}/view*`, late);
  await page.route(`**/api/boards/${slow}`, late);
  for (const [first, then, there] of [
    [`#/b/${slow}`, `#/b/${board(ema, 'Tasks').id}`, page.getByRole('button', { name: 'Tasks' })],
    [`#/b/${slow}`, '#/settings/account', page.getByRole('heading', { name: 'Your account' })],
    [`#/b/${slow}/settings/fields`, `#/b/${board(ema, 'Tasks').id}`, page.getByRole('button', { name: 'Tasks' })],
  ]) {
    const done = page.waitForResponse((r) => r.url().includes(`/api/boards/${slow}`));
    await go(first);
    await page.waitForTimeout(150);
    await go(then);
    await expect(there).toBeVisible();
    await done;
    await page.waitForTimeout(200);
    await expect(there, `${first} came late`).toBeVisible();
  }
});

test('a tick refused because the card had just changed: says so, and shows the card as it is now', async ({ page, ema }) => {
  await open(page, ema, 'Tasks');
  await card(page, 'Paint the shed').click();
  const panel = panelOf(page);
  const { id, version } = find(ema, 'Tasks', 'Paint the shed');
  await page.route('**/api/cards/*/move', async (route) => { // someone else gets there first
    ema.core.updateCard('some-client', id, { title: 'Paint the shed green', version });
    await route.continue();
  });
  await panel.getByLabel('Stage').selectOption('Done');
  await expect(page.getByRole('alert')).toContainText('wasn’t saved');
  await expect(panel.getByRole('heading', { name: 'Paint the shed green' })).toBeVisible();
  await expect(panel.getByLabel('Stage').locator('option:checked')).not.toHaveText('Done');
});
