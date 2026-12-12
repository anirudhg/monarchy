import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { openMonarchyDb } from './db';
import {
  getSettingsSummary,
  markAiOffered,
  removeApiKey,
  saveApiKey,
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
      aiOffered: false,
      aiLog: [],
      cleanupRules: { updated: [], check: [] },
    });
  });

  it('saves a key and only ever summarizes it by its last 4 characters', async () => {
    const db = await freshDb();
    await saveApiKey(db, 'h1', `  ${KEY} `);
    const summary = await getSettingsSummary(db, 'h1');
    expect(summary).toEqual({
      aiEnabled: false,
      keyHint: '••••WXYZ',
      aiOffered: false,
      aiLog: [],
      cleanupRules: { updated: [], check: [] },
    });
    expect(JSON.stringify(summary)).not.toContain('sk-ant');
  });

  it('refuses a malformed key with a message that does not repeat it', async () => {
    const db = await freshDb();
    const attempt = saveApiKey(db, 'h1', 'sk-proj-not-anthropic-1234567890');
    await expect(attempt).rejects.toThrow(SettingsError);
    await expect(attempt).rejects.not.toThrow(/sk-proj/);
    expect(await getSettingsSummary(db, 'h1')).toEqual({
      aiEnabled: false,
      keyHint: null,
      aiOffered: false,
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
      aiOffered: false,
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
      aiOffered: false,
      aiLog: [],
      cleanupRules: { updated: [], check: [] },
    });
  });
});

describe('the AI offer after an import', () => {
  it('is shown until answered, once per household', async () => {
    const db = await freshDb();
    expect(await getSettingsSummary(db, 'h1')).toMatchObject({ aiOffered: false });
    await markAiOffered(db, 'h1');
    expect(await getSettingsSummary(db, 'h1')).toMatchObject({ aiOffered: true });
    expect(await getSettingsSummary(db, 'h2')).toMatchObject({ aiOffered: false });
  });
});
