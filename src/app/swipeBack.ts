/**
 * When a swipe goes back a page, as iOS's own swipe-back decides it. Home-screen web apps
 * don't get iOS's gesture (WebKit bug 152687), so the app has its own (decision 0016).
 */

/** How far a finger moves before its direction counts, in pixels. */
const SLOP = 10;
/** A touch starting this close to the left edge is an edge swipe, in pixels. */
const EDGE = 24;
/** A flick, in pixels per millisecond. */
const FLICK = 0.5;

/**
 * Whether the app takes a touch, from the finger's first move (dx, dy) and where it started
 * (x0): to the right, at least as much as up or down, or any move to the right from the left
 * edge. iOS commits to scrolling on that first move, so this can't wait, and that move is
 * often only a pixel or two, as much down as across. A touch the app takes doesn't scroll, and
 * one it leaves scrolls as usual.
 */
export function claimsTouch(dx: number, dy: number, x0: number): boolean {
  if (dx <= 0) return false;
  return x0 <= EDGE || dx >= Math.abs(dy);
}

/** Whether a claimed touch has moved far enough, (dx, dy), for the page to start sliding. */
export function startsSliding(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) >= SLOP;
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
