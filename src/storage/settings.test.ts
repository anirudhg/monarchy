import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import type { CsvLayout } from '../domain/model';
import { NO_FILTER } from '../domain/transactionFilter';
import { openMonarchyDb } from './db';
import {
  getSavedReports,
  getSettingsSummary,
  listCsvLayouts,
  readAiKey,
  saveReport,
  removeApiKey,
  saveApiKey,
  saveCsvLayout,
  setAiEnabled,
  SettingsError,
} from './settings';
import type { MonarchyDb } from './schema';

const KEY = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789-WXYZ';
let counter = 0;
const opened: MonarchyDb[] = [];

async function freshDb(): Promise<MonarchyDb> {
  const db = await openMonarchyDb(`settings-${String(++counter)}`);
  opened.push(db);
  return db;
}

afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

describe('settings', () => {
  it('starts with AI off and no key', async () => {
    const db = await freshDb();
    expect(await getSettingsSummary(db, 'h1')).toEqual({
      aiEnabled: false,
      keyHint: null,
      provider: null,
      aiLog: [],
      cleanupRules: { updated: [], check: [] },
    });
  });

  it('saves a key and only ever summarizes it by its last 4 characters', async () => {
    const db = await freshDb();
    await saveApiKey(db, 'h1', `  ${KEY} `);
    const summary = await getSettingsSummary(db, 'h1');
    expect(summary).toEqual({
      // Adding a key turns AI on (decision 0008, amended).
      aiEnabled: true,
      keyHint: '••••WXYZ',
      provider: 'anthropic',
      aiLog: [],
      cleanupRules: { updated: [], check: [] },
    });
    expect(JSON.stringify(summary)).not.toContain('sk-ant');
  });

  it('saves an OpenAI key with its provider, and the next key replaces it, provider and all', async () => {
    const db = await freshDb();
    const openai = 'sk-proj-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-abcd';
    await saveApiKey(db, 'h1', openai, 'openai');
    expect(await getSettingsSummary(db, 'h1')).toMatchObject({
      keyHint: '••••abcd',
      provider: 'openai',
    });
    expect(await readAiKey(db, 'h1')).toEqual({ apiKey: openai, provider: 'openai' });
    await saveApiKey(db, 'h1', KEY, 'anthropic');
    expect(await readAiKey(db, 'h1')).toEqual({ apiKey: KEY, provider: 'anthropic' });
    await removeApiKey(db, 'h1');
    expect(await readAiKey(db, 'h1')).toBeNull();
    expect(await getSettingsSummary(db, 'h1')).toMatchObject({ keyHint: null, provider: null });
  });

  it('reads a key saved before there was a choice as Anthropic’s', async () => {
    const db = await freshDb();
    await db.put('settings', { householdId: 'h1', aiEnabled: true, apiKey: KEY });
    expect(await readAiKey(db, 'h1')).toEqual({ apiKey: KEY, provider: 'anthropic' });
    expect(await getSettingsSummary(db, 'h1')).toMatchObject({ provider: 'anthropic' });
  });

  it('refuses a malformed key with a message that does not repeat it', async () => {
    const db = await freshDb();
    const attempt = saveApiKey(db, 'h1', 'sk-proj-not-anthropic-1234567890');
    await expect(attempt).rejects.toThrow(SettingsError);
    await expect(attempt).rejects.not.toThrow(/sk-proj/);
    expect(await getSettingsSummary(db, 'h1')).toEqual({
      aiEnabled: false,
      keyHint: null,
      provider: null,
      aiLog: [],
      cleanupRules: { updated: [], check: [] },
    });
  });

  it('turns AI on only with a key, and removing the key turns it off', async () => {
    const db = await freshDb();
    await expect(setAiEnabled(db, 'h1', true)).rejects.toThrow(SettingsError);
    await saveApiKey(db, 'h1', KEY);
    await setAiEnabled(db, 'h1', true);
    expect(await getSettingsSummary(db, 'h1')).toMatchObject({ aiEnabled: true });
    await removeApiKey(db, 'h1');
    expect(await getSettingsSummary(db, 'h1')).toEqual({
      aiEnabled: false,
      keyHint: null,
      provider: null,
      aiLog: [],
      cleanupRules: { updated: [], check: [] },
    });
  });

  it('keeps each household’s settings separate', async () => {
    const db = await freshDb();
    await saveApiKey(db, 'h1', KEY);
    await setAiEnabled(db, 'h1', true);
    expect(await getSettingsSummary(db, 'h2')).toEqual({
      aiEnabled: false,
      keyHint: null,
      provider: null,
      aiLog: [],
      cleanupRules: { updated: [], check: [] },
    });
  });
});

describe('csv layouts', () => {
  it('keeps one set of columns per layout, for this household only', async () => {
    const db = await freshDb();
    const layout: CsvLayout = {
      key: 'names:date|payee|amount',
      hasHeader: true,
      date: 0,
      description: 1,
      amount: { kind: 'one', column: 2, moneyOut: 'negative' },
      name: 'Credit union',
    };
    await saveCsvLayout(db, 'h1', layout);
    await saveCsvLayout(db, 'h1', { ...layout, name: 'Credit union checking' });
    await saveCsvLayout(db, 'h1', { ...layout, key: 'columns:4' });
    expect((await listCsvLayouts(db, 'h1')).map((l) => [l.key, l.name])).toEqual([
      ['names:date|payee|amount', 'Credit union checking'],
      ['columns:4', 'Credit union'],
    ]);
    expect(await listCsvLayouts(db, 'h2')).toEqual([]);
  });
});

describe('saved reports', () => {
  it('keeps each report’s own saved filter, for this household only', async () => {
    const db = await freshDb();
    expect(await getSavedReports(db, 'h1')).toEqual({});
    const kids = { ...NO_FILTER, onlyTags: ['kids'], leaveOutTags: ['one-off'] };
    await saveReport(db, 'h1', 'spending', { filter: kids, period: 'year' });
    await saveReport(db, 'h1', 'recurring', { filter: NO_FILTER, every: 'month' });
    await saveReport(db, 'h1', 'spending', { filter: kids, period: 'month' });
    expect(await getSavedReports(db, 'h1')).toEqual({
      spending: { filter: kids, period: 'month' },
      recurring: { filter: NO_FILTER, every: 'month' },
    });
    expect(await getSavedReports(db, 'h2')).toEqual({});
  });

  it('never saves dates: the report’s period sets them', async () => {
    const db = await freshDb();
    await saveReport(db, 'h1', 'trends', {
      filter: { ...NO_FILTER, from: '2026-01-01', to: '2026-12-31' },
    });
    expect((await getSavedReports(db, 'h1')).trends?.filter).toEqual(NO_FILTER);
  });

  it('reads a filter saved before a part existed with that part empty', async () => {
    const db = await freshDb();
    await db.put('settings', {
      householdId: 'h1',
      aiEnabled: false,
      apiKey: null,
      // As if saved before tags existed.
      savedReports: { cashFlow: { filter: { subcategories: null, accounts: ['a1'] } } },
    } as unknown as Parameters<typeof db.put<'settings'>>[1]);
    expect((await getSavedReports(db, 'h1')).cashFlow?.filter).toEqual({
      ...NO_FILTER,
      accounts: ['a1'],
    });
  });
});
