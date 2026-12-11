import { pickerGroups, type CategoryTree } from '../domain/categories';
import type { Id } from '../domain/model';

/** A native select of sub-categories grouped by category (a wheel picker on iPhone). */
export function CategorySelect({
  label,
  tree,
  value,
  onChange,
  exclude,
  allowNone = false,
  noneLabel = 'Uncategorized',
}: {
  label: string;
  tree: readonly CategoryTree[];
  value: Id | null;
  onChange: (id: Id | null) => void;
  exclude?: ReadonlySet<Id>;
  allowNone?: boolean;
  /** Text for the empty choice when allowNone is set. */
  noneLabel?: string;
}) {
  const groups = pickerGroups(tree, exclude ? { keep: value, exclude } : { keep: value });
  return (
    <label className="field">
      <span className="muted small">{label}</span>
      <select
        value={value ?? ''}
        onChange={(event) => {
          onChange(event.target.value === '' ? null : event.target.value);
        }}
      >
        {(allowNone || value === null) && (
          <option value="">{allowNone ? noneLabel : 'Choose…'}</option>
        )}
        {groups.map((group) => (
          <optgroup key={group.label} label={group.label}>
            {group.options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}
