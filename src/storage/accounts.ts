import type { Account, AccountKind, Id, Institution } from '../domain/model';
import { defaultDeps, type Deps } from './households';
import { abortQuietly } from './abort';
import type { MonarchyDb } from './schema';

export async function listAccounts(db: MonarchyDb, householdId: Id): Promise<Account[]> {
  const accounts = await db.getAllFromIndex('accounts', 'householdId', householdId);
  return accounts.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export interface NewAccount {
  householdId: Id;
  name: string;
  institution: Institution;
  kind: AccountKind;
  last4: string | null;
  currency: string;
}

/** A new account's record, not saved yet: `commitImports` saves it with its first files. */
export function newAccount(input: NewAccount, deps: Deps = defaultDeps): Account {
  return { id: deps.ids.newId(), ...input, createdAt: deps.clock.now().toISOString() };
}

export async function createAccount(
  db: MonarchyDb,
  input: NewAccount,
  deps: Deps = defaultDeps,
): Promise<Account> {
  const account = newAccount(input, deps);
  await db.add('accounts', account);
  return account;
}

/** How much goes with an account if it's removed. */
export async function accountContents(
  db: MonarchyDb,
  householdId: Id,
  accountId: Id,
): Promise<{ transactions: number; imports: number }> {
  const account = await db.get('accounts', accountId);
  if (account?.householdId !== householdId) return { transactions: 0, imports: 0 };
  const [transactions, imports] = await Promise.all([
    db.countFromIndex('transactions', 'accountId', accountId),
    db.countFromIndex('imports', 'accountId', accountId),
  ]);
  return { transactions, imports };
}

/**
 * Removes an account with its transactions and import history, in one transaction. Rules,
 * categories, AI's and your answers about merchants, and other accounts stay (decision 0025).
 */
export async function removeAccount(db: MonarchyDb, householdId: Id, accountId: Id): Promise<void> {
  const tx = db.transaction(['accounts', 'transactions', 'imports'], 'readwrite');
  try {
    const account = await tx.objectStore('accounts').get(accountId);
    if (account?.householdId !== householdId) throw new Error('No such account');
    const stores: readonly ('transactions' | 'imports')[] = ['transactions', 'imports'];
    for (const store of stores) {
      let cursor = await tx.objectStore(store).index('accountId').openKeyCursor(accountId);
      while (cursor) {
        await tx.objectStore(store).delete(cursor.primaryKey);
        cursor = await cursor.continue();
      }
    }
    await tx.objectStore('accounts').delete(accountId);
    await tx.done;
  } catch (error) {
    abortQuietly(tx);
    throw error;
  }
}

/** An account change that can't be made. The message is safe to show. */
export class AccountChangeError extends Error {
  override name = 'AccountChangeError';
}

/**
 * Renames an account. The name can't be empty or another account's (ignoring case): files
 * from other banks find their account by name, so their chosen columns follow the new one.
 */
export async function renameAccount(
  db: MonarchyDb,
  householdId: Id,
  accountId: Id,
  input: string,
): Promise<void> {
  const name = input.trim().replace(/\s+/g, ' ');
  const tx = db.transaction(['accounts', 'settings'], 'readwrite');
  try {
    const accounts = tx.objectStore('accounts');
    const account = await accounts.get(accountId);
    if (account?.householdId !== householdId) throw new Error('No such account');
    if (!name) throw new AccountChangeError('Give it a name.');
    const taken = (await accounts.index('householdId').getAll(householdId)).find(
      (a) => a.id !== accountId && a.name.toLowerCase() === name.toLowerCase(),
    );
    if (taken) throw new AccountChangeError(`There’s already an account called ${taken.name}.`);
    await accounts.put({ ...account, name });

    const settings = await tx.objectStore('settings').get(householdId);
    const old = account.name.toLowerCase();
    if (settings?.csvLayouts?.some((l) => l.name.toLowerCase() === old)) {
      await tx.objectStore('settings').put({
        ...settings,
        csvLayouts: settings.csvLayouts.map((l) =>
          l.name.toLowerCase() === old ? { ...l, name } : l,
        ),
      });
    }
    await tx.done;
  } catch (error) {
    abortQuietly(tx);
    throw error;
  }
}
