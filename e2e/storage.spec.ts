import { expect, test } from '@playwright/test';

test.describe('on-device storage', () => {
  test('creates the household once and keeps it across reloads', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: 'Categories and rules' }).click();
    await expect(page.getByText('Food & Dining')).toBeVisible();

    const readHousehold = () =>
      page.evaluate(
        () =>
          new Promise<{ ids: string[] }>((resolve, reject) => {
            const open = indexedDB.open('monarchy');
            open.onerror = () => {
              reject(new Error('open failed'));
            };
            open.onsuccess = () => {
              const request = open.result
                .transaction('households')
                .objectStore('households')
                .getAllKeys();
              request.onsuccess = () => {
                resolve({ ids: request.result.map(String) });
                open.result.close();
              };
            };
          }),
      );

    const before = await readHousehold();
    expect(before.ids).toHaveLength(1);

    await page.reload();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: 'Categories and rules' }).click();
    await page.getByText('Children').click();
    await expect(page.getByText('Child Activities')).toBeVisible();
    expect(await readHousehold()).toEqual(before);
  });
});
