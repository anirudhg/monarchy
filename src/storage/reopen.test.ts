import 'fake-indexeddb/auto';
import { forceCloseDatabase } from 'fake-indexeddb';
import { unwrap } from 'idb';
import { describe, expect, it, vi } from 'vitest';
import { openMonarchyDb } from './db';
import { MIGRATIONS } from './schema';

describe('openMonarchyDb', () => {
  it('says when the browser closes the connection (iOS can, while the app is in the background)', async () => {
    const onTerminated = vi.fn();
    const db = await openMonarchyDb('reopen-1', MIGRATIONS, { onTerminated });
    // fake-indexeddb's type for this argument is wrong (it wants the class); it takes a database.
    forceCloseDatabase(unwrap(db) as unknown as Parameters<typeof forceCloseDatabase>[0]);
    expect(onTerminated).toHaveBeenCalledOnce();
  });
});
