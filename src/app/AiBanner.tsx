import type { AiJob } from './useAiJob';

const transactions = (n: number) => `${n.toLocaleString()} transaction${n === 1 ? '' : 's'}`;

/** Above the tabs, on every page: AI categorizing's progress, then its result. */
export function AiBanner({
  job,
  onSee,
  onRetry,
  onDismiss,
}: {
  job: AiJob;
  onSee: () => void;
  onRetry: () => void;
  onDismiss: () => void;
}) {
  if (job.status === 'idle') return null;

  const dismiss = (
    <button type="button" className="link-button" aria-label="Dismiss" onClick={onDismiss}>
      ×
    </button>
  );

  return (
    <section className="ai-banner" aria-label="AI categorizing">
      {job.status === 'running' && (
        <div role="status" className="ai-banner-text">
          <strong>
            Categorizing with AI…
            {job.progress &&
              ` ${String(job.progress.done)} of ${String(job.progress.total)} merchants`}
          </strong>
          <progress
            value={job.progress?.done ?? 0}
            max={job.progress?.total ?? 1}
            aria-label="Merchants categorized"
          />
          <span className="muted small">
            Keep Monarchy open until it’s done. Other tabs are fine.
          </span>
        </div>
      )}
      {job.status === 'done' && (
        <>
          <div role="status" className="ai-banner-text">
            <strong>
              {job.result.categorized === 0 && job.result.fromBank === 0 && job.result.unsure === 0
                ? 'Nothing new to categorize.'
                : `AI categorized ${transactions(job.result.categorized)}.`}
            </strong>
            {job.result.fromBank > 0 && (
              <span className="muted small">
                {job.result.fromBank.toLocaleString()} more from your bank’s categories.
              </span>
            )}
            {job.result.unsure > 0 && (
              <span className="muted small">
                {job.result.unsure.toLocaleString()} left uncategorized: AI wasn’t sure.
              </span>
            )}
          </div>
          <button type="button" onClick={onSee}>
            See
          </button>
          {dismiss}
        </>
      )}
      {job.status === 'failed' && (
        <>
          <p role="alert" className="ai-banner-text">
            {job.message}
          </p>
          <button type="button" className="secondary" onClick={onRetry}>
            Try again
          </button>
          {dismiss}
        </>
      )}
    </section>
  );
}
