import { useState } from 'react';
import type { CategoryTree } from '../domain/categories';
import type { Household } from '../domain/model';
import { listCategoryTree } from '../storage/households';
import { listRules } from '../storage/rules';
import { listTags } from '../storage/tags';
import type { MonarchyDb } from '../storage/schema';
import { RuleSheet, type RuleTask } from './RuleSheet';
import { describeCriteria } from './ruleText';
import { tagNames } from './TagPicker';
import { useAsync } from './useAsync';
import { Skeleton } from './Loading';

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
export function RulesScreen({ db, household }: { db: MonarchyDb; household: Household }) {
  const [version, setVersion] = useState(0);
  const [task, setTask] = useState<RuleTask | null>(null);
  const data = useAsync(
    async () => {
      const [rules, tree, tags] = await Promise.all([
        listRules(db, household.id),
        listCategoryTree(db, household.id),
        listTags(db, household.id),
      ]);
      return { rules, tree, tags };
    },
    [db, household.id, version],
    { keepPrevious: true },
  );

  const tree: readonly CategoryTree[] = data.status === 'ready' ? data.value.tree : [];
  const subName = new Map(
    tree.flatMap(({ subcategories }) => subcategories.map((s) => [s.id, s.name] as const)),
  );

  return (
    <section aria-labelledby="rules-title" aria-busy={data.status === 'loading' || undefined}>
      <h1 id="rules-title">Rules</h1>
      {data.status === 'error' && <p role="alert">Couldn’t load rules. Try reopening the app.</p>}
      {data.status === 'loading' && <Skeleton shape="rows" />}
      {data.status === 'ready' && (
        <>
          {data.value.rules.length === 0 ? (
            <p className="muted">No rules yet. Categorize a transaction to make one from it.</p>
          ) : (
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
                    <span className="rule-match">{describeCriteria(rule, household.currency)}</span>
                    <span className="muted small">
                      →{' '}
                      {[
                        ...(rule.subcategoryId === null
                          ? []
                          : [subName.get(rule.subcategoryId) ?? 'a deleted category']),
                        ...(rule.tagIds?.length
                          ? [`tags ${tagNames(data.value.tags, rule.tagIds)}`]
                          : []),
                        ...(rule.rename === undefined ? [] : [`named ${rule.rename}`]),
                      ].join(' · ')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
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
