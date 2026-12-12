import { useCallback, useState } from 'react';
import { AiError } from '../ai/categorize';
import type { Household } from '../domain/model';
import { categorizeWithAi, type AiProgress, type AiResult } from '../storage/ai';
import type { MonarchyDb } from '../storage/schema';
import { SettingsError } from '../storage/settings';

export type AiJob =
  | { status: 'idle' }
  | { status: 'running'; progress: AiProgress | null }
  | { status: 'done'; result: AiResult }
  | { status: 'failed'; message: string };

/**
 * AI categorizing as an app-wide job, so it keeps going when you switch tabs and
 * the banner above the tabs can say when it's done.
 */
export function useAiJob(
  storage: { db: MonarchyDb; household: Household } | null,
  onCategorized: () => void,
) {
  const [job, setJob] = useState<AiJob>({ status: 'idle' });

  const start = useCallback(() => {
    if (!storage) return;
    setJob((current) => {
      if (current.status === 'running') return current;
      void categorizeWithAi(storage.db, storage.household.id, (progress) => {
        setJob({ status: 'running', progress });
      }).then(
        (result) => {
          onCategorized();
          setJob({ status: 'done', result });
        },
        (e: unknown) => {
          const known = e instanceof AiError || e instanceof SettingsError;
          setJob({
            status: 'failed',
            message: known ? e.message : 'Something went wrong. Try again.',
          });
        },
      );
      return { status: 'running', progress: null };
    });
  }, [storage, onCategorized]);

  const dismiss = useCallback(() => {
    setJob({ status: 'idle' });
  }, []);

  return { job, start, dismiss };
}
