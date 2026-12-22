import { devices } from '@playwright/test';
import { test, expect, card, cell } from './fixtures.js';

// On a phone, with real touches (sent through the browser's debugging protocol), so its own scrolling takes part.
const { defaultBrowserType, ...phone } = devices['Pixel 7'];
test.use(phone);

async function finger(page) {
  const cdp = await page.context().newCDPSession(page);
  let at;
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  return {
    down: (x, y) => { at = { x, y }; return send('touchStart', [at]); },
    async to(x, y, steps = 8) {
      const from = at;
      for (let i = 1; i <= steps; i++) {
        at = { x: from.x + ((x - from.x) * i) / steps, y: from.y + ((y - from.y) * i) / steps };
        await send('touchMove', [at]);
        await page.waitForTimeout(16);
      }
    },
    up: () => send('touchEnd', []),
    cancel: () => send('touchCancel', []),
  };
}
const middle = async (locator) => { const b = await locator.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
const titles = async (c) => { await c.locator('.card').first().waitFor(); return c.locator('.card .title').allTextContents(); };
const scrollLeft = (page) => page.locator('.main').evaluate((el) => el.scrollLeft);
const picked = (page) => page.locator('.card.ghost');

test('press and hold picks a card up, and it drops lower in the same stage', async ({ page, ema }) => {
  await ema.open('Tasks');
  const first = cell(page, 0);
  const before = await titles(first);
  expect(before.length).toBeGreaterThan(1);
  const touch = await finger(page);
  await touch.down(...await middle(first.locator('.card').first()));
  await expect(picked(page)).toBeVisible();
  const second = await first.locator('.card').nth(1).boundingBox();
  await touch.to(second.x + second.width / 2, second.y + second.height - 4);
  await touch.up();
  await expect(picked(page)).toHaveCount(0);
  await expect.poll(() => titles(first)).toEqual([before[1], before[0], ...before.slice(2)]);
  await expect(page.getByRole('complementary', { name: 'Card' })).toHaveCount(0); // the drop didn't open it
});

test('held at the edge of the screen, the next stage comes in and takes the card', async ({ page, ema }) => {
  await ema.open('Tasks');
  const [title] = await titles(cell(page, 0));
  const touch = await finger(page);
  await touch.down(...await middle(card(page, title)));
  await expect(picked(page)).toBeVisible();
  const { width } = page.viewportSize();
  const [, y] = await middle(card(page, title));
  await touch.to(width - 8, y);
  await expect.poll(() => scrollLeft(page)).toBeGreaterThan(width / 2);
  await touch.to(width / 2, y);
  await expect(cell(page, 1)).toHaveClass(/\bdrop\b/);
  await touch.up();
  await expect(cell(page, 1).locator('.card').filter({ hasText: title })).toHaveCount(1);
  await expect(cell(page, 0).locator('.card').filter({ hasText: title })).toHaveCount(0);
  await page.reload(); // and it was saved
  await expect(cell(page, 1).locator('.card').filter({ hasText: title })).toHaveCount(1);
});

test('a swipe that starts on a card scrolls, and a tap opens it', async ({ page, ema }) => {
  await ema.open('Tasks');
  const before = await titles(cell(page, 0));
  const touch = await finger(page);
  const [x, y] = await middle(cell(page, 0).locator('.card').first());
  await touch.down(x + 100, y);
  await touch.to(x - 150, y);
  await expect(picked(page)).toHaveCount(0);
  await touch.up();
  await expect.poll(() => scrollLeft(page)).toBeGreaterThan(200);
  expect(await titles(cell(page, 0))).toEqual(before);

  await cell(page, 1).locator('.card').first().tap();
  await expect(page.getByRole('complementary', { name: 'Card' })).toBeVisible();
});

test('a touch the system takes away puts the card back', async ({ page, ema }) => {
  await ema.open('Tasks');
  const before = await titles(cell(page, 0));
  const touch = await finger(page);
  const [x, y] = await middle(cell(page, 0).locator('.card').first());
  await touch.down(x, y);
  await expect(picked(page)).toBeVisible();
  await touch.to(x, y + 120);
  await touch.cancel();
  await expect(picked(page)).toHaveCount(0);
  await expect(page.locator('.dropline, .cell.drop, .card.dragging')).toHaveCount(0);
  await page.reload();
  await expect.poll(() => titles(cell(page, 0))).toEqual(before);
});
