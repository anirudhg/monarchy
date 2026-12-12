import { useCallback, useEffect, useRef, useState } from 'react';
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

/** What's needed from `document` to know when the app is in the background. */
export interface PageVisibility {
  visibilityState: DocumentVisibilityState;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

/** What to show for an AI failure: our own messages as they are, others by type only. */
export function aiErrorMessage(e: unknown): string {
  if (e instanceof AiError || e instanceof SettingsError) return e.message;
  // Name the error type (never its message), so a report says what broke.
  // (DOMException isn't always an Error subclass, so read `name` from any object.)
  const name =
    typeof e === 'object' && e !== null && 'name' in e && typeof e.name === 'string'
      ? e.name
      : typeof e;
  return `Something went wrong (${name}). Try again.`;
}

/**
 * AI categorizing as an app-wide job, so it keeps going when you switch tabs and
 * the banner above the tabs can say when it's done. iOS pauses the app soon after
 * you leave it, which cuts the job off: if it fails while you're away, it starts
 * again by itself when you come back. Answers already saved aren't asked again.
 */
export function useAiJob(
  storage: { db: MonarchyDb; household: Household } | null,
  onCategorized: () => void,
  page: PageVisibility = document,
) {
  const [job, setJob] = useState<AiJob>({ status: 'idle' });
  const running = useRef(false);
  const leftWhileRunning = useRef(false);
  const resumeOnReturn = useRef(false);

  const start = useCallback(() => {
    if (!storage || running.current) return;
    running.current = true;
    leftWhileRunning.current = page.visibilityState === 'hidden';
    resumeOnReturn.current = false;
    setJob({ status: 'running', progress: null });
    categorizeWithAi(storage.db, storage.household.id, (progress) => {
      setJob({ status: 'running', progress });
    }).then(
      (result) => {
        running.current = false;
        onCategorized();
        setJob({ status: 'done', result });
      },
      (e: unknown) => {
        running.current = false;
        resumeOnReturn.current = leftWhileRunning.current || page.visibilityState === 'hidden';
        setJob({ status: 'failed', message: aiErrorMessage(e) });
      },
    );
  }, [storage, onCategorized, page]);

  // The latest start, for the visibility listener.
  const startRef = useRef(start);
  useEffect(() => {
    startRef.current = start;
  }, [start]);

  useEffect(() => {
    const onChange = () => {
      if (page.visibilityState === 'hidden') {
        if (running.current) leftWhileRunning.current = true;
      } else if (resumeOnReturn.current) {
        resumeOnReturn.current = false;
        startRef.current();
      }
    };
    page.addEventListener('visibilitychange', onChange);
    return () => {
      page.removeEventListener('visibilitychange', onChange);
    };
  }, [page]);

  const dismiss = useCallback(() => {
    resumeOnReturn.current = false;
    setJob({ status: 'idle' });
  }, []);

  return { job, start, dismiss };
}
