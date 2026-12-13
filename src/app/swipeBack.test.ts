import { describe, expect, it } from 'vitest';
import { claimsTouch, letsGoBack, startsSliding } from './swipeBack';

describe('claimsTouch', () => {
  // Decided on the finger's first move, because iOS commits to scrolling then.
  it('claims a touch whose first move is more sideways to the right than up or down', () => {
    expect(claimsTouch(3, 1)).toBe(true);
    expect(claimsTouch(20, 16)).toBe(true);
  });

  it('leaves a touch that starts moving up, down or left to the browser', () => {
    expect(claimsTouch(1, 3)).toBe(false);
    expect(claimsTouch(2, -2)).toBe(false);
    expect(claimsTouch(-3, 0)).toBe(false);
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
