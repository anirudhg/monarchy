import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// Guards for the iPhone problems in docs/ios-traps.md. They run in Chromium and in WebKit
// (Safari's engine); a fix for a new trap adds its test here.

const fixture = (name: string) =>
  readFileSync(new URL(`../src/import/fixtures/${name}`, import.meta.url));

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

async function importAll(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: 'Import statements' }).click();
  await page.locator('input[type=file]').setInputFiles(files);
  await page.getByRole('button', { name: 'Import 17 transactions' }).click();
  await expect(page.getByText('Added 17 transactions.')).toBeVisible();
}

const tab = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();

/** Controls on screen smaller than a fingertip (44 by 44), and how far the page scrolls sideways. */
function measure(page: Page) {
  return page.evaluate(() => {
    const small: string[] = [];
    const controls = document.querySelectorAll<HTMLElement>(
      'button, a[href], input, select, textarea',
    );
    for (const control of controls) {
      if (control.closest('[hidden]')) continue;
      // A checkbox or radio is tapped through its label.
      const target =
        control instanceof HTMLInputElement && ['checkbox', 'radio'].includes(control.type)
          ? (control.closest('label') ?? control)
          : control;
      const box = target.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      if (box.width < 44 || box.height < 44) {
        const name = control.getAttribute('aria-label') ?? control.textContent;
        small.push(`${name.trim().slice(0, 30)} (${String(box.width)}×${String(box.height)})`);
      }
    }
    return { small, sideways: document.documentElement.scrollWidth - window.innerWidth };
  });
}

/** How far the tab bar's bottom sits from the bottom of the screen. */
function tabBarGap(page: Page) {
  return page.evaluate(() => {
    const bar = document.querySelector('.tabs');
    return bar ? window.innerHeight - bar.getBoundingClientRect().bottom : null;
  });
}

test.describe('iPhone traps', () => {
  test('every tab: fingertip-sized controls, no sideways scroll, tab bar pinned to the bottom', async ({
    page,
  }) => {
    await importAll(page);
    for (const name of ['Accounts', 'Transactions', 'Reports', 'Settings']) {
      await tab(page, name);
      expect(await measure(page), name).toEqual({ small: [], sideways: 0 });
      expect(await tabBarGap(page), name).toBe(0);
      await page.evaluate(() => {
        window.scrollTo(0, document.documentElement.scrollHeight);
      });
      expect(await tabBarGap(page), `${name}, scrolled`).toBe(0);
    }

    // And in the sheets.
    await tab(page, 'Transactions');
    await page.getByRole('button', { name: 'Filter' }).click();
    expect(await measure(page), 'Filter sheet').toEqual({ small: [], sideways: 0 });
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /^Blue Bottle Coffee/ }).click();
    expect(await measure(page), 'Transaction sheet').toEqual({ small: [], sideways: 0 });
  });

  test('a sheet holds the page behind still and opens with nothing focused', async ({
    page,
    browserName,
  }) => {
    await importAll(page);
    await tab(page, 'Transactions');
    await expect(page.getByRole('button', { name: /^Blue Bottle Coffee/ })).toBeVisible();
    await page.evaluate(() => {
      window.scrollTo(0, 400);
    });
    const before = await page.evaluate(() => window.scrollY);
    expect(before).toBeGreaterThan(0);

    // Open a row that's already on screen, so nothing scrolls it into view first.
    await page.evaluate(() => {
      const rows = [...document.querySelectorAll<HTMLElement>('.tx-row')];
      const onScreen = rows.find((row) => {
        const box = row.getBoundingClientRect();
        return box.top > 100 && box.bottom < window.innerHeight - 100;
      });
      onScreen?.click();
    });
    const sheet = page.getByRole('dialog');
    await expect(sheet).toBeVisible();
    // iOS opens the keyboard or a menu for a focused field.
    await expect(sheet).toBeFocused();

    // What holds it: the page can't scroll, and the sheet's own scrolling doesn't hand over.
    expect(
      await page.evaluate(() => [
        getComputedStyle(document.documentElement).overflow,
        getComputedStyle(document.querySelector('.sheet') ?? document.body).overscrollBehaviorY,
      ]),
    ).toEqual(['hidden', 'contain']);

    // Mobile WebKit has no mouse wheel to try it with.
    if (browserName === 'chromium') {
      await page.mouse.move(200, 60);
      await page.mouse.wheel(0, 600);
      const box = await sheet.boundingBox();
      if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 600);
      await page.mouse.wheel(0, 600);
    }
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
  });

  test('selecting: a bar covers the tab bar, and everything is fingertip-sized', async ({
    page,
  }) => {
    await importAll(page);
    await tab(page, 'Transactions');
    await page.getByRole('button', { name: 'Select' }).click();
    await page.getByRole('checkbox', { name: /^Blue Bottle Coffee/ }).click();
    const bar = page.getByRole('region', { name: 'Selected transactions' });
    await expect(bar.getByRole('status')).toHaveText('1 selected');
    expect(await measure(page)).toEqual({ small: [], sideways: 0 });
    // On the bottom, over the tab bar.
    expect(
      await bar.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const tabs = document.querySelector('.tabs')?.getBoundingClientRect();
        return {
          bottom: window.innerHeight - box.bottom,
          covers: tabs ? box.top <= tabs.top : false,
          onTop: document.elementFromPoint(box.left + 10, box.bottom - 5)?.closest('.select-bar')
            ? true
            : false,
        };
      }),
    ).toEqual({ bottom: 0, covers: true, onTop: true });
    // Done, the count and both buttons fit on the narrowest iPhone (SE).
    await page.setViewportSize({ width: 320, height: 568 });
    expect(await measure(page), 'iPhone SE').toEqual({ small: [], sideways: 0 });
    const lines = () =>
      bar
        .getByRole('status')
        .evaluate((line) =>
          Math.round(
            line.getBoundingClientRect().height / parseFloat(getComputedStyle(line).lineHeight),
          ),
        );
    expect(await lines()).toBe(1);
    // And what it says after a change.
    await bar.getByRole('button', { name: 'Category' }).click();
    await page.getByRole('searchbox', { name: 'Search categories' }).fill('shopping');
    await page.getByRole('list', { name: 'Results' }).getByRole('button').first().click();
    await expect(
      page.getByRole('checkbox', { name: /^Blue Bottle Coffee.*· Shopping$/ }),
    ).toBeVisible();
    await expect(bar.getByRole('status')).toHaveText('1 selected');
    expect(await lines()).toBe(1);
    await bar.getByRole('button', { name: 'Done' }).click();
    await expect(bar).toHaveCount(0);
  });

  test('a picker’s search sits high, above where the keyboard opens', async ({ page }) => {
    await importAll(page);
    await tab(page, 'Transactions');
    await page.getByRole('button', { name: /^Blue Bottle Coffee/ }).click();
    // Low on the screen, iOS slides the whole screen up to show the field, sheet and all.
    const searchTop = (name: string) =>
      page.getByRole('searchbox', { name }).evaluate((box) => {
        return box.getBoundingClientRect().top / window.innerHeight;
      });
    await page.getByRole('button', { name: /^Tags:/ }).click();
    expect(await searchTop('Search tags')).toBeLessThan(0.25);
    await page.getByRole('button', { name: 'Done' }).click();
    await page.getByRole('button', { name: /^Category:/ }).click();
    expect(await searchTop('Search categories')).toBeLessThan(0.25);
  });

  test('cash flow lists a box’s transactions under the chart and opens one in place', async ({
    page,
  }) => {
    await importAll(page);
    await tab(page, 'Reports');
    await page.getByRole('button', { name: 'Cash flow' }).click();
    await page.getByRole('button', { name: /^Expenses, / }).click();
    const list = page.getByRole('region', { name: 'Selected' }).getByRole('list', {
      name: 'Transactions',
    });
    await expect(list.getByRole('button').first()).toBeVisible();
    expect(await measure(page)).toEqual({ small: [], sideways: 0 });
    expect(await tabBarGap(page)).toBe(0);

    await list.getByRole('button').first().click();
    await expect(page.getByRole('dialog')).toBeFocused();
    await expect(page.getByRole('heading', { name: 'Reports' })).toBeAttached();
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe(
      'hidden',
    );
  });

  test('a report’s Filter, Reset and Save view share one row, and cash flow’s labels clear the next column', async ({
    page,
  }) => {
    await importAll(page);
    await tab(page, 'Reports');
    await page.getByRole('button', { name: 'Cash flow' }).click();
    await page.getByRole('button', { name: 'Filter', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Filter' });
    await sheet.getByRole('button', { name: /^Accounts/ }).click();
    await sheet.getByRole('checkbox', { name: 'Amex card' }).click();
    await sheet.getByRole('button', { name: /^Show \d+ transactions?$/ }).click();
    await page.setViewportSize({ width: 320, height: 568 });
    const row = page.locator('.report-actions');
    // Amex is left out: one.
    for (const name of ['Filter · 1', 'Reset', 'Save view']) {
      await expect(row.getByRole('button', { name })).toBeVisible();
    }
    const tops = await row
      .getByRole('button')
      .evaluateAll((buttons) => buttons.map((b) => Math.round(b.getBoundingClientRect().top)));
    expect(new Set(tops).size, 'one row on an iPhone SE').toBe(1);
    expect(await measure(page)).toEqual({ small: [], sideways: 0 });

    // The middle column's names, amounts and shares end before the third column's boxes.
    for (const width of [320, 430]) {
      await page.setViewportSize({ width, height: 900 });
      const clash = await page.locator('svg.cash-flow').evaluate((svg) => {
        const boxes = [...svg.querySelectorAll('rect.flow-box')].filter(
          (r) => r.getAttribute('x') === '248',
        );
        const third = Math.min(...boxes.map((r) => r.getBoundingClientRect().left));
        const labels = [...svg.querySelectorAll('text.flow-label')].filter(
          (t) => t.getAttribute('x') === '170',
        );
        return {
          third: boxes.length > 0,
          over: labels
            .filter((t) => t.getBoundingClientRect().right > third)
            .map((t) => t.textContent),
        };
      });
      expect(clash, `${String(width)} wide`).toEqual({ third: true, over: [] });
    }
  });

  test('Transactions’ Filter, Sort and Select share one row, with Sort’s choice in full', async ({
    page,
  }) => {
    await importAll(page);
    await tab(page, 'Transactions');
    await page.getByRole('button', { name: 'Filter', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Filter' });
    await sheet.getByRole('button', { name: /^Accounts/ }).click();
    await sheet.getByRole('checkbox', { name: 'Amex card' }).click();
    await sheet.getByRole('button', { name: /^Show \d+ transactions?$/ }).click();
    await page.setViewportSize({ width: 320, height: 568 });
    const row = page.locator('.list-controls');
    await expect(row.getByRole('button', { name: 'Filter · 1' })).toBeVisible();
    await expect(row.getByRole('button', { name: 'Select' })).toBeVisible();
    const sort = row.getByRole('combobox', { name: 'Sort' });
    const tops = await row
      .locator('button, select')
      .evaluateAll((controls) => controls.map((c) => Math.round(c.getBoundingClientRect().top)));
    expect(new Set(tops).size, 'one row on an iPhone SE').toBe(1);
    // Each choice fits the box: its text, the side padding and room for the arrow.
    for (const label of ['Newest', 'Oldest', 'Largest', 'Smallest']) {
      await sort.selectOption({ label });
      const room = await sort.evaluate((select: HTMLSelectElement) => {
        const style = getComputedStyle(select);
        const probe = document.createElement('span');
        probe.style.font = style.font;
        probe.style.position = 'absolute';
        probe.textContent = select.selectedOptions[0]?.text ?? '';
        document.body.append(probe);
        const text = probe.getBoundingClientRect().width;
        probe.remove();
        const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
        return select.clientWidth - padding - text;
      });
      expect(room, label).toBeGreaterThanOrEqual(20);
    }
    expect(await measure(page)).toEqual({ small: [], sideways: 0 });
  });

  test('a long sheet’s buttons sit flush at its bottom, above the home bar', async ({ page }) => {
    await importAll(page);
    await tab(page, 'Transactions');
    await page.getByRole('button', { name: 'Filter', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Filter' });
    await sheet.getByRole('button', { name: /^Categories/ }).click();
    // Browsers here have no home bar; an iPhone's adds about 34px under the sheet's content.
    await sheet.evaluate((el) => {
      el.style.setProperty('--home-bar', '34px');
    });
    expect(await sheet.evaluate((el) => getComputedStyle(el).paddingBottom)).toBe('50px');
    const gap = await sheet.evaluate((el) => {
      el.scrollTop = el.scrollHeight / 2;
      const bar = el.querySelector('.sheet-actions');
      return bar ? el.getBoundingClientRect().bottom - bar.getBoundingClientRect().bottom : null;
    });
    // Nothing scrolls by underneath it.
    expect(gap).toBe(0);
  });

  test('Recurring fits the screen, with four reports to switch between', async ({ page }) => {
    await importAll(page);
    await tab(page, 'Reports');
    await page.getByRole('button', { name: 'Recurring' }).click();
    await expect(page.getByRole('button', { name: 'Recurring' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(await measure(page)).toEqual({ small: [], sideways: 0 });
  });

  test('an import keeps its place when you switch tabs', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'Import statements' }).click();
    await page.locator('input[type=file]').setInputFiles(files);
    const importButton = page.getByRole('button', { name: 'Import 17 transactions' });
    await expect(importButton).toBeVisible();

    await tab(page, 'Reports');
    await expect(importButton).toBeHidden();
    await tab(page, 'Accounts');
    await expect(importButton).toBeVisible();
  });

  test('Safari asks for the Home Screen before the first import; the Home Screen app doesn’t', async ({
    page,
  }) => {
    await page.goto('./');
    const card = page.getByRole('region', { name: 'Add Monarchy to your Home Screen' });
    await expect(card).toBeVisible();
    expect(await measure(page)).toEqual({ small: [], sideways: 0 });

    // Opened from the Home Screen (older iOS says so only through navigator.standalone).
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'standalone', { value: true });
    });
    await page.reload();
    await expect(page.getByRole('button', { name: 'Import statements' })).toBeVisible();
    await expect(card).toHaveCount(0);
  });

  test('another bank’s file asks which column is which, and fits the screen', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'Import statements' }).click();
    // The browser empties the picked file list when the input is reset for the next pick.
    await page.locator('input[type=file]').setInputFiles({
      name: 'export.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        'Posted,Payee,Withdrawal,Deposit\n12/03/2026,CORNER MARKET,12.50,\n12/02/2026,PAYROLL,,1000.00\n',
      ),
    });
    const card = page.getByRole('group', { name: 'Columns of export.csv' });
    await expect(card).toBeVisible();
    expect(await measure(page)).toEqual({ small: [], sideways: 0 });
    await card.getByLabel('Account name').fill('Credit union');
    await card.getByRole('button', { name: 'Use these columns' }).click();
    await page.getByRole('button', { name: 'Import 2 transactions' }).click();
    await expect(page.getByText('Added 2 transactions.')).toBeVisible();
  });

  test('the paycheck pages fit the screen, with fingertip-sized controls', async ({ page }) => {
    await importAll(page);
    await tab(page, 'Settings');
    await page.getByRole('button', { name: 'Paychecks' }).click();
    await page.getByRole('button', { name: 'Add paycheck' }).click();
    const next = () => page.getByRole('button', { name: 'Continue' }).click();
    const step = (name: string) => page.getByRole('heading', { name, level: 1 });
    await expect(step('Set up paycheck')).toBeVisible();
    expect(await measure(page), 'Set up paycheck').toEqual({ small: [], sideways: 0 });
    await page.getByRole('button', { name: 'Start' }).click();
    await expect(step('Your paycheck')).toBeVisible();
    expect(await measure(page), 'Your paycheck').toEqual({ small: [], sideways: 0 });
    await next();
    // The amount sits on its own line, with Continue under it.
    const gross = page.getByRole('textbox', { name: 'Gross pay' });
    await gross.click();
    await page.keyboard.type('600000');
    await expect(gross).toHaveValue('$6,000.00');
    const field = await gross.boundingBox();
    const go = await page.getByRole('button', { name: 'Continue' }).boundingBox();
    expect(go && field && go.y >= field.y + field.height).toBe(true);
    await next();

    // Add keeps the keyboard up: the amount field stays focused for the next one.
    await expect(step('Taxes')).toBeVisible();
    const amount = page.getByRole('textbox', { name: 'Taxes' });
    await amount.click();
    await page.keyboard.type('90000');
    await page.getByRole('button', { name: 'Add' }).click();
    await expect(amount).toBeFocused();
    await page.keyboard.type('60000');
    await page.getByRole('button', { name: 'Add' }).click();
    const added = page.getByRole('button', { name: 'Remove $600.00' });
    await expect(added).toBeVisible();
    // A gap between the amounts and the total.
    const chip = await added.boundingBox();
    const sum = await page.locator('[aria-label="Taxes total"]').boundingBox();
    expect(chip && sum && sum.y - (chip.y + chip.height)).toBeGreaterThanOrEqual(8);
    expect(await measure(page), 'Taxes').toEqual({ small: [], sideways: 0 });
    await next();
    for (const name of ['401(k)', 'HSA', 'ESPP']) {
      await expect(step(name)).toBeVisible();
      await next();
    }
    await expect(step('Review')).toBeVisible();
    expect(await measure(page), 'Review').toEqual({ small: [], sideways: 0 });
    await page.getByRole('button', { name: 'Save paycheck' }).click();
    await expect(page.getByRole('button', { name: 'Check in' })).toBeVisible();
    expect(await measure(page), 'Paycheck').toEqual({ small: [], sideways: 0 });
  });

  test('a row’s › isn’t read out as part of its name', async ({ page }) => {
    await page.goto('./');
    await tab(page, 'Settings');
    // WebKit reads CSS content into a button's name unless it has empty alt text.
    for (const name of ['Categories', 'Rules', 'Set up AI', 'Usage']) {
      await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
    }
  });

  test('Set up AI takes a key pasted into its field, and never reads the clipboard itself', async ({
    page,
  }) => {
    // Reading the clipboard makes iPhone ask "Allow Paste?", and then fail the first time.
    await page.addInitScript(() => {
      const calls: string[] = [];
      Object.defineProperty(window, '__clipboardReads', { value: calls });
      if ('clipboard' in navigator) {
        for (const name of ['read', 'readText'] as const) {
          Object.defineProperty(navigator.clipboard, name, {
            value: () => {
              calls.push(name);
              return Promise.reject(new DOMException('', 'NotAllowedError'));
            },
          });
        }
      }
    });
    await page.goto('./');
    await tab(page, 'Settings');
    await page.getByRole('button', { name: 'Set up AI' }).click();
    await expect(page.getByRole('button', { name: 'Paste key' })).toHaveCount(0);
    const field = page.getByRole('textbox', { name: 'Key', exact: true });
    await expect(field).toBeVisible();
    expect(await measure(page), 'Set up AI').toEqual({ small: [], sideways: 0 });

    // As iPhone's Paste menu does: a paste event on the focused field.
    await field.focus();
    await field.evaluate((input) => {
      const data = new DataTransfer();
      data.setData('text/plain', 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789-WXYZ');
      input.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      );
    });
    await expect(page.getByText('Claude key ••••WXYZ')).toBeVisible();
    await expect(
      page.getByRole('switch', { name: 'Categorize new imports with AI' }),
    ).toBeChecked();
    // A type assertion: the init script above added this array to the page's window.
    expect(
      await page.evaluate(
        () => (window as unknown as { __clipboardReads: string[] }).__clipboardReads,
      ),
    ).toEqual([]);
  });
});
