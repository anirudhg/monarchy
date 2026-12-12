import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const fixture = (name: string) =>
  readFileSync(new URL(`../src/import/fixtures/${name}`, import.meta.url));

test.describe('importing statements', () => {
  test('imports Chase and Amex files, keeps them across reloads, and never double-counts', async ({
    page,
  }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'Import statements' }).click();

    const files = [
      {
        name: 'Chase1234_Activity20261101_20261231_20261209.CSV',
        mimeType: 'text/csv',
        buffer: fixture('chase-card.csv'),
      },
      {
        name: 'Chase0001_Activity20261101_20261130_20261209.CSV',
        mimeType: 'text/csv',
        buffer: fixture('chase-checking.csv'),
      },
      { name: 'activity.csv', mimeType: 'text/csv', buffer: fixture('amex.csv') },
    ];
    await page.locator('input[type=file]').setInputFiles(files);
    await page.getByRole('button', { name: 'Import 17 transactions' }).click();
    await expect(page.getByText('Added 17 transactions.')).toBeVisible();

    await page.reload();
    await page.getByRole('button', { name: 'Transactions' }).click();
    await expect(page.getByText('Blue Bottle Coffee')).toBeVisible();
    await expect(page.getByText('Acme Corp Payroll')).toBeVisible();

    // Same files again: nothing new.
    await page.getByRole('button', { name: 'Accounts', exact: true }).click();
    await page.getByRole('button', { name: 'Import more statements' }).click();
    await page.locator('input[type=file]').setInputFiles(files);
    await page.getByRole('button', { name: 'Import 0 transactions' }).click();
    await expect(page.getByText('Skipped 17 already imported.')).toBeVisible();

    // No horizontal scrolling on a phone screen.
    await page.getByRole('button', { name: 'Accounts', exact: true }).click();
    await expect(page.getByText('Chase checking ••0001')).toBeVisible();
    const overflows = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflows).toBe(false);
  });
});
