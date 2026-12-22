import { test, expect, card } from './fixtures.js';

const switchBoard = (page) => page.getByTitle('Switch board').click();

test('switching boards from the menu, and the last one opens next time', async ({ page, ema }) => {
  await ema.open('Tasks');
  await switchBoard(page);
  await page.locator('.bswitch').getByRole('link', { name: /^Monitoring findings/ }).click();
  await expect(card(page, 'UPS battery self-test failed')).toBeVisible();
  await expect(page.locator('.bswitch .menu')).toBeHidden();

  await page.goto('about:blank');
  await page.goto(ema.url);
  await expect(card(page, 'UPS battery self-test failed')).toBeVisible();
});

test('a new board opens with its stages, the last one finished', async ({ page, ema }) => {
  await ema.open('Tasks');
  await switchBoard(page);
  await page.getByRole('button', { name: 'New board' }).click();
  await page.getByLabel('Name').fill('Allotment');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByTitle('Switch board')).toHaveText('Allotment');
  await expect(page.locator('.colhead .cname')).toHaveText(['To do', 'Doing', 'Done']);
  await expect(page.locator('.colhead').last()).toHaveClass(/\bfinished\b/);
});

test('light / dark is remembered', async ({ page, ema }) => {
  await ema.open('Tasks');
  const html = page.locator('html');
  const before = await html.getAttribute('data-theme');
  await page.getByTitle('Light / dark').click();
  await expect(html).not.toHaveAttribute('data-theme', before);
  const after = await html.getAttribute('data-theme');
  await page.reload();
  await expect(card(page, 'Paint the shed')).toBeVisible();
  await expect(html).toHaveAttribute('data-theme', after);
});

test('app settings: the tokens, a way back to the board they came from, and logging out', async ({ page, ema }) => {
  await ema.open('Tasks');
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('link', { name: 'Access tokens' }).click();
  await expect(page.getByRole('heading', { name: 'Add a token' })).toBeVisible();
  await page.getByRole('link', { name: 'Back to board' }).click();
  await expect(card(page, 'Paint the shed')).toBeVisible();

  await page.getByRole('link', { name: 'demo' }).click(); // the login name in the top bar: their account
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible();
});
