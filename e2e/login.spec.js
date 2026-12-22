import { test, expect, LOGIN } from './fixtures.js';

test('logging in: a wrong password is refused, the right one opens a board', async ({ page, ema }) => {
  await page.goto(ema.url);
  await page.getByLabel('Login').fill(LOGIN.login);
  await page.getByLabel('Password').fill('not-the-password');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('alert')).not.toBeEmpty();
  await expect(page.locator('.board')).toHaveCount(0);

  await page.getByLabel('Password').fill(LOGIN.password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.locator('.board .card').first()).toBeVisible();

  await page.reload(); // the session lasts
  await expect(page.locator('.board .card').first()).toBeVisible();
});
