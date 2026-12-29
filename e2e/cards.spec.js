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
  await expect(done.locator('.card')).toHaveCount(60);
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

test('dragging among cards side by side: the line stands between two cards, and the card lands there', async ({ page, ema }) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
  await ema.open('Tasks');
  const id = (await (await page.request.get(`${ema.url}/api/boards`)).json()).find((b) => b.name === 'Tasks').id;
  for (let i = 5; i > 0; i--) ema.core.createCard('some-client', id, { title: `Card ${i}`, stage: 'Done' });
  ema.core.updateStage('ui', id, 'Done', { cardsPerRow: 3 });
  const done = cell(page, 3), cards = done.locator('.card'), line = done.locator('.dropline.between');
  const titles = () => done.locator('.card .title').allTextContents();
  const [a, b, c, d, e] = [1, 2, 3, 4, 5].map((i) => `Card ${i}`), alarm = 'Replace the smoke alarm battery';
  await expect.poll(titles).toEqual([a, b, c, d, e, alarm]);
  await expect(done).toHaveClass(/\bacross\b/);
  const at = async (title) => cards.filter({ has: page.getByRole('heading', { name: title, exact: true }) }).boundingBox();
  // Drags a card to a place on another one, from its left (0) to its right (1), and gives where the line stood.
  async function drag(from, title, x) {
    await card(page, from).hover();
    await page.mouse.down();
    const to = await at(title);
    await page.mouse.move(to.x + to.width * x, to.y + to.height / 2, { steps: 6 });
    await expect(line).toBeVisible();
    const box = await line.boundingBox();
    expect(box.height).toBeCloseTo(to.height, 0);
    await page.mouse.up();
    return { line: box.x + box.width / 2, to };
  }
  let r = await drag(e, b, 0.2); // up a row, left of the 2nd
  expect(Math.abs(r.line - r.to.x)).toBeLessThan(6);
  await expect.poll(titles).toEqual([a, e, b, c, d, alarm]);
  r = await drag(a, b, 0.9); // to the end of its own row: the line is there, not at the start of the next
  expect(Math.abs(r.line - r.to.x - r.to.width)).toBeLessThan(6);
  await expect.poll(titles).toEqual([e, b, a, c, d, alarm]);
  await drag('Clear the gutters', alarm, 0.9); // from another stage, after the last
  await expect.poll(titles).toEqual([e, b, a, c, d, alarm, 'Clear the gutters']);

  await card(page, e).hover(); // and out to a stage with one per row: the line lies flat again
  await page.mouse.down();
  const shed = await card(page, 'Paint the shed').boundingBox();
  await page.mouse.move(shed.x + 40, shed.y + 5, { steps: 6 });
  const flat = await cell(page, 2).locator('.dropline').boundingBox();
  expect(flat.width).toBeGreaterThan(10 * flat.height);
  await page.mouse.up();
  await expect.poll(() => cell(page, 2).locator('.card .title').allTextContents()).toEqual([e, 'Paint the shed']);
});

test('a card opens to be read: formatted text, no empty fields, and ticks and moves save straight away', async ({ page, ema }) => {
  await ema.open('Trip planning');
  await card(page, 'Ride the old hill tram').click();
  const panel = page.getByRole('complementary', { name: 'Card' });
  await expect(panel.getByRole('heading', { name: 'Ride the old hill tram' })).toBeVisible();
  await expect(panel.locator('.md b')).toHaveText('early');
  await expect(panel.locator('.cpic')).toBeVisible();
  await expect(panel).not.toContainText('tram.jpg');
  await expect(panel.locator('.vals dt')).toHaveText(['Type', 'Cost', 'Paid', 'Suggested by']); // Date and the link are empty
  await expect(panel.getByRole('button', { name: 'Save' })).toHaveCount(0);

  await panel.getByPlaceholder('Add a comment').fill('Half a thought');
  await panel.getByLabel('Paid').check();
  await expect(card(page, 'Ride the old hill tram')).toContainText('✓ Paid');
  await panel.getByLabel('Stage').selectOption('Planned');
  await expect(cell(page, 1, 'City weekend').locator('.card .title')).toContainText(['Ride the old hill tram']);
  await expect(panel.locator('.pill.stage > span')).toHaveText('Planned');
  await expect(panel.getByPlaceholder('Add a comment')).toHaveValue('Half a thought');

  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await card(page, 'Hire car for five days').click();
  await panel.getByLabel('Phone mount').check();
  await expect(card(page, 'Hire car for five days')).toContainText('1/3');
  await expect(panel.getByLabel('Phone mount')).toBeChecked();
});

test('editing a card: nothing changes until Save, and Cancel or Esc goes back to the card', async ({ page, ema }) => {
  await ema.open('Trip planning');
  await card(page, 'Castle on the hill').click();
  const panel = page.getByRole('complementary', { name: 'Card' });
  const edit = panel.getByRole('button', { name: 'Edit' }), save = panel.getByRole('button', { name: 'Save' });

  await edit.click();
  await expect(save).toBeDisabled();
  await panel.getByLabel('Title').fill('Another castle');
  await panel.getByLabel('Stage').selectOption('Booked');
  await panel.getByRole('button', { name: 'Cancel' }).click();
  await expect(panel.getByRole('heading', { name: 'Castle on the hill' })).toBeVisible();
  await expect(panel.locator('.pill.stage > span')).toHaveText('Ideas');

  await edit.click();
  await panel.getByLabel('Cost').fill('15');
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click(); // keep editing
  await expect(panel.getByLabel('Cost')).toHaveValue('15');

  await panel.getByLabel('Title').fill('Castle at sunset');
  await panel.getByLabel('Stage').selectOption('Planned');
  await panel.getByLabel('Description').fill('Bring **water**.');
  await save.click();
  await expect(panel.getByRole('heading', { name: 'Castle at sunset' })).toBeVisible();
  await expect(panel.locator('.md b')).toHaveText('water');
  await expect(cell(page, 1, 'City weekend').locator('.card').filter({ hasText: 'Castle at sunset' })).toContainText('Cost 15');

  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
});

test('a card changed elsewhere: Save is refused, and Reload shows the new version', async ({ page, ema }) => {
  await ema.open('Trip planning');
  await card(page, 'Castle on the hill').click();
  const panel = page.getByRole('complementary', { name: 'Card' });
  await panel.getByRole('button', { name: 'Edit' }).click();
  await panel.getByLabel('Title').fill('Mine');
  await page.evaluate(async () => { // someone else gets there first
    const id = location.hash.split('/').pop();
    const { version } = await (await fetch(`api/cards/${id}`)).json();
    await fetch(`api/cards/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'Theirs', version }) });
  });
  await panel.getByRole('button', { name: 'Save' }).click();
  await expect(panel.getByRole('alert')).toContainText('This card changed');
  await expect(panel.getByLabel('Title')).toHaveValue('Mine');
  await panel.getByRole('button', { name: 'Reload it' }).click();
  await expect(panel.getByRole('heading', { name: 'Theirs' })).toBeVisible();
});

test('the MCP client’s id is shown under the history, not in the form, and survives an edit', async ({ page, ema }) => {
  await ema.open('Issues: web app');
  await card(page, 'Upgrade the database driver').click();
  const panel = page.getByRole('complementary', { name: 'Card' });
  await panel.getByRole('button', { name: 'Edit' }).click();
  await expect(panel).not.toContainText('MCP client');
  await panel.getByLabel('Title').fill('Upgrade the driver');
  await panel.getByRole('button', { name: 'Save' }).click();
  await panel.getByText('History and details').click();
  await expect(panel.getByText('MCP client’s id for this card: WEB-210')).toBeVisible();
});
