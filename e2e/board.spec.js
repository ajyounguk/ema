import { test, expect, card, cell, laneOf } from './fixtures.js';

test('show more: loads the rest of a long stage, and keeps it when the board redraws', async ({ page, ema }) => {
  await ema.open('Issues: web app');
  const done = cell(page, 3, 'Normal');
  await expect(done.locator('.card')).toHaveCount(25);
  await done.getByRole('button', { name: 'Show 5 more (5 left)' }).click();
  await expect(done.locator('.card')).toHaveCount(30);
  await expect(done.getByRole('button', { name: /^Show/ })).toHaveCount(0);

  await card(page, 'Upgrade the database driver').click(); // saving a card redraws the board under the panel
  const panel = page.getByRole('complementary', { name: 'Card' });
  await panel.getByRole('button', { name: 'Edit' }).click();
  await panel.getByLabel('Title').fill('Upgrade the database driver again');
  await panel.getByRole('button', { name: 'Save' }).click();
  await expect(card(page, 'Upgrade the database driver again')).toBeVisible();
  await expect(done.locator('.card')).toHaveCount(30);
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
