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
  | 'rulePrompt.accepted'
  /** Category picker (domain/picker.ts): where each pick came from. */
  | 'picker.fromGuess'
  | 'picker.fromSearch'
  /** Picked from the full list after typing a search: search missed. */
  | 'picker.listAfterSearch'
  /** Picked from the full list without searching: guesses missed. */
  | 'picker.listOnly'
  /** Typed a search, then left without picking. */
  | 'picker.searchNoPick'
  /** Which search result was picked. */
  | 'picker.rank1'
  | 'picker.rank2'
  | 'picker.rank3'
  | 'picker.rank4plus'
  /** AI categorizing on imports: transactions it filed, and ones it was unsure of. */
  | 'ai.categorized'
  | 'ai.unsure'
  /** Transactions AI filed that you then moved to another category. */
  | 'ai.pickChanged';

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
  ['picker.fromGuess', 'Picked a guess'],
  ['picker.fromSearch', 'Picked a search result'],
  ['picker.rank1', '…the first result'],
  ['picker.rank2', '…the second result'],
  ['picker.rank3', '…the third result'],
  ['picker.rank4plus', '…a later result'],
  ['picker.listAfterSearch', 'Picked from the list after searching'],
  ['picker.listOnly', 'Picked from the list without searching'],
  ['picker.searchNoPick', 'Searched without picking'],
  ['ai.categorized', 'Categorized by AI'],
  ['ai.unsure', 'AI unsure'],
  ['ai.pickChanged', 'AI picks you changed'],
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
