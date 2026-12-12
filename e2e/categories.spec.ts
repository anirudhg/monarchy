import { expect, test } from '@playwright/test';

test.describe('managing categories', () => {
  test('creates and renames categories, and keeps changes across reloads', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: 'Categories and rules' }).click();

    await page.getByRole('button', { name: '+ Category' }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('Name').fill('Date nights');
    await sheet.getByRole('button', { name: 'Create' }).click();
    await expect(sheet).toBeHidden();

    await page.getByText('Food & Dining', { exact: true }).click();
    await page.getByRole('button', { name: 'Coffee Shops' }).click();
    await sheet.getByLabel('Name').fill('Coffee & Tea');
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('button', { name: 'Coffee & Tea' })).toBeVisible();

    // The sheet fits the phone screen: no sideways scrolling.
    await page.getByRole('button', { name: 'Coffee & Tea' }).click();
    await expect(sheet).toBeVisible();
    const overflows = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflows).toBe(false);
    await sheet.getByRole('button', { name: 'Cancel' }).click();

    await page.reload();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: 'Categories and rules' }).click();
    await expect(page.getByText('Date nights', { exact: true })).toBeVisible();
    await page.getByText('Food & Dining', { exact: true }).click();
    await expect(page.getByRole('button', { name: 'Coffee & Tea' })).toBeVisible();
  });
});
