import { useSyncExternalStore } from 'react';

/** Chrome's `beforeinstallprompt` event, which the DOM types don't have. */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

function isInstallPromptEvent(event: Event): event is InstallPromptEvent {
  return typeof Reflect.get(event, 'prompt') === 'function';
}

export interface InstallPrompt {
  /** The browser offered to install, and the offer is still there. */
  available: () => boolean;
  /** Shows the browser's install dialog. An offer can be used once. */
  prompt: () => Promise<void>;
  subscribe: (listener: () => void) => () => void;
}

/**
 * Holds the browser's install offer (Chrome and Edge, not Safari) for an Install button,
 * instead of the browser's own banner, which shows before anything's been imported
 * (https://web.dev/articles/promote-install). It must listen from the start: the browser
 * offers once, early.
 */
export function createInstallPrompt(target: EventTarget = window): InstallPrompt {
  let offer: InstallPromptEvent | null = null;
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const listener of listeners) listener();
  };
  target.addEventListener('beforeinstallprompt', (event) => {
    if (!isInstallPromptEvent(event)) return;
    event.preventDefault();
    offer = event;
    changed();
  });
  target.addEventListener('appinstalled', () => {
    offer = null;
    changed();
  });
  return {
    available: () => offer !== null,
    prompt: async () => {
      const used = offer;
      if (!used) return;
      offer = null;
      changed();
      await used.prompt();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

let shared: InstallPrompt | null = null;

/** Starts listening. Called first thing, in main.tsx. */
export function listenForInstallPrompt(): InstallPrompt {
  shared ??= createInstallPrompt();
  return shared;
}

/** The install button's action, or null when the browser hasn't offered. */
export function useInstallPrompt(install: InstallPrompt | null = shared): (() => void) | null {
  const available = useSyncExternalStore(
    install?.subscribe ?? noSubscribe,
    install?.available ?? never,
  );
  return install && available
    ? () => {
        void install.prompt();
      }
    : null;
}

const noSubscribe = () => () => undefined;
const never = () => false;
