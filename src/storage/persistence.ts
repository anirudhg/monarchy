export type PersistenceStatus = 'persisted' | 'not-persisted' | 'unsupported';

/** The subset of StorageManager we use, so tests can supply a fake. */
export interface PersistableStorage {
  persisted?: () => Promise<boolean>;
  persist?: () => Promise<boolean>;
}

/**
 * Ask the browser not to evict our data under storage pressure or (on iOS
 * Safari) after 7 days without a visit. Browsers may refuse; installed
 * home-screen apps are the most likely to be granted it.
 */
export async function requestPersistentStorage(
  storage: PersistableStorage | null = defaultStorage(),
): Promise<PersistenceStatus> {
  if (!storage?.persist) {
    return 'unsupported';
  }
  try {
    if (storage.persisted && (await storage.persisted())) {
      return 'persisted';
    }
    return (await storage.persist()) ? 'persisted' : 'not-persisted';
  } catch {
    return 'not-persisted';
  }
}

function defaultStorage(): PersistableStorage | null {
  if (typeof navigator === 'undefined') return null;
  // DOM types say this always exists, but older browsers and non-secure
  // (non-HTTPS) contexts have no StorageManager.
  return 'storage' in navigator ? navigator.storage : null;
}
