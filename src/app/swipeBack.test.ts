import { describe, expect, it } from 'vitest';
import { letsGoBack, swipeIntent } from './swipeBack';

describe('swipeIntent', () => {
  it('waits until the finger has moved a little', () => {
    expect(swipeIntent(4, 3)).toBe('undecided');
  });

  it('takes a mostly sideways move to the right as going back', () => {
    expect(swipeIntent(30, 8)).toBe('back');
  });

  it('leaves scrolling, diagonal and leftward moves alone', () => {
    expect(swipeIntent(5, 40)).toBe('other');
    expect(swipeIntent(20, 20)).toBe('other');
    expect(swipeIntent(-30, 2)).toBe('other');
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
