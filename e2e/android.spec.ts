import { expect, test } from '@playwright/test';

// Android (Chrome on a Pixel): what differs from the iPhone.

test.describe('Android', () => {
  test('Back closes the top page and stays in Monarchy', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: 'Categories', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Categories' })).toBeVisible();

    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
    await expect(page).toHaveURL(/\/monarchy\/$/);

    // The back link takes its entry off too, so Back after it doesn't skip a page.
    await page.getByRole('button', { name: 'Rules', exact: true }).click();
    await page.getByRole('button', { name: 'Back to Settings' }).click();
    await page.getByRole('button', { name: 'Usage', exact: true }).click();
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  });

  test('asks to install from the browser menu, with fingertip-sized controls', async ({ page }) => {
    await page.goto('./');
    const card = page.getByRole('region', { name: 'Install Monarchy' });
    await expect(card).toBeVisible();
    await expect(card.getByText('Open the browser menu')).toBeVisible();
    const small = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('button, a[href], input, select')]
        .filter((c) => !c.closest('[hidden]'))
        .map((c) => c.getBoundingClientRect())
        .filter((box) => box.width > 0 && (box.width < 44 || box.height < 44)),
    );
    expect(small).toEqual([]);
  });
});
