import { useRef, type TouchEvent } from 'react';
import { letsGoBack, swipeIntent, type SwipeIntent } from './swipeBack';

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
  intent: SwipeIntent;
  dx: number;
  lastX: number;
  lastTime: number;
  velocity: number;
  under: Underneath | null;
}

/** Touches that start on these are theirs, not a swipe. */
const OWN_GESTURES = 'input, textarea, select, [role="dialog"]';

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Swipe right to go back, as on iOS: the page follows the finger, with the screen underneath
 * showing; letting go past a third of the width, or flicking, goes back, and otherwise it
 * slides back. Spread the returned handlers on the page and give it `ref`. Styles are set
 * straight on the elements while dragging, so the app doesn't re-render on every move.
 */
export function useSwipeBack(
  onBack: () => void,
  underneath: () => Underneath | null,
  reducedMotion: () => boolean = prefersReducedMotion,
) {
  const ref = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const moving = () => !reducedMotion();

  const paint = (g: Gesture, dx: number) => {
    const page = ref.current;
    if (!page || !moving()) return;
    const progress = Math.min(dx / window.innerWidth, 1);
    page.style.transform = `translateX(${String(dx)}px)`;
    if (g.under) {
      // The screen underneath slides in a little behind, and brightens.
      g.under.element.style.transform = `translateX(${String((progress - 1) * 30)}%)`;
      g.under.element.style.opacity = String(0.5 + progress / 2);
    }
  };

  const begin = (g: Gesture) => {
    const page = ref.current;
    if (!page || !moving()) return;
    page.classList.add('swiping');
    const under = underneath();
    if (!under) return;
    // Show it where it will be once back: fixed behind the page, scrolled as it was left.
    const box = page.getBoundingClientRect();
    const style = under.element.style;
    under.element.hidden = false;
    under.element.classList.add('swipe-under');
    style.top = `${String(box.top + window.scrollY - under.scrollY)}px`;
    style.left = `${String(box.left)}px`;
    style.width = `${String(box.width)}px`;
    g.under = under;
  };

  const reset = (g: Gesture) => {
    const page = ref.current;
    if (page) {
      page.classList.remove('swiping', 'settling');
      page.style.transform = '';
    }
    if (g.under) {
      const el = g.under.element;
      el.hidden = true;
      el.classList.remove('swipe-under', 'settling');
      for (const property of ['top', 'left', 'width', 'transform', 'opacity'] as const)
        el.style[property] = '';
    }
  };

  const settle = (g: Gesture, to: number, then: () => void) => {
    if (!moving()) {
      then();
      return;
    }
    ref.current?.classList.add('settling');
    g.under?.element.classList.add('settling');
    paint(g, to);
    window.setTimeout(then, SETTLE_MS);
  };

  const onTouchStart = (event: TouchEvent) => {
    const touch = event.touches[0];
    const target = event.target instanceof Element ? event.target : null;
    gesture.current =
      event.touches.length === 1 && touch && !target?.closest(OWN_GESTURES)
        ? {
            x0: touch.clientX,
            y0: touch.clientY,
            intent: 'undecided',
            dx: 0,
            lastX: touch.clientX,
            lastTime: event.timeStamp,
            velocity: 0,
            under: null,
          }
        : null;
  };

  const onTouchMove = (event: TouchEvent) => {
    const g = gesture.current;
    const touch = event.touches[0];
    if (!g || !touch || g.intent === 'other') return;
    const dx = touch.clientX - g.x0;
    if (g.intent === 'undecided') {
      g.intent = swipeIntent(dx, touch.clientY - g.y0);
      if (g.intent !== 'back') return;
      begin(g);
    }
    const elapsed = event.timeStamp - g.lastTime;
    if (elapsed > 0) g.velocity = (touch.clientX - g.lastX) / elapsed;
    g.lastX = touch.clientX;
    g.lastTime = event.timeStamp;
    g.dx = Math.max(dx, 0);
    paint(g, g.dx);
  };

  const onTouchEnd = () => {
    const g = gesture.current;
    gesture.current = null;
    if (g?.intent !== 'back') return;
    if (letsGoBack(g.dx, g.velocity, window.innerWidth)) {
      settle(g, window.innerWidth, () => {
        reset(g);
        onBack();
      });
    } else {
      settle(g, 0, () => {
        reset(g);
      });
    }
  };

  const onTouchCancel = () => {
    const g = gesture.current;
    gesture.current = null;
    if (g) reset(g);
  };

  return { ref, handlers: { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel } };
}
