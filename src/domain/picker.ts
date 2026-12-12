import type { CategoryTree } from './categories';
import type { Id } from './model';
import { RELATED_WORDS } from './relatedWords';
import { SUBCATEGORY_DEFINITIONS, type SubcategoryDefinition } from './subcategoryDefinitions';
import type { UsageCounts } from './usage';

/**
 * Picking a sub-category without scrolling: a few guesses first, then search on the phone
 * by name, category, related words and the merchants in the definitions. Nothing typed is
 * stored or sent anywhere.
 */

export interface PickerOption {
  id: Id;
  name: string;
  categoryId: Id;
  categoryName: string;
}

/** Lowercase, no accents or apostrophes, "&" spelled out, words separated by single spaces. */
export function normalizeForSearch(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** How much a match in each place counts. Names beat related words beat categories. */
const WEIGHT = { name: 100, related: 60, category: 40, definition: 20 } as const;
/** Extra when the whole phrase is what was typed, or starts with it. */
const EXACT = 40;
const STARTS = 20;

interface Phrase {
  words: string[];
  text: string;
  weight: number;
}

const phrase = (raw: string, weight: number): Phrase => {
  const text = normalizeForSearch(raw);
  return { text, words: text.split(' '), weight };
};

/** Every query word starts some word of the phrase. */
function matches(query: string[], words: readonly string[]): boolean {
  return query.every((q) => words.some((w) => w.startsWith(q)));
}

function score(query: string[], queryText: string, phrases: readonly Phrase[]): number {
  let best = 0;
  for (const p of phrases) {
    if (!matches(query, p.words)) continue;
    const bonus = p.text === queryText ? EXACT : p.text.startsWith(queryText) ? STARTS : 0;
    best = Math.max(best, p.weight + bonus);
  }
  return best;
}

/** The definition's "covers" text, split into its parts ("Uber, Lyft, Waymo, taxis"). */
const definitionParts = (definition: SubcategoryDefinition | undefined) =>
  definition ? definition.covers.split(/[,()]/).filter((part) => part.trim() !== '') : [];

/** Sub-categories you can pick (not archived), in list order. */
export function pickableOptions(tree: readonly CategoryTree[]): PickerOption[] {
  return tree
    .filter(({ category }) => !category.archived)
    .flatMap(({ category, subcategories }) =>
      subcategories
        .filter((s) => !s.archived)
        .map((s) => ({
          id: s.id,
          name: s.name,
          categoryId: category.id,
          categoryName: category.name,
        })),
    );
}

/** Best match first; ties keep list order. Built-ins also match related words and definitions. */
export function searchSubcategories(
  input: string,
  tree: readonly CategoryTree[],
  {
    related = RELATED_WORDS,
    definitions = SUBCATEGORY_DEFINITIONS,
  }: {
    related?: Readonly<Record<string, readonly string[]>>;
    definitions?: Readonly<Record<string, SubcategoryDefinition>>;
  } = {},
): PickerOption[] {
  const queryText = normalizeForSearch(input);
  if (queryText === '') return [];
  const query = queryText.split(' ');
  const keyOf = new Map(tree.flatMap((e) => e.subcategories.map((s) => [s.id, s.key] as const)));

  return pickableOptions(tree)
    .map((option, order) => {
      const key = keyOf.get(option.id) ?? null;
      const phrases = [
        phrase(option.name, WEIGHT.name),
        phrase(option.categoryName, WEIGHT.category),
        ...(key === null
          ? []
          : [
              ...(related[key] ?? []).map((w) => phrase(w, WEIGHT.related)),
              ...definitionParts(definitions[key]).map((d) => phrase(d, WEIGHT.definition)),
            ]),
      ];
      return { option, order, score: score(query, queryText, phrases) };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map((r) => r.option);
}

/** "+ New sub-category" from a search: its name, and the category it probably goes in. */
export interface NewSubcategoryOffer {
  name: string;
  /** null when nothing typed matches anything. */
  categoryId: Id | null;
}

/**
 * Offered at the end of search results, named from what was typed ("dog walker" →
 * "Dog walker"). The category is the top result's: for the whole search, else for its
 * words, longest first ("dog" finds Pets). Not offered when that name already exists.
 */
export function newSubcategoryOffer(
  input: string,
  tree: readonly CategoryTree[],
): NewSubcategoryOffer | null {
  const typed = input.trim().replace(/\s+/g, ' ');
  if (typed === '') return null;
  const name = typed.charAt(0).toUpperCase() + typed.slice(1);
  const key = normalizeForSearch(name);
  if (pickableOptions(tree).some((o) => normalizeForSearch(o.name) === key)) return null;

  const words = [...new Set(key.split(' '))].sort((a, b) => b.length - a.length);
  for (const query of [key, ...words]) {
    const [best] = searchSubcategories(query, tree);
    if (best) return { name, categoryId: best.categoryId };
  }
  return { name, categoryId: null };
}

export const MAX_GUESSES = 3;

/**
 * Up to 3 one-tap guesses: how you (or your rules) filed the same merchant, most often
 * first; then AI's saved answer for it; then your recent picks. Never the current choice,
 * a repeat, or an archived sub-category.
 */
export function guessSubcategories(
  tree: readonly CategoryTree[],
  {
    current,
    merchantFilings,
    aiAnswer,
    recent,
  }: {
    current: Id | null;
    /** One entry per transaction with the same merchant that you or a rule filed. */
    merchantFilings: readonly Id[];
    aiAnswer: Id | null;
    /** Newest first. */
    recent: readonly Id[];
  },
): PickerOption[] {
  const counts = new Map<Id, number>();
  for (const id of merchantFilings) counts.set(id, (counts.get(id) ?? 0) + 1);
  // Map keeps first-seen order, so ties go to the first one listed.
  const byMerchant = [...counts].sort((a, b) => b[1] - a[1]).map(([id]) => id);

  const pickable = new Map(pickableOptions(tree).map((o) => [o.id, o]));
  const guesses: PickerOption[] = [];
  for (const id of [...byMerchant, ...(aiAnswer === null ? [] : [aiAnswer]), ...recent]) {
    const option = pickable.get(id);
    if (!option || id === current || guesses.includes(option)) continue;
    guesses.push(option);
    if (guesses.length === MAX_GUESSES) break;
  }
  return guesses;
}

export const MAX_RECENT_PICKS = 10;

/** Recent picks after picking `id`: it goes first, once. */
export function addRecentPick(recent: readonly Id[], id: Id): Id[] {
  return [id, ...recent.filter((r) => r !== id)].slice(0, MAX_RECENT_PICKS);
}

export type PickSource =
  | { from: 'guess' }
  /** `rank` counts from 1. */
  | { from: 'search'; rank: number }
  /** From the full list; `searched` if something was typed first (search missed). */
  | { from: 'list'; searched: boolean }
  /** A sub-category made from the search ("+ New sub-category"). */
  | { from: 'new' };

const RANK_EVENTS = ['picker.rank1', 'picker.rank2', 'picker.rank3'] as const;

/** Usage counts for a pick. Never what was typed. */
export function usageForPick(source: PickSource): UsageCounts {
  switch (source.from) {
    case 'guess':
      return { 'picker.fromGuess': 1 };
    case 'search': {
      const rank = RANK_EVENTS[source.rank - 1] ?? 'picker.rank4plus';
      return { 'picker.fromSearch': 1, [rank]: 1 };
    }
    case 'list':
      return source.searched ? { 'picker.listAfterSearch': 1 } : { 'picker.listOnly': 1 };
    case 'new':
      return { 'picker.newSubcategory': 1 };
  }
}
