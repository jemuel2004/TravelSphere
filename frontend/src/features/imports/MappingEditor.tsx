import { useId, useMemo, useState } from 'react';
import { CircleAlert, CircleCheck, Filter, Plus, Sparkles, X } from 'lucide-react';
import type { SourceRecord } from '@shared/import-readers';
import {
  FILTER_OPS,
  IMPORT_DATASET_INFO,
  optionMatcher,
  type FieldMapping,
  type FilterOp,
  type ImportDataset,
  type ImportField,
  type ImportMapping,
  type RowFilter,
} from '@shared/imports';
import { ProvinceSelect } from '@/components/domain/ProvinceSelect';
import { Button, IconButton } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { Input, Select } from '@/components/ui/Form';
import { fmt } from '@/lib/format';
import { distinctValues, exampleOf } from './sample';

const FILTER_LABELS: Record<FilterOp, string> = { in: 'is one of', not_in: 'is not one of', not_empty: 'has a value' };
const SKIP = '__skip';
const MAX_COLUMNS = 5;

interface Props {
  dataset: ImportDataset;
  columns: string[];
  records: SourceRecord[];
  mapping: ImportMapping;
  onChange: (mapping: ImportMapping) => void;
}

/**
 * Which column of the file fills each field, how the values of option fields (kind, category) translate, and which
 * rows to import at all. Every change is checked against the sample straight away (see CheckSummary).
 */
export function MappingEditor({ dataset, columns, records, mapping, onChange }: Props) {
  const info = IMPORT_DATASET_INFO[dataset];
  const examples = useMemo(() => new Map(columns.map((c) => [c, exampleOf(records, c)])), [columns, records]);

  const setField = (key: string, next: FieldMapping | null) => {
    const fields = { ...mapping.fields };
    const clean = next && Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined && !(Array.isArray(v) && v.length === 0)));
    if (clean && Object.keys(clean).length) fields[key] = clean;
    else delete fields[key];
    onChange({ ...mapping, fields });
  };
  const setFilters = (filters: RowFilter[]) => onChange({ ...mapping, filters });

  return (
    <div className="space-y-6">
      <section aria-labelledby="map-fields" className="overflow-hidden rounded-xl border border-line bg-surface shadow-sm">
        <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line bg-subtle/60 px-5 py-3">
          <h3 id="map-fields" className="text-[15px] font-semibold text-ink">
            Fields of a {info.one}
          </h3>
          <p className="text-[12.5px] text-ink-3">
            {columns.length} columns in the file · <span className="text-danger-ink">*</span> needed for every row
          </p>
        </header>
        <ul className="divide-y divide-line">
          {info.fields.map((field) => (
            <FieldRow
              key={field.key}
              field={field}
              columns={columns}
              examples={examples}
              records={records}
              value={mapping.fields[field.key] ?? {}}
              onChange={(next) => setField(field.key, next)}
            />
          ))}
        </ul>
      </section>

      <FiltersEditor columns={columns} records={records} filters={mapping.filters} onChange={setFilters} />
    </div>
  );
}

function FieldRow({
  field,
  columns,
  examples,
  records,
  value,
  onChange,
}: {
  field: ImportField;
  columns: string[];
  examples: Map<string, string | null>;
  records: SourceRecord[];
  value: FieldMapping;
  onChange: (next: FieldMapping | null) => void;
}) {
  const id = useId();
  const chosen = value.columns?.filter(Boolean) ?? [];
  const [first, ...fallbacks] = chosen;
  const hasFixed = value.value != null && value.value !== '';
  const missing = field.required && !first && !hasFixed;
  const optionLabel = (c: string) => {
    const ex = examples.get(c);
    return ex ? `${c}  ·  ${ex}` : c;
  };
  const setColumns = (cols: string[]) => onChange({ ...value, columns: cols, values: cols[0] === first ? value.values : undefined });

  return (
    <li className={cn('grid gap-x-5 gap-y-2 px-5 py-3.5 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]', missing && 'bg-danger-soft/40')}>
      <div className="min-w-0">
        <label htmlFor={id} className="flex items-center gap-1.5 text-[14px] font-semibold text-ink">
          {first || hasFixed ? (
            <CircleCheck className="size-4 shrink-0 text-lagoon" aria-hidden />
          ) : missing ? (
            <CircleAlert className="size-4 shrink-0 text-danger-ink" aria-hidden />
          ) : (
            <span className="size-4 shrink-0 rounded-full border-[1.5px] border-dashed border-line-strong" aria-hidden />
          )}
          {field.label}
          {field.required && (
            <span className="text-danger-ink" aria-label="needed">
              *
            </span>
          )}
        </label>
        {field.auto && !first && <p className="mt-1 pl-[22px] text-[12px] text-ink-3">If not in the file: {field.auto.charAt(0).toLowerCase() + field.auto.slice(1)}.</p>}
        {missing && <p className="mt-1 pl-[22px] text-[12px] font-medium text-danger-ink">Choose the column – every row needs it.</p>}
      </div>

      <div className="min-w-0 space-y-2">
        <Select id={id} value={first ?? ''} onChange={(e) => setColumns(e.target.value ? [e.target.value, ...fallbacks.filter((c) => c !== e.target.value)] : [])}>
          <option value="">— Not in the file —</option>
          {columns.map((c) => (
            <option key={c} value={c}>
              {optionLabel(c)}
            </option>
          ))}
        </Select>

        {first && (
          <div className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-ink-3">
            {fallbacks.map((c) => (
              <span key={c} className="inline-flex items-center gap-1 rounded-full border border-line bg-subtle py-0.5 pl-2.5 pr-1 text-ink-2">
                then <span className="font-medium text-ink">{c}</span>
                <button
                  type="button"
                  className="grid size-5 place-items-center rounded-full hover:bg-hover"
                  aria-label={`Stop using ${c}`}
                  onClick={() => setColumns(chosen.filter((x) => x !== c))}
                >
                  <X className="size-3" aria-hidden />
                </button>
              </span>
            ))}
            {chosen.length < MAX_COLUMNS && columns.length > chosen.length && (
              <AddFallback columns={columns.filter((c) => !chosen.includes(c))} label={optionLabel} onAdd={(c) => setColumns([...chosen, c])} />
            )}
          </div>
        )}

        {!first && <FixedValue field={field} value={value.value ?? ''} onChange={(v) => onChange({ ...value, value: v || undefined })} />}

        {first && field.type === 'enum' && <ValueTranslation field={field} records={records} columns={chosen} value={value} onChange={onChange} />}
        {field.hint && <p className="text-[12px] leading-relaxed text-ink-3">{field.hint}</p>}
      </div>
    </li>
  );
}

function AddFallback({ columns, label, onAdd }: { columns: string[]; label: (c: string) => string; onAdd: (c: string) => void }) {
  const id = useId();
  return (
    <span className="relative inline-flex items-center">
      <label htmlFor={id} className="inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 font-medium text-accent-ink hover:bg-accent-soft">
        <Plus className="size-3.5" aria-hidden />
        When empty, use another column
      </label>
      <select
        id={id}
        value=""
        onChange={(e) => e.target.value && onAdd(e.target.value)}
        className="absolute inset-0 cursor-pointer opacity-0"
        aria-label="Another column to use when this one is empty"
      >
        <option value="">Choose a column</option>
        {columns.map((c) => (
          <option key={c} value={c}>
            {label(c)}
          </option>
        ))}
      </select>
    </span>
  );
}

/** A value for every row, when the file has no column for the field. */
function FixedValue({ field, value, onChange }: { field: ImportField; value: string; onChange: (v: string) => void }) {
  const label = 'Or the same value for every row';
  if (field.type === 'enum')
    return (
      <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={cn(!value && 'text-ink-3')}>
        <option value="">{field.required ? 'Or choose one value for every row…' : 'Or one value for every row (optional)…'}</option>
        {field.options!.map((o) => (
          <option key={o} value={o}>
            {field.optionLabels?.[o] ?? o}
          </option>
        ))}
      </Select>
    );
  if (field.type === 'boolean')
    return (
      <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{field.auto ? `${field.auto} (default)` : 'Not set'}</option>
        <option value="yes">Yes for every row</option>
        <option value="no">No for every row</option>
      </Select>
    );
  if (field.type === 'province')
    return <ProvinceSelect label={label} value={value} onChange={onChange} emptyLabel="Or one province for every row…" className={cn(!value && 'text-ink-3')} />;
  if (field.type === 'latitude' || field.type === 'longitude') return null;
  return <Input aria-label={label} placeholder="Or the same text for every row (optional)" maxLength={500} value={value} onChange={(e) => onChange(e.target.value)} />;
}

/** How each value found in an option column (kind, category) becomes one of the field's options. */
function ValueTranslation({
  field,
  records,
  columns,
  value,
  onChange,
}: {
  field: ImportField;
  records: SourceRecord[];
  columns: string[];
  value: FieldMapping;
  onChange: (next: FieldMapping) => void;
}) {
  const found = useMemo(() => distinctValues(records, columns), [records, columns]);
  const match = useMemo(() => optionMatcher(field), [field]);
  const [expanded, setExpanded] = useState(false);
  const labelOf = (o: string) => field.optionLabels?.[o] ?? o;
  const translations = value.values ?? {};
  const other = value.other ?? 'reject';
  const shown = expanded ? found : found.slice(0, 8);
  const unrecognised = found.filter((f) => translations[f.value] === undefined && !match(f.value)).length;

  const set = (raw: string, choice: string) => {
    const next = { ...translations };
    if (choice === '') delete next[raw];
    else next[raw] = choice === SKIP ? '' : choice;
    onChange({ ...value, values: next });
  };

  if (!found.length) return <p className="text-[12.5px] text-ink-3">The first rows have no values in this column.</p>;
  return (
    <div className="rounded-lg border border-line bg-canvas/60">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2 text-[12.5px]">
        <span className="font-semibold text-ink-2">Values in the first {fmt.number(records.length)} rows</span>
        {unrecognised > 0 && (
          <span className="inline-flex items-center gap-1 text-warning-ink">
            <CircleAlert className="size-3.5" aria-hidden />
            {fmt.plural(unrecognised, 'value')} not recognised
          </span>
        )}
      </div>
      <ul className="divide-y divide-line/70">
        {shown.map(({ value: raw, count }) => {
          const explicit = translations[raw];
          const auto = match(raw);
          const choice = explicit === undefined ? '' : explicit === '' ? SKIP : explicit;
          return (
            <li key={raw} className="grid items-center gap-2 px-3 py-1.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,15rem)]">
              <span className="flex min-w-0 items-baseline gap-2 text-[13px]">
                <span className="truncate font-mono text-[12.5px] text-ink">{raw}</span>
                <span className="shrink-0 text-[11.5px] tabular text-ink-3">×{fmt.number(count)}</span>
              </span>
              <Select
                aria-label={`What “${raw}” becomes`}
                value={choice}
                onChange={(e) => set(raw, e.target.value)}
                className={cn('h-8 text-[13px]', choice === '' && !auto && other === 'reject' && 'border-warning-ink/50 text-warning-ink')}
              >
                <option value="">{auto ? `Automatic: ${labelOf(auto)}` : other === 'skip' ? 'Not recognised – left out' : 'Not recognised – reported'}</option>
                <option value={SKIP}>Leave these rows out</option>
                {field.options!.map((o) => (
                  <option key={o} value={o}>
                    {labelOf(o)}
                  </option>
                ))}
              </Select>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3 py-2">
        {found.length > 8 ? (
          <Button size="sm" variant="ghost" onClick={() => setExpanded((v) => !v)}>
            {expanded ? 'Show fewer' : `Show all ${found.length} values`}
          </Button>
        ) : (
          <span />
        )}
        <label className="flex items-center gap-2 text-[12.5px] text-ink-2">
          Values not on the list:
          <select
            value={other}
            onChange={(e) => onChange({ ...value, other: e.target.value as 'reject' | 'skip' })}
            className="h-8 rounded-full border border-line bg-surface px-3 text-[12.5px] text-ink focus-visible:outline-2 focus-visible:outline-accent"
          >
            <option value="reject">report the row as a problem</option>
            <option value="skip">leave the row out</option>
          </select>
        </label>
      </div>
    </div>
  );
}

// ── Filters ──────────────────────────────────────────────────────────────────
function FiltersEditor({ columns, records, filters, onChange }: { columns: string[]; records: SourceRecord[]; filters: RowFilter[]; onChange: (f: RowFilter[]) => void }) {
  const update = (i: number, patch: Partial<RowFilter>) => onChange(filters.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  return (
    <section aria-labelledby="map-filters" className="rounded-xl border border-line bg-surface p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="map-filters" className="flex items-center gap-2 text-[15px] font-semibold text-ink">
            <Filter className="size-4 text-ink-3" aria-hidden />
            Which rows to import
          </h3>
          <p className="mt-0.5 text-[13px] text-ink-3">
            {filters.length ? 'Only rows that pass every rule are imported; the others are counted as left out.' : 'Every row is imported. Add a rule to import only some of them.'}
          </p>
        </div>
        <Button
          size="sm"
          icon={<Plus />}
          disabled={filters.length >= 10 || !columns.length}
          onClick={() => onChange([...filters, { column: columns[0]!, op: 'in', values: [] }])}
        >
          Add a rule
        </Button>
      </div>
      {filters.length > 0 && (
        <ul className="mt-4 space-y-2">
          {filters.map((f, i) => (
            <li key={i} className="grid items-center gap-2 rounded-lg border border-line bg-canvas/60 p-2 sm:grid-cols-[minmax(0,12rem)_minmax(0,10rem)_minmax(0,1fr)_auto]">
              <Select aria-label="Column" value={f.column} onChange={(e) => update(i, { column: e.target.value })} className="h-9">
                {!columns.includes(f.column) && <option value={f.column}>{f.column} (not in this file)</option>}
                {columns.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
              <Select aria-label="Rule" value={f.op} onChange={(e) => update(i, { op: e.target.value as FilterOp })} className="h-9">
                {FILTER_OPS.map((op) => (
                  <option key={op} value={op}>
                    {FILTER_LABELS[op]}
                  </option>
                ))}
              </Select>
              {f.op === 'not_empty' ? (
                <span className="px-1 text-[12.5px] text-ink-3">Rows with an empty {f.column} are left out.</span>
              ) : (
                <FilterValues
                  key={`${i}-${f.column}`}
                  values={f.values ?? []}
                  suggestions={distinctValues(records, [f.column], 6).map((v) => v.value)}
                  onChange={(values) => update(i, { values })}
                />
              )}
              <IconButton label="Remove this rule" icon={<X />} size="sm" onClick={() => onChange(filters.filter((_, j) => j !== i))} />
            </li>
          ))}
        </ul>
      )}
      {filters.length > 0 && (
        <p className="mt-3 flex items-center gap-1.5 text-[12px] text-ink-3">
          <Sparkles className="size-3.5" aria-hidden />
          Letter case does not matter: “PH” also matches “ph”.
        </p>
      )}
    </section>
  );
}

/** Values separated by commas; the text is kept as typed and read into a list on every change. */
function FilterValues({ values, suggestions, onChange }: { values: string[]; suggestions: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState(values.join(', '));
  const parse = (s: string) => s.split(',').map((v) => v.trim()).filter(Boolean).slice(0, 500);
  return (
    <div className="min-w-0">
      <Input
        aria-label="Values, separated by commas"
        className="h-9"
        placeholder={suggestions.length ? `e.g. ${suggestions.slice(0, 3).join(', ')}` : 'Values, separated by commas'}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(parse(e.target.value));
        }}
      />
      {suggestions.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {suggestions
            .filter((s) => !values.some((v) => v.toLowerCase() === s.toLowerCase()))
            .map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  const next = [...values, s];
                  setText(next.join(', '));
                  onChange(next);
                }}
                className="max-w-[12rem] truncate rounded-full border border-dashed border-line-strong px-2 py-0.5 text-[11.5px] text-ink-2 hover:border-accent hover:text-accent-ink"
              >
                + {s}
              </button>
            ))}
        </div>
      )}
    </div>
  );
}
