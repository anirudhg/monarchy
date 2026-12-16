import 'fake-indexeddb/auto';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { listenForInstallPrompt } from '../pwa/installPrompt';
import { App } from './App';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: vi.fn() }),
}));

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1';

function onIphone() {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(IPHONE);
}

const shown = (element: Element) => !element.closest('[hidden]');

afterEach(() => {
  vi.restoreAllMocks();
  window.dispatchEvent(new Event('appinstalled'));
});

describe('first run', () => {
  it('asks iPhones in Safari to add Monarchy to the Home Screen first, until Not now', async () => {
    onIphone();
    const user = userEvent.setup();
    render(<App />);
    const card = await screen.findByRole('region', { name: 'Add Monarchy to your Home Screen' });
    expect(
      within(card)
        .getAllByRole('listitem')
        .map((step) => step.querySelector('strong')?.textContent),
    ).toEqual(['Tap Share', 'Tap Add to Home Screen', 'Open Monarchy from your Home Screen']);
    // Import is still there, under it.
    expect(screen.getByRole('button', { name: 'Import statements' })).toBeVisible();

    await user.click(within(card).getByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('region', { name: /Home Screen/ })).not.toBeInTheDocument();
  });

  it('shows no install card on a computer, or once opened from the Home Screen', async () => {
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Monarchy' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /Home Screen|Install/ })).not.toBeInTheDocument();
  });

  it('turns the browser’s install offer into an Install button', async () => {
    const install = listenForInstallPrompt();
    const prompt = vi.fn(() => Promise.resolve());
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Monarchy' })).toBeInTheDocument();
    window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'), { prompt }));

    const card = await screen.findByRole('region', { name: 'Install Monarchy' });
    await user.click(within(card).getByRole('button', { name: 'Install' }));
    expect(prompt).toHaveBeenCalledOnce();
    expect(install.available()).toBe(false);
    expect(screen.queryByRole('region', { name: 'Install Monarchy' })).not.toBeInTheDocument();
  });

  it('shows how to get statements from each bank, from Accounts and from Import', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'How to get statements' }));
    expect(screen.getByRole('heading', { name: 'Get statements' })).toBeVisible();
    expect(
      screen
        .getAllByRole('heading', { level: 2 })
        .filter(shown)
        .map((h) => h.textContent),
    ).toEqual(['Chase', 'Amex', 'Wells Fargo', 'Another bank']);
    expect(screen.getByRole('link', { name: /Open wellsfargo\.com/ })).toHaveAttribute(
      'href',
      'https://www.wellsfargo.com/',
    );

    // Then on to Import, in its place.
    await user.click(screen.getByRole('button', { name: 'Import statements' }));
    expect(screen.getByRole('heading', { name: 'Import' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Back to Accounts' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'How to get statements' }));
    expect(screen.getByRole('heading', { name: 'Get statements' })).toBeVisible();
    // No Import button when Import is underneath.
    expect(screen.queryAllByRole('button', { name: 'Import statements' }).filter(shown)).toEqual(
      [],
    );
    await user.click(screen.getByRole('button', { name: 'Back to Import' }));
    expect(screen.getByRole('heading', { name: 'Import' })).toBeVisible();
  });
});
