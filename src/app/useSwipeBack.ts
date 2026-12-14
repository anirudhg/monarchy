import { useLayoutEffect, useState } from 'react';
import { claimsTouch, letsGoBack, startsSliding } from './swipeBack';

/** How long the page takes to finish sliding when you let go, in milliseconds. */
const SETTLE_MS = 200;

/** The screen under the page, and where it was scrolled to. */
export interface Underneath {
  element: HTMLElement;
  scrollY: number;
}

interface Gesture {
  x0: number;
  y0: number;
  /** Whether the app took the touch (null until the finger first moves). */
  claimed: boolean | null;
  /** Whether the page has started following the finger. */
  sliding: boolean;
  dx: number;
  lastX: number;
  lastTime: number;
  velocity: number;
  under: Underneath | null;
}

/** Touches that start on these are theirs, not a swipe. */
const OWN_GESTURES = 'input, textarea, select, .sheet-backdrop';

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Callbacks {
  onBack: () => void;
  underneath: () => Underneath | null;
  reducedMotion: () => boolean;
}

/**
 * Swipe right to go back, as on iOS: the page follows the finger, with the screen underneath
 * showing; letting go past a third of the width, or flicking, goes back, and otherwise it
 * slides back. Call `attach` with the page's element. Listeners are native, not React's, so a
 * claimed touch can stop the page scrolling (React's touch listeners are passive), and styles
 * are set straight on the elements, so the app doesn't re-render on every move.
 */
export function useSwipeBack(
  onBack: () => void,
  underneath: () => Underneath | null,
  reducedMotion: () => boolean = prefersReducedMotion,
) {
  const [controller] = useState(() => swipeBack({ onBack, underneath, reducedMotion }));
  // The latest callbacks, for listeners added on an earlier render.
  useLayoutEffect(() => {
    controller.update({ onBack, underneath, reducedMotion });
  });
  return controller;
}

/** The gesture itself, outside React. */
function swipeBack(initial: Callbacks) {
  let callbacks = initial;
  const current = () => callbacks;
  let page: HTMLElement | null = null;
  let gesture: Gesture | null = null;

  const moving = () => !current().reducedMotion();

  const paint = (g: Gesture, dx: number) => {
    const element = page;
    if (!element || !moving()) return;
    const progress = Math.min(dx / window.innerWidth, 1);
    element.style.transform = `translateX(${String(dx)}px)`;
    if (g.under) {
      // The screen underneath slides in a little behind, and brightens.
      g.under.element.style.transform = `translateX(${String((progress - 1) * 30)}%)`;
      g.under.element.style.opacity = String(0.5 + progress / 2);
    }
  };

  const begin = (g: Gesture) => {
    const element = page;
    if (!element || !moving()) return;
    element.classList.add('swiping');
    const under = current().underneath();
    if (!under) return;
    // Show it where it will be once back: fixed behind the page, scrolled as it was left.
    const box = element.getBoundingClientRect();
    const style = under.element.style;
    under.element.hidden = false;
    under.element.classList.add('swipe-under');
    style.top = `${String(box.top + window.scrollY - under.scrollY)}px`;
    style.left = `${String(box.left)}px`;
    style.width = `${String(box.width)}px`;
    g.under = under;
  };

  const reset = (g: Gesture) => {
    const element = page;
    if (element) {
      element.classList.remove('swiping', 'settling');
      element.style.transform = '';
    }
    if (g.under) {
      const under = g.under.element;
      under.hidden = true;
      under.classList.remove('swipe-under', 'settling');
      for (const property of ['top', 'left', 'width', 'transform', 'opacity'] as const)
        under.style[property] = '';
    }
  };

  const settle = (g: Gesture, to: number, then: () => void) => {
    if (!moving()) {
      then();
      return;
    }
    page?.classList.add('settling');
    g.under?.element.classList.add('settling');
    paint(g, to);
    window.setTimeout(then, SETTLE_MS);
  };

  const on = {
    start: (event: TouchEvent) => {
      const touch = event.touches[0];
      const target = event.target instanceof Element ? event.target : null;
      gesture =
        event.touches.length === 1 && touch && !target?.closest(OWN_GESTURES)
          ? {
              x0: touch.clientX,
              y0: touch.clientY,
              claimed: null,
              sliding: false,
              dx: 0,
              lastX: touch.clientX,
              lastTime: event.timeStamp,
              velocity: 0,
              under: null,
            }
          : null;
    },
    move: (event: TouchEvent) => {
      const g = gesture;
      const touch = event.touches[0];
      if (!g || !touch) return;
      const dx = touch.clientX - g.x0;
      const dy = touch.clientY - g.y0;
      if (g.claimed === null) {
        if (dx === 0 && dy === 0) return;
        g.claimed = claimsTouch(dx, dy, g.x0);
      }
      if (!g.claimed) return;
      // Taken: the page doesn't scroll for the rest of this touch.
      if (event.cancelable) event.preventDefault();
      if (!g.sliding) {
        if (!startsSliding(dx, dy)) return;
        g.sliding = true;
        begin(g);
      }
      const elapsed = event.timeStamp - g.lastTime;
      if (elapsed > 0) g.velocity = (touch.clientX - g.lastX) / elapsed;
      g.lastX = touch.clientX;
      g.lastTime = event.timeStamp;
      g.dx = Math.max(dx, 0);
      paint(g, g.dx);
    },
    end: () => {
      const g = gesture;
      gesture = null;
      if (!g?.sliding) return;
      if (letsGoBack(g.dx, g.velocity, window.innerWidth)) {
        settle(g, window.innerWidth, () => {
          reset(g);
          current().onBack();
        });
      } else {
        settle(g, 0, () => {
          reset(g);
        });
      }
    },
    cancel: () => {
      const g = gesture;
      gesture = null;
      if (g) reset(g);
    },
  };

  /** Listens on `element`, the page on top, instead of whatever it listened on before. */
  const attach = (element: HTMLElement | null) => {
    if (element === page) return;
    page?.removeEventListener('touchstart', on.start);
    page?.removeEventListener('touchmove', on.move);
    page?.removeEventListener('touchend', on.end);
    page?.removeEventListener('touchcancel', on.cancel);
    page = element;
    element?.addEventListener('touchstart', on.start, { passive: true });
    element?.addEventListener('touchmove', on.move, { passive: false });
    element?.addEventListener('touchend', on.end);
    element?.addEventListener('touchcancel', on.cancel);
  };

  const update = (next: Callbacks) => {
    callbacks = next;
  };

  return { attach, update };
}
