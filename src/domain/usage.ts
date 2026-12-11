import {
  offersAllButHandFiled,
  type ApplyChoice,
  type EditChoices,
  type NewRuleSummary,
  type RuleEditSummary,
} from './rules';

/**
 * On-device usage counts, to learn whether the rule options earn their place
 * in the UI (PLAN.md, milestone 3). Counts only: never merchants, amounts or
 * dates. Never sent anywhere.
 */
export type UsageEvent =
  | 'rule.created'
  | 'rule.edited'
  | 'rule.deleted'
  | 'rule.choice.all'
  | 'rule.choice.allButHandFiled'
  | 'rule.choice.none'
  /** "All but hand-filed" was on offer (some matches were filed by hand). */
  | 'rule.handFiledOffered'
  /** Transactions that moved with an edited rule to its new category. */
  | 'rule.edit.moved'
  /** Transactions the old version filed that the new version no longer matches. */
  | 'rule.edit.noLongerMatch'
  /** Of those, how many you chose to re-file. */
  | 'rule.edit.refiled'
  | 'rulePrompt.shown'
  | 'rulePrompt.accepted';

export type UsageCounts = Partial<Record<UsageEvent, number>>;

/** Plain-English labels, in display order. */
export const USAGE_LABELS: readonly (readonly [UsageEvent, string])[] = [
  ['rule.created', 'Rules created'],
  ['rule.edited', 'Rules edited'],
  ['rule.deleted', 'Rules deleted'],
  ['rule.choice.all', 'Applied to all past matches'],
  ['rule.choice.allButHandFiled', 'Applied to all but hand-filed'],
  ['rule.choice.none', 'Applied to none'],
  ['rule.handFiledOffered', '“All but hand-filed” offered'],
  ['rule.edit.moved', 'Moved with an edited rule'],
  ['rule.edit.noLongerMatch', 'No longer matched after an edit'],
  ['rule.edit.refiled', 'Re-filed after an edit'],
  ['rulePrompt.shown', '“Make a rule?” asked'],
  ['rulePrompt.accepted', '“Make a rule?” accepted'],
];

function choiceCounts(group: { toMove: string[]; handFiled: string[] }, choice: ApplyChoice) {
  const counts: UsageCounts = {};
  if (group.toMove.length + group.handFiled.length === 0) return counts;
  counts[`rule.choice.${choice}`] = 1;
  if (offersAllButHandFiled(group)) counts['rule.handFiledOffered'] = 1;
  return counts;
}

export function usageForNewRule(summary: NewRuleSummary, choice: ApplyChoice): UsageCounts {
  return { 'rule.created': 1, ...choiceCounts(summary, choice) };
}

export function usageForEdit(summary: RuleEditSummary, choices: EditChoices): UsageCounts {
  const counts: UsageCounts = { 'rule.edited': 1 };
  if (choices.move && summary.moving.length > 0) counts['rule.edit.moved'] = summary.moving.length;
  if (summary.noLongerMatch.length > 0) {
    counts['rule.edit.noLongerMatch'] = summary.noLongerMatch.length;
    if (choices.refile) counts['rule.edit.refiled'] = summary.noLongerMatch.length;
  }
  return { ...counts, ...choiceCounts(summary.newlyMatch, choices.newlyMatch) };
}
