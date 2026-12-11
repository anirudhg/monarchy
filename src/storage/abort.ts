/** Roll back a failed change. The transaction may already have finished on its own. */
export function abortQuietly(tx: { abort(): void; done: Promise<void> }): void {
  try {
    tx.abort();
  } catch {
    // Already committed or aborted: nothing was written after the failure.
  }
  tx.done.catch(() => undefined);
}
