import type { Id } from '../domain/model';
import type {
  CheckIn,
  PayLine,
  PaycheckTemplate,
  PayVersion,
  ShareVest,
} from '../domain/paychecks';
import { abortQuietly } from './abort';
import { defaultDeps, type Deps } from './households';
import type { MonarchyDb } from './schema';

/** A paycheck change that can't be made. The message is safe to show. */
export class PaycheckChangeError extends Error {
  override name = 'PaycheckChangeError';
}

function begin(db: MonarchyDb) {
  return db.transaction(['paychecks', 'subcategories'], 'readwrite');
}
type Tx = ReturnType<typeof begin>;

/** A household's paycheck templates, oldest first (the order in which they match). */
export async function listPaychecks(db: MonarchyDb, householdId: Id): Promise<PaycheckTemplate[]> {
  const all = await db.getAllFromIndex('paychecks', 'householdId', householdId);
  return all.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

async function templateIn(tx: Tx, householdId: Id, id: Id): Promise<PaycheckTemplate> {
  const template = await tx.objectStore('paychecks').get(id);
  if (template?.householdId !== householdId) {
    throw new PaycheckChangeError('That paycheck no longer exists.');
  }
  return template;
}

/** Trims names and checks every line's sub-category is the household's. */
async function checkLines(tx: Tx, householdId: Id, lines: readonly PayLine[]): Promise<PayLine[]> {
  const checked: PayLine[] = [];
  for (const line of lines) {
    const name = line.name.trim();
    if (name === '') throw new PaycheckChangeError('Give every line a name.');
    if (line.subcategoryId !== null) {
      const subcategory = await tx.objectStore('subcategories').get(line.subcategoryId);
      if (subcategory?.householdId !== householdId) {
        throw new PaycheckChangeError('That sub-category no longer exists.');
      }
    }
    checked.push({ ...line, name });
  }
  return checked;
}

/** Runs a change in one transaction, aborting it on any error. */
async function inTransaction<T>(db: MonarchyDb, work: (tx: Tx) => Promise<T>): Promise<T> {
  const tx = begin(db);
  try {
    const result = await work(tx);
    await tx.done;
    return result;
  } catch (error) {
    abortQuietly(tx);
    throw error;
  }
}

export interface PaycheckInput {
  /** Null makes a new template. */
  id: Id | null;
  name: string;
  merchantKey: string;
  /** Replaces a version from the same date; otherwise added in date order. */
  version: PayVersion;
}

/** Saves a template, or an update to one from a date on. */
export async function savePaycheck(
  db: MonarchyDb,
  householdId: Id,
  input: PaycheckInput,
  deps: Deps = defaultDeps,
): Promise<PaycheckTemplate> {
  return inTransaction(db, async (tx) => {
    const name = input.name.trim();
    if (name === '') throw new PaycheckChangeError('Give the paycheck a name.');
    const version = {
      ...input.version,
      lines: await checkLines(tx, householdId, input.version.lines),
    };
    const before = input.id === null ? null : await templateIn(tx, householdId, input.id);
    const versions = [...(before?.versions ?? []).filter((v) => v.from !== version.from), version];
    versions.sort((a, b) => a.from.localeCompare(b.from));
    const template: PaycheckTemplate = {
      id: before?.id ?? deps.ids.newId(),
      householdId,
      name,
      merchantKey: input.merchantKey,
      versions,
      vests: before?.vests ?? [],
      checkIns: before?.checkIns ?? [],
      createdAt: before?.createdAt ?? deps.clock.now().toISOString(),
    };
    await tx.objectStore('paychecks').put(template);
    return template;
  });
}

export async function deletePaycheck(db: MonarchyDb, householdId: Id, id: Id): Promise<void> {
  await inTransaction(db, async (tx) => {
    await templateIn(tx, householdId, id);
    await tx.objectStore('paychecks').delete(id);
  });
}

/** Changes one template in place. */
async function change(
  db: MonarchyDb,
  householdId: Id,
  id: Id,
  edit: (template: PaycheckTemplate) => PaycheckTemplate,
): Promise<void> {
  await inTransaction(db, async (tx) => {
    const template = await templateIn(tx, householdId, id);
    await tx.objectStore('paychecks').put(edit(template));
  });
}

/** Saves a share vest, new when its id is null. */
export async function saveVest(
  db: MonarchyDb,
  householdId: Id,
  templateId: Id,
  input: Omit<ShareVest, 'id'> & { id: Id | null },
  deps: Deps = defaultDeps,
): Promise<ShareVest> {
  return inTransaction(db, async (tx) => {
    const template = await templateIn(tx, householdId, templateId);
    const vest: ShareVest = {
      id: input.id ?? deps.ids.newId(),
      date: input.date,
      lines: await checkLines(tx, householdId, input.lines),
    };
    const vests = [...template.vests.filter((v) => v.id !== vest.id), vest];
    vests.sort((a, b) => a.date.localeCompare(b.date));
    await tx.objectStore('paychecks').put({ ...template, vests });
    return vest;
  });
}

export async function deleteVest(
  db: MonarchyDb,
  householdId: Id,
  templateId: Id,
  vestId: Id,
): Promise<void> {
  await change(db, householdId, templateId, (template) => ({
    ...template,
    vests: template.vests.filter((v) => v.id !== vestId),
  }));
}

/** Saves a check-in, new when its id is null. */
export async function saveCheckIn(
  db: MonarchyDb,
  householdId: Id,
  templateId: Id,
  input: Omit<CheckIn, 'id'> & { id: Id | null },
  deps: Deps = defaultDeps,
): Promise<CheckIn> {
  const checkIn: CheckIn = {
    id: input.id ?? deps.ids.newId(),
    date: input.date,
    ytd: input.ytd.map((line) => ({ ...line, name: line.name.trim() })),
  };
  await change(db, householdId, templateId, (template) => {
    const checkIns = [...template.checkIns.filter((c) => c.id !== checkIn.id), checkIn];
    checkIns.sort((a, b) => a.date.localeCompare(b.date));
    return { ...template, checkIns };
  });
  return checkIn;
}

export async function deleteCheckIn(
  db: MonarchyDb,
  householdId: Id,
  templateId: Id,
  checkInId: Id,
): Promise<void> {
  await change(db, householdId, templateId, (template) => ({
    ...template,
    checkIns: template.checkIns.filter((c) => c.id !== checkInId),
  }));
}
