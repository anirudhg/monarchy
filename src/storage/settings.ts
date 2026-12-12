import type { Id, Settings } from '../domain/model';
import { resumeAiSetup } from '../domain/aiSetup';
import { checkApiKey, keyHint } from '../domain/settings';
import { defaultDeps, type Deps } from './households';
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
  /** The "Set up AI" step to reopen at, if it was left recently. */
  setupStep: number | null;
}

const defaults = (householdId: Id): Settings => ({ householdId, aiEnabled: false, apiKey: null });

async function update(
  db: MonarchyDb,
  householdId: Id,
  change: (current: Settings) => Settings,
): Promise<void> {
  const tx = db.transaction('settings', 'readwrite');
  try {
    const current = (await tx.store.get(householdId)) ?? defaults(householdId);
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
  deps: Pick<Deps, 'clock'> = defaultDeps,
): Promise<SettingsSummary> {
  const settings = (await db.get('settings', householdId)) ?? defaults(householdId);
  return {
    aiEnabled: settings.aiEnabled,
    keyHint: settings.apiKey === null ? null : keyHint(settings.apiKey),
    setupStep: resumeAiSetup(settings.aiSetup ?? null, deps.clock.now()),
  };
}

/** Remembers the walkthrough step (null when it's left), so it reopens there. */
export async function saveAiSetupStep(
  db: MonarchyDb,
  householdId: Id,
  step: number | null,
  deps: Pick<Deps, 'clock'> = defaultDeps,
): Promise<void> {
  const at = deps.clock.now().toISOString();
  await update(db, householdId, (s) => ({ ...s, aiSetup: step === null ? null : { step, at } }));
}

export async function saveApiKey(db: MonarchyDb, householdId: Id, input: string): Promise<void> {
  const checked = checkApiKey(input);
  if (!checked.ok) throw new SettingsError(checked.message);
  await update(db, householdId, (s) => ({ ...s, apiKey: checked.key, aiSetup: null }));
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
