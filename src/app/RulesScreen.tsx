import { useState } from 'react';
import type { CategoryTree } from '../domain/categories';
import type { Household } from '../domain/model';
import { listRules } from '../storage/rules';
import type { MonarchyDb } from '../storage/schema';
import { RuleSheet, type RuleTask } from './RuleSheet';
import { describeCriteria } from './ruleText';
import { useAsync } from './useAsync';

const BLANK: RuleTask = {
  kind: 'new',
  draft: {
    field: 'merchant',
    match: 'contains',
    text: '',
    minAmount: null,
    maxAmount: null,
    fromDate: null,
    toDate: null,
    subcategoryId: null,
  },
};

/** Every rule, newest first (the order they win in). */
export function RulesScreen({
  db,
  household,
  tree,
  onBack,
}: {
  db: MonarchyDb;
  household: Household;
  tree: readonly CategoryTree[];
  onBack: () => void;
}) {
  const [version, setVersion] = useState(0);
  const [task, setTask] = useState<RuleTask | null>(null);
  const data = useAsync(
    async () => ({ rules: await listRules(db, household.id) }),
    [db, household.id, version],
    { keepPrevious: true },
  );

  const subName = new Map(
    tree.flatMap(({ subcategories }) => subcategories.map((s) => [s.id, s.name] as const)),
  );

  return (
    <section aria-labelledby="rules-title">
      <button type="button" className="link-button" onClick={onBack}>
        ‹ Categories
      </button>
      <h1 id="rules-title">Rules</h1>
      {data.status === 'error' && <p role="alert">Couldn’t load rules. Try reopening the app.</p>}
      {data.status === 'ready' && (
        <>
          {data.value.rules.length === 0 ? (
            <p className="muted">
              No rules yet. When you file a transaction, you can make a rule from it.
            </p>
          ) : (
            <>
              <p className="muted small">Newest first. When two rules match, the newer one wins.</p>
              <ul className="plain-list rule-list">
                {data.value.rules.map((rule) => (
                  <li key={rule.id}>
                    <button
                      type="button"
                      className="row-button"
                      onClick={() => {
                        setTask({ kind: 'edit', rule });
                      }}
                    >
                      <span className="rule-match">
                        {describeCriteria(rule, household.currency)}
                      </span>
                      <span className="muted small">
                        → {subName.get(rule.subcategoryId) ?? 'a deleted category'}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setTask(BLANK);
            }}
          >
            + Rule
          </button>

          {task && (
            <RuleSheet
              db={db}
              household={household}
              tree={tree}
              rules={data.value.rules}
              task={task}
              onClose={(changed) => {
                setTask(null);
                if (changed) setVersion((v) => v + 1);
              }}
            />
          )}
        </>
      )}
    </section>
  );
}
