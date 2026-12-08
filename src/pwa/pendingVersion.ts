export interface PendingVersion {
  version: string;
  commit: string;
  message: string;
}

function isPendingVersion(value: unknown): value is PendingVersion {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record['version'] === 'string' &&
    typeof record['commit'] === 'string' &&
    typeof record['message'] === 'string'
  );
}

/**
 * Fetch the waiting update's version.json (same origin, never cached) so the
 * banner can say what the update contains before the user accepts it.
 * Returns null if it can't be fetched or doesn't look right; the banner still
 * works without it.
 */
export async function fetchPendingVersion(
  baseUrl: string,
  fetchFn: typeof fetch = globalThis.fetch,
): Promise<PendingVersion | null> {
  try {
    const response = await fetchFn(`${baseUrl}version.json`, { cache: 'no-store' });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    if (!isPendingVersion(body)) return null;
    return { version: body.version, commit: body.commit, message: body.message };
  } catch {
    return null;
  }
}
