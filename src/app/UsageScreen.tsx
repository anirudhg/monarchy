import type { Household } from '../domain/model';
import { USAGE_LABELS } from '../domain/usage';
import type { MonarchyDb } from '../storage/schema';
import { getSettingsSummary } from '../storage/settings';
import { listUsage } from '../storage/usage';
import { formatMonth } from './format';
import { useAsync } from './useAsync';
import { Skeleton } from './Loading';

/** Usage counts in 2 groups: what happens with rules, and how categories get picked. */
const GROUPS = [
  ['Rules', USAGE_LABELS.filter(([event]) => event.startsWith('rule'))],
  ['Picking a category', USAGE_LABELS.filter(([event]) => event.startsWith('picker.'))],
] as const;

/**
 * Usage, opened from Settings: AI picks you changed by month, then the usage counts. All of it
 * is counted on this phone and never leaves it.
 */
export function UsageScreen({
  db,
  household,
  dataVersion,
}: {
  db: MonarchyDb;
  household: Household;
  dataVersion: number;
}) {
  const data = useAsync(
    async () => {
      const [settings, usage] = await Promise.all([
        getSettingsSummary(db, household.id),
        listUsage(db, household.id),
      ]);
      return { aiLog: settings.aiLog, usage };
    },
    [db, household.id, dataVersion],
    { keepPrevious: true },
  );

  return (
    <section aria-labelledby="usage-title" aria-busy={data.status === 'loading' || undefined}>
      <h1 id="usage-title">Usage</h1>
      {data.status === 'error' && <p role="alert">Couldn’t load usage. Try reopening the app.</p>}
      {data.status === 'loading' && <Skeleton shape="rows" />}
      {data.status === 'ready' && (
        <>
          {data.value.aiLog.length > 0 && (
            <section aria-labelledby="ai-log-title">
              <h2 id="ai-log-title" className="section-title">
                AI picks you changed
              </h2>
              <dl className="group">
                {data.value.aiLog.map((row) => (
                  <div key={row.month} className="value-row">
                    <dt>{formatMonth(row.month)}</dt>
                    <dd>
                      {row.percent === null
                        ? row.changed.toLocaleString()
                        : `${row.changed.toLocaleString()} of ${row.categorized.toLocaleString()} (${String(row.percent)}%)`}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          {GROUPS.map(([title, labels]) => (
            <section key={title} aria-label={title}>
              <h2 className="section-title">{title}</h2>
              <dl className="group">
                {labels.map(([event, label]) => (
                  <div key={event} className="value-row">
                    <dt>{label}</dt>
                    <dd>{(data.value.usage[event] ?? 0).toLocaleString()}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </>
      )}
    </section>
  );
}
