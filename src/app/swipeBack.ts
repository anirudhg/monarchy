/**
 * When a swipe goes back a page, as iOS's own swipe-back decides it. Home-screen web apps
 * don't get iOS's gesture (WebKit bug 152687), so the app has its own (decision 0016).
 */

/** How far a finger moves before its direction counts, in pixels. */
const SLOP = 10;
/** A flick, in pixels per millisecond. */
const FLICK = 0.5;

export type SwipeIntent = 'undecided' | 'back' | 'other';

/** After the finger has moved (dx, dy) from where it started. */
export function swipeIntent(dx: number, dy: number): SwipeIntent {
  if (Math.hypot(dx, dy) < SLOP) return 'undecided';
  // Mostly sideways and to the right; anything else is scrolling, left alone.
  return dx > 0 && dx > Math.abs(dy) * 1.5 ? 'back' : 'other';
}

/**
 * Whether letting go after dragging `dx` pixels right, moving at `velocity` (pixels per
 * millisecond, right is positive), goes back: past a third of the width, or a flick to the
 * right. Flicking back to the left stays.
 */
export function letsGoBack(dx: number, velocity: number, width: number): boolean {
  if (velocity >= FLICK) return true;
  if (velocity <= -FLICK) return false;
  return dx >= width / 3;
}
