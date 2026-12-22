import { test, expect, card, cell, laneOf } from './fixtures.js';

test('adding a card on a board with a required field: says what is missing, then adds it where the + was', async ({ page, ema }) => {
  await ema.open('Trip planning');
  await laneOf(page, 'Highlands road trip').getByRole('button', { name: 'Add a card to Planned' }).click();
  const panel = page.getByRole('complementary', { name: 'Card' });
  const add = panel.getByRole('button', { name: 'Add card' });

  await add.click();
  await expect(page.getByRole('status')).toHaveText('Still needed: a title, Type');

  await panel.getByLabel('Title').fill('Picnic by the falls');
  await add.click();
  await expect(page.getByRole('status')).toHaveText('Still needed: Type');
  await expect(card(page, 'Picnic by the falls')).toHaveCount(0);

  await panel.locator('.dfields > div').first().getByRole('combobox').selectOption('Food');
  await add.click();
  await expect(panel).toHaveCount(0);
  const made = cell(page, 1, 'Highlands road trip').locator('.card').first(); // at the top of the stage
  await expect(made.getByRole('heading')).toHaveText('Picnic by the falls');
  await expect(made.locator('.chip')).toHaveText('Food');
});

test('dragging a card in a lower lane moves it and leaves the board scrolled there', async ({ page, ema }) => {
  const LANE = 'Spring in the mountains', CARD = 'Noodle bar near the station';
  await page.setViewportSize({ width: 1280, height: 600 });
  await ema.open('Trip planning');
  await expect(cell(page, 1, LANE).locator('.card')).toHaveCount(1);

  const main = page.locator('.main');
  const scrollTop = () => main.evaluate((el) => el.scrollTop);
  await laneOf(page, LANE).evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await expect.poll(scrollTop).toBeGreaterThan(200);
  await expect(card(page, CARD)).toBeInViewport({ ratio: 1 });
  const before = await scrollTop();

  await card(page, CARD).dragTo(cell(page, 2, LANE));
  await expect(cell(page, 2, LANE).locator('.card')).toHaveCount(1); // Booked was empty: the board has redrawn
  await expect(cell(page, 1, LANE).locator('.card')).toHaveCount(0);
  expect(await scrollTop()).toBe(before);

  await page.reload(); // and it was saved
  await expect(cell(page, 2, LANE).locator('.card').getByRole('heading')).toHaveText(CARD);
});

test('dragging with the mouse: Esc gives up, and a drop between filtered cards keeps the hidden ones in order', async ({ page, ema }) => {
  await ema.open('Issues: web app');
  const done = cell(page, 3, 'Normal');
  const titles = () => done.locator('.card .title').allTextContents();
  await expect(done.locator('.card')).toHaveCount(25);
  const before = await titles();
  const panel = page.getByRole('complementary', { name: 'Card' });
  const grab = async (el) => { await el.scrollIntoViewIfNeeded(); await el.hover(); await page.mouse.down(); };
  const ghost = page.locator('.card.ghost');

  await grab(done.locator('.card').first());
  const box = await done.locator('.card').nth(2).boundingBox();
  await page.mouse.move(box.x + 40, box.y + box.height - 3, { steps: 4 });
  await expect(ghost).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(ghost).toHaveCount(0);
  await page.mouse.up();
  await expect(panel).toHaveCount(0);
  expect(await titles()).toEqual(before);

  // Only the 1st and the 5th card shown: dropping the 1st below the 5th puts it right after it.
  await done.locator('.card').evaluateAll((els) => els.forEach((el, i) => { el.hidden = i !== 0 && i !== 4; }));
  await grab(done.locator('.card').first());
  const fifth = await done.locator('.card').nth(4).boundingBox();
  await page.mouse.move(fifth.x + 40, fifth.y + fifth.height - 3, { steps: 4 });
  await page.mouse.up();
  await expect.poll(titles).toEqual([...before.slice(1, 5), before[0], ...before.slice(5)]);
});
