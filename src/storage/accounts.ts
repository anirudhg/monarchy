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

export async function createAccount(
  db: MonarchyDb,
  input: NewAccount,
  deps: Deps = defaultDeps,
): Promise<Account> {
  const account: Account = {
    id: deps.ids.newId(),
    ...input,
    createdAt: deps.clock.now().toISOString(),
  };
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
