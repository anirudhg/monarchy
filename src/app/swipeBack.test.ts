import { describe, expect, it } from 'vitest';
import { claimsTouch, letsGoBack, startsSliding } from './swipeBack';

describe('claimsTouch', () => {
  // Decided on the finger's first move, because iOS commits to scrolling then. That move is
  // often only a pixel or two, as much down as across.
  const middle = 200;

  it('claims a touch whose first move is at least as much to the right as up or down', () => {
    expect(claimsTouch(3, 1, middle)).toBe(true);
    expect(claimsTouch(20, 16, middle)).toBe(true);
    expect(claimsTouch(1, 1, middle)).toBe(true);
    expect(claimsTouch(2, -2, middle)).toBe(true);
  });

  it('leaves a touch that starts moving up, down or left to the browser', () => {
    expect(claimsTouch(1, 3, middle)).toBe(false);
    expect(claimsTouch(0, 2, middle)).toBe(false);
    expect(claimsTouch(-3, 0, middle)).toBe(false);
  });

  it('claims any move to the right from the left edge, as iOS’s edge swipe does', () => {
    expect(claimsTouch(1, 3, 12)).toBe(true);
    expect(claimsTouch(0, 3, 12)).toBe(false);
    expect(claimsTouch(-1, 0, 12)).toBe(false);
  });
});

describe('startsSliding', () => {
  it('waits until the finger has moved a little, so a tap doesn’t nudge the page', () => {
    expect(startsSliding(4, 3)).toBe(false);
    expect(startsSliding(20, 16)).toBe(true);
  });
});

describe('letsGoBack', () => {
  const width = 390;

  it('goes back past a third of the width', () => {
    expect(letsGoBack(140, 0, width)).toBe(true);
    expect(letsGoBack(120, 0, width)).toBe(false);
  });

  it('goes back on a flick to the right, however short', () => {
    expect(letsGoBack(40, 0.8, width)).toBe(true);
  });

  it('stays when flicked back to the left, however far', () => {
    expect(letsGoBack(300, -0.8, width)).toBe(false);
  });
});
