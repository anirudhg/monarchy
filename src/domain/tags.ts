import type { Id, Tag } from './model';

/** The built-in One-off tag's id, the same in every household (decision 0031). */
export const ONE_OFF_TAG = 'one-off';

export const MAX_TAG_NAME_LENGTH = 40;

/** A tag name with its spaces tidied. */
export function tidyTagName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/** Why a tag can't have this name, or null if it can. `others` are the household's other tags. */
export function checkTagName(name: string, others: readonly Pick<Tag, 'name'>[]): string | null {
  const tidy = tidyTagName(name);
  if (tidy === '') return 'Enter a name.';
  if (tidy.length > MAX_TAG_NAME_LENGTH) {
    return `Keep the name to ${String(MAX_TAG_NAME_LENGTH)} characters or fewer.`;
  }
  const taken = others.find((t) => t.name.toLowerCase() === tidy.toLowerCase());
  return taken ? `You already have a tag called ${taken.name}.` : null;
}

/** One-off first, then yours by name. */
export function sortTags<T extends Tag>(tags: readonly T[]): T[] {
  return [...tags].sort(
    (a, b) =>
      Number(b.key === 'one-off') - Number(a.key === 'one-off') ||
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
  );
}

/** The built-in tag before it's renamed (it's only stored once it is). */
export function oneOffTag(householdId: Id): Tag {
  return { id: ONE_OFF_TAG, householdId, name: 'One-off', key: 'one-off' };
}

/** Whether all, some or none of these transactions have the tag (none when there are none). */
export function tagCoverage(
  transactions: readonly { tagIds: readonly Id[] }[],
  tagId: Id,
): 'all' | 'some' | 'none' {
  const tagged = transactions.filter((t) => t.tagIds.includes(tagId)).length;
  if (tagged === 0) return 'none';
  return tagged === transactions.length ? 'all' : 'some';
}
