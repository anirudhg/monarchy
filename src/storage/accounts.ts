import type { Account, AccountKind, Id, Institution } from '../domain/model';
import { defaultDeps, type Deps } from './households';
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
