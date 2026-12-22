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
