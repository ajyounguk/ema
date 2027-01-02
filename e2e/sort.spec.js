import { test, expect, card, cell, laneOf } from './fixtures.js';

const titles = (at) => at.locator('.card .title');
const menu = (page) => page.locator('.sortmenu');
const message = (page) => page.locator('.toast');
async function sortBy(page, button, by, way) {
  await button.click();
  await menu(page).getByLabel('Sort by').selectOption(by);
  await menu(page).getByLabel('Order').selectOption(way);
  await menu(page).getByRole('button', { name: 'Sort' }).click();
}
// Cards of their own in To do on the Tasks board: [title, due], top to bottom.
function fill(ema, cards) {
  const board = ema.core.listBoards('ui').find((b) => b.name === 'Tasks');
  for (const c of ema.core.listCards('ui', board.id, { stage: 'To do' }).cards) ema.core.archiveCard('ui', c.id);
  for (const [title, Due] of cards) ema.core.createCard('ui', board.id, { title, stage: 'To do', index: 999, fields: { Area: 'Inside', ...(Due && { Due }) } });
  return board;
}

test('sorting a stage once: by date with blanks last, undone, and dragging still works', async ({ page, ema }) => {
  fill(ema, [['Loft'], ['Gate', '2027-03-20'], ['Boiler', '2027-01-15']]);
  await ema.open('Tasks');
  const todo = cell(page, 0), button = page.getByRole('button', { name: 'Sort To do' });
  await expect(titles(todo)).toHaveText(['Loft', 'Gate', 'Boiler']);
  await expect(card(page, 'Gate')).toContainText('20/03/2027'); // dates have their year

  await sortBy(page, button, 'Due', 'Earliest first');
  await expect(titles(todo)).toHaveText(['Boiler', 'Gate', 'Loft']);
  await expect(message(page)).toContainText('To do sorted by Due, earliest first');
  await expect(button).toBeFocused();
  await message(page).getByRole('button', { name: 'Undo' }).click();
  await expect(titles(todo)).toHaveText(['Loft', 'Gate', 'Boiler']);
  await expect(message(page)).toHaveText('To do is back in the order it was');

  await sortBy(page, button, 'Title', 'Z–A');
  await expect(titles(todo)).toHaveText(['Loft', 'Gate', 'Boiler']);
  await expect(message(page)).toHaveText('To do is already in that order');

  await sortBy(page, button, 'Title', 'A–Z');
  await expect(titles(todo)).toHaveText(['Boiler', 'Gate', 'Loft']);
  await expect(message(page).getByRole('button', { name: 'Undo' })).toBeVisible();
  const from = await card(page, 'Loft').boundingBox(), to = await card(page, 'Boiler').boundingBox();
  await page.mouse.move(from.x + 60, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(to.x + 60, to.y + 4, { steps: 8 });
  await page.mouse.up();
  await expect(titles(todo)).toHaveText(['Loft', 'Boiler', 'Gate']);
  await expect(message(page)).toHaveCount(0); // a card has moved since: no more undo
});

test('the sort menu: what it offers, how it closes, and it stays open when the board changes elsewhere', async ({ page, ema }) => {
  const board = fill(ema, [['One'], ['Two']]);
  await ema.open('Tasks');
  const button = page.getByRole('button', { name: 'Sort To do' });
  await expect(page.getByRole('button', { name: 'Sort Doing' })).toBeDisabled(); // a single card
  await button.click();
  await expect(menu(page).getByLabel('Sort by').locator('option')).toHaveText(['Title', 'Date added', 'Area', 'Due', 'Effort']);
  await menu(page).getByLabel('Sort by').selectOption('Date added');
  await expect(menu(page).getByLabel('Order').locator('option')).toHaveText(['Newest first', 'Oldest first']);
  await menu(page).getByLabel('Sort by').selectOption('Effort');
  await expect(menu(page).getByLabel('Order').locator('option')).toHaveText(['S first', 'L first']);

  ema.core.createCard('tidier', board.id, { title: 'Three', stage: 'To do' });
  await expect(card(page, 'Three')).toBeVisible();
  await expect(menu(page).getByLabel('Sort by')).toHaveValue('4');
  await expect(button).toHaveAttribute('aria-expanded', 'true');

  await page.keyboard.press('Escape');
  await expect(menu(page)).toHaveCount(0);
  await expect(button).toBeFocused();
  await button.click();
  await button.click(); // again closes it
  await expect(menu(page)).toHaveCount(0);
  await button.click();
  await page.locator('.top .note').click();
  await expect(menu(page)).toHaveCount(0);
});

test('a sort takes in the cards behind "show more", in its own lane only', async ({ page, ema }) => {
  await ema.open('Issues: web app');
  const done = cell(page, 3, 'Normal');
  await expect(done.locator('.card')).toHaveCount(60);
  const { id } = ema.core.listBoards('ui').find((b) => b.name === 'Issues: web app');
  const last = ema.core.listCards('ui', id, { stage: 'Done', lane: 'Normal', limit: 200 }).cards.at(-1);
  ema.core.updateCard('ui', last.id, { title: 'AAA', version: last.version });
  await expect(card(page, 'AAA')).toHaveCount(0);

  await sortBy(page, laneOf(page, 'Normal').getByRole('button', { name: 'Sort Done' }), 'Title', 'A–Z');
  await expect(titles(done).first()).toHaveText('AAA');
  await expect(done.locator('.card')).toHaveCount(60);
});

test('on a phone the sort menu fits the screen', async ({ page, ema }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await ema.open('Tasks');
  await page.getByRole('button', { name: 'Sort To do' }).click();
  const box = await menu(page).boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  await menu(page).getByRole('button', { name: 'Sort' }).click();
  await expect(titles(cell(page, 0))).toHaveText(['Clear the gutters', 'Fix the dripping tap']);
});
