import { test, expect, card, laneOf } from './fixtures.js';

// Opens a field's editor in board settings and picks a colour, waiting until the redrawn page shows it as picked.
async function pickColour(page, field, colour) {
  const row = page.locator('.flist > li').filter({ has: page.locator('.fname').getByText(field, { exact: true }) });
  const line = row.locator('.frow'), swatch = row.getByRole('button', { name: colour, exact: true });
  if (await line.getAttribute('aria-expanded') === 'false') await line.click(); // stays open from the time before
  await swatch.click();
  await expect(swatch).toHaveAttribute('aria-pressed', 'true');
}
const toBoard = (page) => page.getByRole('link', { name: 'Back to board' }).click();
// The actual colour a palette entry (--c1 to --c7) comes out as on this page.
const palette = (page, n) => page.evaluate((i) => {
  const el = document.body.appendChild(document.createElement('i'));
  el.style.color = `var(--c${i})`;
  const { color } = getComputedStyle(el);
  el.remove();
  return color;
}, n);

test("a field's colour shows on its chips, and Grey takes it off", async ({ page, ema }) => {
  await ema.open('Tasks', '/settings/fields');
  await pickColour(page, 'Effort', 'Every chip in colour 5');
  await toBoard(page);
  const chip = card(page, 'Clear the gutters').locator('.chip', { hasText: /^M$/ });
  await expect(chip).toHaveCSS('color', await palette(page, 5));

  await page.goBack();
  await pickColour(page, 'Effort', 'Grey: no colour');
  await toBoard(page);
  await expect(chip).toBeVisible();
  await expect(chip).not.toHaveClass(/tint/);
});

test("on a board with one lane, the first select's colour is the card's stripe and label, and Grey takes it off", async ({ page, ema }) => {
  await ema.open('Tasks', '/settings/fields');
  await pickColour(page, 'Area', 'Every chip in colour 3');
  await toBoard(page);
  const garden = card(page, 'Clear the gutters'), car = card(page, 'Book the car service');
  const c3 = await palette(page, 3);
  for (const c of [garden, car]) { // one colour for the field, whatever the option
    await expect(c).toHaveCSS('border-left-color', c3);
    await expect(c.locator('.chip.lead')).toHaveCSS('color', c3);
  }

  await page.goBack();
  await pickColour(page, 'Area', 'Each option its own colour');
  await toBoard(page);
  await expect(garden).toHaveCSS('border-left-color', await palette(page, 2)); // Garden is the second option
  await expect(car).toHaveCSS('border-left-color', c3); // Car the third

  await page.goBack();
  await pickColour(page, 'Area', 'Grey: no colour');
  await toBoard(page);
  await expect(garden.locator('.chip.lead')).toHaveText('Garden');
  const plain = await garden.evaluate((el) => getComputedStyle(el).borderTopColor);
  await expect(garden).toHaveCSS('border-left-color', plain);
});

test('adding a lane: it starts empty, and the lane headers appear', async ({ page, ema }) => {
  await ema.open('Tasks');
  await expect(card(page, 'Paint the shed')).toBeVisible();
  await expect(page.locator('.lanehead')).toHaveCount(0);

  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('link', { name: 'Lanes' }).click();
  await page.getByPlaceholder('New lane').fill('Allotment');
  await page.getByRole('button', { name: 'Add lane' }).click();
  await expect(page.getByRole('textbox', { name: 'Lane name' })).toHaveCount(2);
  await toBoard(page);

  await expect(page.locator('.lanehead > span:first-child')).toHaveText(['Main', 'Allotment']);
  await expect(laneOf(page, 'Main').locator('.card')).toHaveCount(5);
  await expect(laneOf(page, 'Allotment').locator('.card')).toHaveCount(0);
});
