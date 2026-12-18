import {
  addToAiLog,
  aiLogRows,
  type AiLogMonth,
  type AiLogRow,
  type MonthKey,
} from '../domain/aiLog';
import type { CsvLayout, Id, Rule, Settings } from '../domain/model';
import {
  REPORTS,
  reportFilter,
  type Report,
  type SavedReport,
  type SavedReports,
} from '../domain/savedReports';
import { checkApiKey, keyHint } from '../domain/settings';
import { abortQuietly } from './abort';
import type { MonarchyDb } from './schema';

/** A settings change that can't be made. The message is safe to show and never holds the key. */
export class SettingsError extends Error {
  override name = 'SettingsError';
}

/** What Settings shows. The key itself never reaches the screen, only its last 4 characters. */
export interface SettingsSummary {
  aiEnabled: boolean;
  keyHint: string | null;
  /** AI's picks and how many you changed, newest month first. */
  aiLog: AiLogRow[];
  /** Rules the merchant name cleanup updated, and those to check, until dismissed. */
  cleanupRules: { updated: Rule[]; check: Rule[] };
}

export const defaultSettings = (householdId: Id): Settings => ({
  householdId,
  aiEnabled: false,
  apiKey: null,
});

async function update(
  db: MonarchyDb,
  householdId: Id,
  change: (current: Settings) => Settings,
): Promise<void> {
  const tx = db.transaction('settings', 'readwrite');
  try {
    const current = (await tx.store.get(householdId)) ?? defaultSettings(householdId);
    await tx.store.put(change(current));
    await tx.done;
  } catch (error) {
    abortQuietly(tx);
    throw error;
  }
}

export async function getSettingsSummary(
  db: MonarchyDb,
  householdId: Id,
): Promise<SettingsSummary> {
  const settings = (await db.get('settings', householdId)) ?? defaultSettings(householdId);
  return {
    aiEnabled: settings.aiEnabled,
    keyHint: settings.apiKey === null ? null : keyHint(settings.apiKey),
    aiLog: aiLogRows(settings.aiLog ?? {}),
    cleanupRules: {
      updated: await rulesById(db, householdId, settings.cleanupRules?.updated ?? []),
      check: await rulesById(db, householdId, settings.cleanupRules?.check ?? []),
    },
  };
}

/** The rules that still exist, as they are now. */
async function rulesById(db: MonarchyDb, householdId: Id, ids: readonly Id[]): Promise<Rule[]> {
  const rules = await Promise.all(ids.map((id) => db.get('rules', id)));
  return rules.filter((r): r is Rule => r?.householdId === householdId);
}

/** The notice about rules and the merchant name cleanup was read. */
export async function dismissCleanupRules(db: MonarchyDb, householdId: Id): Promise<void> {
  await update(db, householdId, (s) => ({ ...s, cleanupRules: { updated: [], check: [] } }));
}

export async function saveApiKey(db: MonarchyDb, householdId: Id, input: string): Promise<void> {
  const checked = checkApiKey(input);
  if (!checked.ok) throw new SettingsError(checked.message);
  await update(db, householdId, (s) => ({ ...s, apiKey: checked.key }));
}

/** Deletes the key, and turns AI off with it. */
export async function removeApiKey(db: MonarchyDb, householdId: Id): Promise<void> {
  await update(db, householdId, (s) => ({ ...s, apiKey: null, aiEnabled: false }));
}

export async function setAiEnabled(db: MonarchyDb, householdId: Id, on: boolean): Promise<void> {
  await update(db, householdId, (s) => {
    if (on && s.apiKey === null) throw new SettingsError('Add an API key first.');
    return { ...s, aiEnabled: on };
  });
}

/** Adds to this month's AI log (domain/aiLog.ts). */
export async function logAi(
  db: MonarchyDb,
  householdId: Id,
  month: MonthKey,
  add: Partial<AiLogMonth>,
): Promise<void> {
  await update(db, householdId, (s) => ({ ...s, aiLog: addToAiLog(s.aiLog ?? {}, month, add) }));
}

/** The key itself, for the AI request only (storage/ai.ts). Never pass it to the screen. */
export async function readApiKey(db: MonarchyDb, householdId: Id): Promise<string | null> {
  return (await db.get('settings', householdId))?.apiKey ?? null;
}

/** Columns chosen for other banks' CSV files. */
export async function listCsvLayouts(db: MonarchyDb, householdId: Id): Promise<CsvLayout[]> {
  return (await db.get('settings', householdId))?.csvLayouts ?? [];
}

/** Keeps a bank's columns for its later files, in place of any chosen before for the same key. */
export async function saveCsvLayout(
  db: MonarchyDb,
  householdId: Id,
  layout: CsvLayout,
): Promise<void> {
  await update(db, householdId, (s) => ({
    ...s,
    csvLayouts: [...(s.csvLayouts ?? []).filter((l) => l.key !== layout.key), layout],
  }));
}

/** What each report opens with, as you last saved it. */
export async function getSavedReports(db: MonarchyDb, householdId: Id): Promise<SavedReports> {
  const saved = (await db.get('settings', householdId))?.savedReports ?? {};
  const read: SavedReports = {};
  for (const report of REPORTS) {
    const one = saved[report];
    if (one) read[report] = { ...one, filter: reportFilter(one.filter) };
  }
  return read;
}

/** Keeps what a report opens with, in place of what was saved before. */
export async function saveReport(
  db: MonarchyDb,
  householdId: Id,
  report: Report,
  saved: SavedReport,
): Promise<void> {
  await update(db, householdId, (s) => ({
    ...s,
    savedReports: { ...s.savedReports, [report]: { ...saved, filter: reportFilter(saved.filter) } },
  }));
}
