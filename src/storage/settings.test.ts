import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { openMonarchyDb } from './db';
import {
  getSettingsSummary,
  removeApiKey,
  saveAiSetupStep,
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
      setupStep: null,
    });
  });

  it('saves a key and only ever summarizes it by its last 4 characters', async () => {
    const db = await freshDb();
    await saveApiKey(db, 'h1', `  ${KEY} `);
    const summary = await getSettingsSummary(db, 'h1');
    expect(summary).toEqual({ aiEnabled: false, keyHint: '••••WXYZ', setupStep: null });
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
      setupStep: null,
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
      setupStep: null,
    });
  });

  it('keeps each household’s settings separate', async () => {
    const db = await freshDb();
    await saveApiKey(db, 'h1', KEY);
    await setAiEnabled(db, 'h1', true);
    expect(await getSettingsSummary(db, 'h2')).toEqual({
      aiEnabled: false,
      keyHint: null,
      setupStep: null,
    });
  });
});

describe('AI setup progress', () => {
  const at = (iso: string) => ({ clock: { now: () => new Date(iso) } });

  it('remembers the step for 30 minutes', async () => {
    const db = await freshDb();
    await saveAiSetupStep(db, 'h1', 2, at('2026-12-12T10:00:00Z'));
    expect(await getSettingsSummary(db, 'h1', at('2026-12-12T10:20:00Z'))).toMatchObject({
      setupStep: 2,
    });
    expect(await getSettingsSummary(db, 'h1', at('2026-12-12T10:31:00Z'))).toMatchObject({
      setupStep: null,
    });
    expect(await getSettingsSummary(db, 'h2', at('2026-12-12T10:20:00Z'))).toMatchObject({
      setupStep: null,
    });
  });

  it('forgets it once a key is saved, or when you leave the walkthrough', async () => {
    const db = await freshDb();
    const now = at('2026-12-12T10:00:00Z');
    await saveAiSetupStep(db, 'h1', 4, now);
    await saveApiKey(db, 'h1', KEY);
    expect(await getSettingsSummary(db, 'h1', now)).toMatchObject({ setupStep: null });

    await saveAiSetupStep(db, 'h1', 1, now);
    await saveAiSetupStep(db, 'h1', null, now);
    expect(await getSettingsSummary(db, 'h1', now)).toMatchObject({ setupStep: null });
  });
});
