import { describe, expect, it } from 'vitest';
import { usageForEdit, usageForNewRule } from './usage';

const empty = { toMove: [], handFiled: [], clashes: [] };

describe('usageForNewRule', () => {
  it('counts the save and the choice, and whether “all but hand-filed” was offered', () => {
    expect(
      usageForNewRule({ ...empty, toMove: ['a'], handFiled: ['b'] }, 'allButHandFiled'),
    ).toEqual({
      'rule.created': 1,
      'rule.choice.allButHandFiled': 1,
      'rule.handFiledOffered': 1,
    });
    expect(usageForNewRule({ ...empty, toMove: ['a'] }, 'all')).toEqual({
      'rule.created': 1,
      'rule.choice.all': 1,
    });
  });

  it('doesn’t count “all but hand-filed” as offered when every match was filed by hand', () => {
    expect(usageForNewRule({ ...empty, handFiled: ['b'] }, 'none')).toEqual({
      'rule.created': 1,
      'rule.choice.none': 1,
    });
  });

  it('counts no choice when nothing matched', () => {
    expect(usageForNewRule(empty, 'all')).toEqual({ 'rule.created': 1 });
  });
});

describe('usageForEdit', () => {
  it('counts the edit, how many moved or no longer match, and re-files', () => {
    const summary = {
      moving: ['a', 'b'],
      noLongerMatch: [{ transactionId: 'c', subcategoryId: null, source: null }],
      newlyMatch: { toMove: ['d'], handFiled: [] },
      clashes: [],
    };
    expect(usageForEdit(summary, { move: true, refile: true, newlyMatch: 'none' })).toEqual({
      'rule.edited': 1,
      'rule.edit.moved': 2,
      'rule.edit.noLongerMatch': 1,
      'rule.edit.refiled': 1,
      'rule.choice.none': 1,
    });
    expect(usageForEdit(summary, { move: false, refile: false, newlyMatch: 'all' })).toEqual({
      'rule.edited': 1,
      'rule.edit.noLongerMatch': 1,
      'rule.choice.all': 1,
    });
  });
});
