import { describe, expect, it, vi } from 'vitest';
import { createInstallPrompt } from './installPrompt';

function offer(outcome: 'accepted' | 'dismissed') {
  const event = new Event('beforeinstallprompt', { cancelable: true });
  const prompt = vi.fn(() => Promise.resolve());
  Object.assign(event, { prompt, userChoice: Promise.resolve({ outcome }) });
  return { event, prompt };
}

describe('install prompt', () => {
  it('keeps the browser’s offer for a button, instead of its own banner', () => {
    const target = new EventTarget();
    const install = createInstallPrompt(target);
    const changed = vi.fn();
    install.subscribe(changed);
    expect(install.available()).toBe(false);

    const { event } = offer('accepted');
    target.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(install.available()).toBe(true);
    expect(changed).toHaveBeenCalled();
  });

  it('asks once: the offer is used up whatever the answer', async () => {
    const target = new EventTarget();
    const install = createInstallPrompt(target);
    const { event, prompt } = offer('dismissed');
    target.dispatchEvent(event);
    await install.prompt();
    expect(prompt).toHaveBeenCalledOnce();
    expect(install.available()).toBe(false);
    // Nothing to ask with now.
    await install.prompt();
    expect(prompt).toHaveBeenCalledOnce();
  });

  it('forgets the offer once installed another way', () => {
    const target = new EventTarget();
    const install = createInstallPrompt(target);
    target.dispatchEvent(offer('accepted').event);
    target.dispatchEvent(new Event('appinstalled'));
    expect(install.available()).toBe(false);
  });
});
