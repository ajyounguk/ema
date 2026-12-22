// The one bar at the top: the board's controls are in it on a wide screen, and fold behind a button on a narrow one.
import { test, expect, card, laneOf } from './fixtures.js';

const fold = (page) => page.getByRole('button', { name: 'Filter and view' });
const height = (page) => page.locator('.top').evaluate((el) => el.offsetHeight);
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('.top').scrollWidth <= innerWidth);

test('on a computer: everything is in the bar, and a filter that hides cards lights up', async ({ page, ema }) => {
  await ema.open('Trip planning');
  await expect(fold(page)).toBeHidden();
  await expect(page.locator('.note')).toContainText('Three trips in the making');
  await expect(page.locator('.lanepick')).not.toHaveClass(/\bon\b/);
  await page.getByLabel('Lane:').selectOption('City weekend');
  await expect(page.locator('.lanepick')).toHaveClass(/\bon\b/);
  await page.getByLabel('Filter cards').fill('castle');
  await expect(page.locator('.top .filter')).toHaveClass(/\bon\b/);
  await expect(page.locator('.hiding')).toBeHidden(); // the controls say it themselves
  expect(await height(page)).toBeLessThan(50);
});

test('the bar never runs off the screen, whatever the width or the names', async ({ page, ema }) => {
  await ema.open('Trip planning');
  await expect(page.locator('.board')).toBeVisible();
  await page.locator('.bsbtn span').evaluate((el) => { el.textContent = 'A very long board name that goes on and on, well past what any bar has room for'; });
  await page.locator('.toplink .label').evaluate((el) => { el.textContent = 'somebody-with-a-long-login-name@example.com'; });
  for (const width of [1400, 1101, 1100, 960, 959, 761, 760, 390, 320]) {
    await page.setViewportSize({ width, height: 700 });
    expect(await fits(page), `${width} wide`).toBe(true);
    expect(await height(page), `${width} wide`).toBeLessThan(50);
  }
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });

  test('the controls open from the button, stay open while used, and fold away again', async ({ page, ema }) => {
    await ema.open('Trip planning');
    await expect(page.getByLabel('Lane:')).toBeHidden();
    expect(await height(page)).toBeLessThan(50);

    const cog = page.getByRole('link', { name: 'Settings' });
    const at = await cog.boundingBox();
    await fold(page).tap();
    await expect(fold(page)).toHaveAttribute('aria-expanded', 'true');
    expect(await cog.boundingBox()).toEqual(at); // the bar itself doesn't move
    await page.getByLabel('Lane:').selectOption('City weekend');
    await expect(laneOf(page, 'Highlands road trip')).toHaveCount(0);
    await expect(page.getByLabel('Lane:')).toBeVisible();
    await page.getByRole('button', { name: 'List' }).tap();
    await expect(page.locator('.board')).toHaveClass(/\blist\b/);
    await fold(page).tap();
    await expect(page.getByLabel('Lane:')).toBeHidden();
  });

  test('with the controls folded away, a line says what is showing and clears it', async ({ page, ema }) => {
    await ema.open('Trip planning');
    const line = page.locator('.hiding');
    await expect(line).toBeHidden();
    await fold(page).tap();
    await page.getByLabel('Lane:').selectOption('City weekend');
    await page.getByLabel('Filter cards').fill('castle');
    await expect(line).toBeHidden(); // the open controls show it
    await fold(page).tap();
    await expect(line).toContainText('Only showing');

    await line.getByRole('button', { name: '“castle”' }).tap();
    await expect(line.getByRole('button')).toHaveText(['City weekend']);
    await line.getByRole('button', { name: 'City weekend' }).tap();
    await expect(line).toBeHidden();
    await expect(laneOf(page, 'Highlands road trip')).toBeVisible();
    await expect(page.locator('.board .card[hidden]')).toHaveCount(0);
  });

  test('light / dark is with the controls, and is remembered', async ({ page, ema }) => {
    await ema.open('Tasks');
    await fold(page).tap();
    await page.getByRole('button', { name: 'Dark' }).tap();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expect(card(page, 'Paint the shed')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });
});
