import type { AiLog } from './aiLog';
import type { CurrencyCode, Minor } from './money';
import type { SavedReports } from './savedReports';

/**
 * Core data model. Everything belongs to a household: v1 has one, but
 * partners share a household and friends get their own, so every record
 * carries householdId and every query filters on it.
 */

export type Id = string;
/** Calendar date with no time zone: "YYYY-MM-DD". Bank statements are date-only. */
export type IsoDate = string;
/** Instant: ISO 8601 with time zone, e.g. new Date().toISOString(). */
export type IsoDateTime = string;

export interface Household {
  id: Id;
  name: string;
  currency: CurrencyCode;
  createdAt: IsoDateTime;
}

/** `other`: a bank whose columns were chosen on import (decision 0023). */
export type Institution = 'chase' | 'amex' | 'wells-fargo' | 'other';
export type AccountKind = 'checking' | 'credit_card';
/** Which bank export a file came from. `csv`: another bank's, read with its chosen columns. */
export type StatementSource = 'chase-card' | 'chase-checking' | 'amex' | 'wells-fargo' | 'csv';

export interface Account {
  id: Id;
  householdId: Id;
  name: string;
  institution: Institution;
  kind: AccountKind;
  /** Last 4 digits, when known (Chase puts them in export file names). */
  last4: string | null;
  currency: CurrencyCode;
  createdAt: IsoDateTime;
}

/**
 * How a category counts in reports. Shown as Income, Spending, Saving and Other.
 * - income: counts toward income
 * - expense: counts toward spending
 * - saving: money put away (529, retirement, brokerage). Not spending.
 * - transfer ("Other"): money moving between your own accounts, card payments
 *   included. Excluded from income, spending and saving.
 */
export type CategoryKind = 'income' | 'expense' | 'saving' | 'transfer';

/** Top level, e.g. "Food & Dining". Monarch calls this a group. */
export interface Category {
  id: Id;
  householdId: Id;
  /** Stable key for built-ins (e.g. "food"), so seeds and rules survive renames. Null for user-made. */
  key: string | null;
  name: string;
  kind: CategoryKind;
  sortOrder: number;
  archived: boolean;
}

/** Second level, e.g. "Groceries". Transactions are filed under a sub-category. */
export interface Subcategory {
  id: Id;
  householdId: Id;
  categoryId: Id;
  key: string | null;
  name: string;
  sortOrder: number;
  archived: boolean;
}

/**
 * Who decided a transaction's sub-category.
 * system = built-in card-payment detection at import, removed in v0.5 (rules replace it);
 * kept because older transactions carry it.
 */
export type CategorySource = 'system' | 'rule' | 'llm' | 'bank' | 'user';

export interface Transaction {
  id: Id;
  householdId: Id;
  accountId: Id;
  importId: Id;
  /** Date the transaction happened (the statement's posting or transaction date). */
  date: IsoDate;
  /** Signed: negative is money out, positive is money in. */
  amount: Minor;
  currency: CurrencyCode;
  /** Description exactly as the bank wrote it. Never edited. */
  description: string;
  /** Cleaned-up merchant name used for rules, dedup and display. */
  merchant: string;
  /** The bank's own category, if the export has one. */
  bankCategory: string | null;
  subcategoryId: Id | null;
  categorySource: CategorySource | null;
  /** Its tags, in the order added (decision 0031). One-off is one of them. */
  tagIds: Id[];
  note: string | null;
  /** Content fingerprint for duplicate detection; see the import module. */
  dedupKey: string;
  createdAt: IsoDateTime;
}

/**
 * A label you give transactions, across categories: Kids, a trip (decision 0031). One-off is
 * built in: it can be renamed but not deleted.
 */
export interface Tag {
  id: Id;
  householdId: Id;
  name: string;
  /** 'one-off' for the built-in tag. Absent: one you made. */
  key?: 'one-off';
}

/** Which text a rule looks at: the cleaned-up merchant, or the bank's description as written. */
export type RuleField = 'merchant' | 'description';
export type TextMatch = 'contains' | 'startsWith' | 'endsWith';

/** Money in (a positive amount) or money out (negative). */
export type RuleDirection = 'in' | 'out';

/** What a rule matches. Text ignores case and extra spaces; bounds are inclusive. */
export interface RuleCriteria {
  field: RuleField;
  match: TextMatch;
  text: string;
  /** Compared with the amount's size, ignoring sign: "under $100" means either direction. */
  minAmount: Minor | null;
  maxAmount: Minor | null;
  fromDate: IsoDate | null;
  toDate: IsoDate | null;
  /** Only money in, or only money out. Absent (older rules too): either. */
  direction?: RuleDirection;
}

/** Files matching transactions under a sub-category, at import and when you choose to apply it. */
export interface Rule extends RuleCriteria {
  id: Id;
  householdId: Id;
  /** Where it files what it matches. Null: it only tags (or renames). */
  subcategoryId: Id | null;
  /** Tags it adds to what it matches, whichever rule files it. Absent: none (decision 0031). */
  tagIds?: Id[];
  /**
   * The merchant name to give what it matches ("Uber One" for Uber at $9.99), whoever filed
   * it. Absent: names stay as cleaned up.
   */
  rename?: string;
  /** When it was created or last edited. When two rules match, the newest wins. */
  savedAt: IsoDateTime;
}

/**
 * One household's app settings. The API key stays on the phone and is only ever sent to
 * its provider's API, with every safeguard in decisions 0008 and 0034.
 */
export interface Settings {
  householdId: Id;
  aiEnabled: boolean;
  apiKey: string | null;
  /** Whose key it is. Absent: Anthropic's, as every key was before OpenAI (decision 0034). */
  aiProvider?: 'anthropic' | 'openai';
  /** No longer read: AI is offered after every import until it’s on (2026-12-16). Kept in old records. */
  aiOffered?: boolean;
  /** Sub-categories you picked by hand, newest first, for picker guesses. Absent: none yet. */
  recentPicks?: Id[];
  /** AI's picks and how many you changed, by month. Absent: nothing logged yet. */
  aiLog?: AiLog;
  /** The merchant cleanup version stored names were made with. Absent: none yet. */
  merchantCleanup?: number;
  /** Rules the last cleanup changed or couldn't, until you dismiss the notice. */
  cleanupRules?: { updated: Id[]; check: Id[] };
  /** Columns chosen for other banks' CSV files, by layout key. Absent: none yet. */
  csvLayouts?: CsvLayout[];
  /** What each report opens with, once you save it (decision 0031). Absent: none saved. */
  savedReports?: SavedReports;
}

/**
 * Which column is which, in a CSV file from a bank Monarchy doesn't know: chosen once, on
 * import, and kept for that bank's later files (decision 0023). Read by `import/layout.ts`.
 */
export interface CsvLayout {
  /** The files it's for: their column names, or how many columns there are without them. */
  key: string;
  /** The first row is column names, not a transaction. */
  hasHeader: boolean;
  date: number;
  description: number;
  amount:
    | { kind: 'one'; column: number; moneyOut: 'negative' | 'positive' }
    | { kind: 'two'; out: number; in: number };
  /** The account its transactions go into, like "Citi card". Empty until it's named. */
  name: string;
}

export interface Import {
  id: Id;
  householdId: Id;
  accountId: Id;
  source: StatementSource;
  fileName: string;
  importedAt: IsoDateTime;
  /** Date range the file covers, used to show "not uploaded yet" gaps. */
  coversFrom: IsoDate;
  coversTo: IsoDate;
  rowCount: number;
  addedCount: number;
  duplicateCount: number;
}
