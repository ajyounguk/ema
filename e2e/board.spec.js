import { test, expect, card, cell, laneOf } from './fixtures.js';

test('show more: loads the rest of a long stage, and keeps it when the board redraws', async ({ page, ema }) => {
  await ema.open('Issues: web app');
  const done = cell(page, 3, 'Normal');
  await expect(done.locator('.card')).toHaveCount(60);
  await done.getByRole('button', { name: 'Show 5 more (5 left)' }).click();
  await expect(done.locator('.card')).toHaveCount(65);
  await expect(done.getByRole('button', { name: /^Show/ })).toHaveCount(0);

  await card(page, 'Upgrade the database driver').click(); // saving a card redraws the board under the panel
  const panel = page.getByRole('complementary', { name: 'Card' });
  await panel.getByRole('button', { name: 'Edit' }).click();
  await panel.getByLabel('Title').fill('Upgrade the database driver again');
  await panel.getByRole('button', { name: 'Save' }).click();
  await expect(card(page, 'Upgrade the database driver again')).toBeVisible();
  await expect(done.locator('.card')).toHaveCount(65);
});

test('the lane filter: one lane or all, from the picker and with [ and ]', async ({ page, ema }) => {
  await ema.open('Trip planning');
  const heads = page.locator('.lanehead > span:first-child');
  const ALL = ['City weekend', 'Highlands road trip', 'Spring in the mountains'];
  await expect(heads).toHaveText(ALL);

  await page.getByLabel('Lane:').selectOption('Highlands road trip');
  await expect(heads).toHaveText(['Highlands road trip']);
  await expect(card(page, 'Hire car for five days')).toBeVisible();
  await expect(card(page, 'Castle on the hill')).toHaveCount(0);

  await page.locator('.lanehead').click(); // off the picker, so the keys go to the board
  await page.keyboard.press(']');
  await expect(heads).toHaveText(['Spring in the mountains']);
  for (let i = 0; i < 3; i++) await page.keyboard.press('[');
  await expect(heads).toHaveText(ALL);
});

test('the text filter hides other cards, and still holds after the board redraws', async ({ page, ema }) => {
  await ema.open('Tasks');
  await page.getByLabel('Filter cards').fill('shed');
  await expect(page.locator('.board .card:visible')).toHaveCount(1);

  await card(page, 'Paint the shed').click();
  const panel = page.getByRole('complementary', { name: 'Card' });
  await panel.getByLabel('Stage').selectOption('Done');
  await expect(cell(page, 3).locator('.card:visible').getByRole('heading')).toHaveText('Paint the shed');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(page.locator('.board .card:visible')).toHaveCount(1);
});

test('card sizes: a stage of small cards is a list, and the filter still finds what they leave out', async ({ page, ema }) => {
  await ema.open('Tasks', '/settings/fields');
  const small = (field) => page.getByRole('checkbox', { name: `${field} on small cards` });
  for (const field of ['Due', 'Effort', 'Steps']) {
    await small(field).uncheck();
    await expect(small(field)).not.toBeChecked();
  }
  await page.getByRole('link', { name: 'Stages' }).click();
  const size = page.getByLabel('Card size in To do');
  await expect(page.locator('.titles')).toContainText('Card size board: Medium');
  await size.selectOption('Small');
  await expect(size).toHaveValue('small');
  await page.getByRole('link', { name: 'Back to board' }).click();

  const gutters = card(page, 'Clear the gutters'), shed = card(page, 'Paint the shed'); // the shed is in Doing: the board's size
  await expect(gutters).toHaveClass(/\bline\b/);
  await expect(gutters.locator('.face')).toHaveText('Garden');
  expect(await gutters.evaluate((el) => el.offsetHeight)).toBeLessThan(35);
  await expect(shed).not.toHaveClass(/\bline\b/);
  await expect(shed.locator('.face')).toContainText('2/4');
  await page.getByLabel('Filter cards').fill('m'); // its Effort, which small cards leave out here
  await expect(gutters).toBeVisible();

  await page.goBack(); // a second field, and small cards are cards again
  await page.getByRole('link', { name: 'Card fields' }).click();
  await small('Effort').check();
  await expect(small('Effort')).toBeFocused(); // the page is redrawn, but the keyboard stays where it was
  await page.getByRole('link', { name: 'Back to board' }).click();
  await expect(gutters).toBeVisible();
  await expect(gutters).not.toHaveClass(/\bline\b/);
});

test('cards per row: side by side in a wider stage, fewer when there is no room, one on a phone', async ({ page, ema }) => {
  await page.setViewportSize({ width: 1920, height: 900 });
  await ema.open('Issues: web app', '/settings/stages');
  const per = page.getByLabel('Cards per row in Done');
  await expect(per).toHaveValue('1');
  await per.selectOption('3');
  await expect(per).toHaveValue('3');
  await page.getByRole('link', { name: 'Back to board' }).click();

  const done = cell(page, 3, 'Normal'), cards = done.locator('.card');
  await expect(cards).toHaveCount(60);
  // How many cards are level with the first, and whether each row is one height.
  const row = () => cards.evaluateAll((els) => {
    const at = els.map((el) => el.getBoundingClientRect()), first = at.filter((r) => r.top === at[0].top);
    return { n: first.length, level: new Set(first.map((r) => Math.round(r.height))).size === 1, min: Math.min(...first.map((r) => r.width)) };
  });
  const width = (c) => c.evaluate((el) => el.getBoundingClientRect().width);
  const fits = () => page.locator('.main').evaluate((el) => el.scrollWidth <= el.clientWidth);
  expect(await row()).toMatchObject({ n: 3, level: true });
  expect((await row()).min).toBeGreaterThanOrEqual(219);
  expect(await width(done)).toBeGreaterThan(2.5 * await width(cell(page, 0, 'Normal')));
  expect(await width(page.locator('.lane').last().locator('.colhead').nth(3))).toBeCloseTo(await width(done), 0);
  expect(await fits()).toBe(true);
  const more = await done.getByRole('button', { name: 'Show 5 more (5 left)' }).boundingBox();
  expect(more.width).toBeGreaterThan(2 * (await row()).min); // on a line of its own

  await page.setViewportSize({ width: 1520, height: 900 }); // room for two
  await expect.poll(async () => (await row()).n).toBe(2);
  expect(await fits()).toBe(true);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect.poll(async () => (await row()).n).toBe(1);
  await page.setViewportSize({ width: 740, height: 900 }); // the phone layout: one, though two would fit
  await expect.poll(async () => (await row()).n).toBe(1);
});

test('the picture is as big as its field says, whatever the card size', async ({ page, ema }) => {
  await ema.open('Trip planning', '/settings/fields');
  await page.locator('.frow').filter({ hasText: 'Photo' }).click();
  const size = page.getByLabel('Picture size'), thumb = card(page, 'Wild swim at the loch').locator('.thumb');
  const width = () => thumb.evaluate((el) => el.offsetWidth);
  await size.selectOption('small');
  await expect(size).toHaveValue('small');
  await page.getByRole('link', { name: 'Back to board' }).click();
  await expect(thumb).toBeVisible();
  expect(await width()).toBe(40);
  await page.goBack();
  await size.selectOption('large');
  await expect(size).toHaveValue('large');
  await page.getByRole('link', { name: 'Back to board' }).click();
  await expect(thumb).toBeVisible();
  const card50 = await card(page, 'Wild swim at the loch').evaluate((el) => el.clientWidth / 2);
  expect(await width()).toBeGreaterThan(72);
  expect(await width()).toBeLessThanOrEqual(Math.min(160, card50));
});

test('a card shows its fields in the board\'s order, with a long text between the short ones', async ({ page, ema }) => {
  await ema.open('Trip planning');
  const soup = card(page, 'Dumpling soup by the harbour');
  const blocks = () => soup.locator('.face, .blurb').evaluateAll((els) => els.map((el) => [...(el.matches('.face') ? el.children : [el])].map((x) => x.textContent.split(/[ :]/)[0]).join(' ')));
  await expect.poll(blocks).toEqual(['Food Date Cost', 'Small']);

  await page.goto(page.url().replace(/(\/b\/\d+).*/, '$1/settings/fields'));
  const order = () => page.locator('.flist .fname').allTextContents();
  await page.locator('.frow').filter({ hasText: 'Notes' }).click();
  for (const at of [5, 4, 3]) { // above Packing, Paid, then Cost
    await page.locator('.flist > li').filter({ hasText: 'Notes' }).getByRole('button', { name: 'Move up' }).click();
    await expect.poll(async () => (await order()).indexOf('Notes')).toBe(at);
  }
  await page.getByRole('link', { name: 'Back to board' }).click();
  await expect.poll(blocks).toEqual(['Food Date', 'Small', 'Cost']);

  // The picture stays beside it all, and its height doesn't push the lines apart.
  const box = (sel) => soup.locator(sel).first().boundingBox();
  const [pic, title, first, notes] = [await box('.thumb'), await box('.title'), await box('.face'), await box('.blurb')];
  expect(title.x).toBeGreaterThan(pic.x + pic.width);
  expect(notes.x).toBe(title.x);
  expect(Math.round(first.y - title.y - title.height)).toBe(4);
  expect(Math.round(notes.y - first.y - first.height)).toBe(4);
});

test('archiving a card takes it off the board; the archive opens it and restores it', async ({ page, ema }) => {
  await ema.open('Tasks');
  await card(page, 'Fix the dripping tap').click();
  const panel = page.getByRole('complementary', { name: 'Card' });
  await panel.getByRole('button', { name: 'Archive' }).click();
  await expect(panel).toHaveCount(0);
  await expect(card(page, 'Clear the gutters')).toBeVisible();
  await expect(card(page, 'Fix the dripping tap')).toHaveCount(0);

  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('link', { name: 'Archived cards' }).click();
  const row = page.locator('#list > li').filter({ hasText: 'Fix the dripping tap' });
  await row.locator('.t').click();
  await expect(panel).toContainText('archived');
  await panel.getByRole('button', { name: 'Close' }).click(); // back to the archive, not the board
  await expect(panel).toHaveCount(0);
  await row.getByRole('button', { name: 'Restore' }).click();
  await expect(row).toHaveCount(0);

  await page.getByRole('link', { name: 'Back to board' }).click();
  await expect(cell(page, 0).locator('.card').filter({ hasText: 'Fix the dripping tap' })).toBeVisible();
});

test('a board with a password: asks before showing anything, and locks again', async ({ page, ema }) => {
  await ema.open('Presents');
  const password = page.getByLabel('Board password'), unlock = page.getByRole('button', { name: 'Unlock' });
  await password.fill('not-it');
  await unlock.click();
  await expect(page.getByRole('alert')).not.toBeEmpty();
  await expect(page.locator('.board')).toHaveCount(0);

  await password.fill('password');
  await unlock.click();
  await expect(laneOf(page, 'Sam').locator('.card')).toHaveCount(1);

  await page.getByRole('button', { name: 'Lock' }).click();
  await expect(password).toBeVisible();
  await expect(page.locator('.board')).toHaveCount(0);
});
