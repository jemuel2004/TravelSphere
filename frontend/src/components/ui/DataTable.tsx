import type { ReactNode } from 'react';
import { cn } from './cn';

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  align?: 'left' | 'right';
  className?: string;
  /** Shown in the compact phone layout (default true). The first column is always shown. */
  mobile?: boolean;
  /** In the table, only on very wide screens (2xl), to leave room for the first column and the actions. */
  wideOnly?: boolean;
}

/** Row animation: ease in (staggered on first load), slide out while being removed, flash when just created. */
function rowMotion(index: number, exiting: boolean, highlighted: boolean): { className: string; style?: React.CSSProperties } {
  if (exiting) return { className: 'animate-exit' };
  if (highlighted) return { className: 'animate-highlight' };
  return { className: 'animate-enter', style: { animationDelay: `${Math.min(index, 12) * 30}ms` } };
}

/**
 * Management table: a real table on tablets and desktops, a stacked list on phones (no sideways scrolling).
 * The first column takes the remaining width and truncates long text (a `max-width: 0` cell), so long titles
 * never widen the table beyond the page. Wrap it in a <Card padded={false}>.
 */
export function DataTable<T>({
  rows,
  columns,
  rowKey,
  actions,
  caption,
  exiting,
  highlight,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string | number;
  actions?: (row: T) => ReactNode;
  caption: string;
  /** Rows currently being removed (they play an exit animation). */
  exiting?: (row: T) => boolean;
  /** Key of a row to highlight briefly, e.g. one that was just created. */
  highlight?: string | number | null;
}) {
  const [primary, ...rest] = columns;
  if (!primary) return null;
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
      <table className="w-full text-[14px]">
        <caption className="sr-only">{caption}</caption>
        <thead className="border-b border-line bg-subtle/60 text-left text-[12.5px] text-ink-3">
          <tr>
            {columns.map((c) => (
              <th
                key={c.key}
                scope="col"
                className={cn('px-3 py-2.5 font-medium first:pl-5', c.align === 'right' && 'text-right', c.wideOnly && 'hidden 2xl:table-cell')}
              >
                {c.header}
              </th>
            ))}
            {actions && (
              <th scope="col" className="px-5 py-2.5 text-right font-medium">
                <span className="sr-only">Actions</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row, index) => {
            const key = rowKey(row);
            const out = exiting?.(row) ?? false;
            const motion = rowMotion(index, out, highlight != null && key === highlight);
            return (
              <tr key={key} data-exiting={out || undefined} className={cn('transition-colors hover:bg-hover/50', motion.className)} style={motion.style}>
                {columns.map((c, i) => (
                  <td
                    key={c.key}
                    className={cn(
                      'px-3 py-3 align-middle first:pl-5',
                      i === 0 ? 'w-full max-w-0' : 'whitespace-nowrap',
                      c.align === 'right' && 'tabular text-right',
                      c.wideOnly && 'hidden 2xl:table-cell',
                      c.className,
                    )}
                  >
                    {c.cell(row)}
                  </td>
                ))}
                {actions && (
                  <td className="px-5 py-3 align-middle">
                    {/* One row of buttons on wide screens (otherwise the first column squeezes them into a stack). */}
                    <div className="flex flex-wrap justify-end gap-1.5 xl:min-w-max xl:flex-nowrap">{actions(row)}</div>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
      <ul className="divide-y divide-line md:hidden" aria-label={caption}>
        {rows.map((row, index) => {
          const key = rowKey(row);
          const out = exiting?.(row) ?? false;
          const motion = rowMotion(index, out, highlight != null && key === highlight);
          return (
            <li key={key} data-exiting={out || undefined} className={cn('space-y-2 px-4 py-3', motion.className)} style={motion.style}>
              <div className="min-w-0">{primary.cell(row)}</div>
              <dl className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12.5px] text-ink-2">
                {rest
                  .filter((c) => c.mobile !== false)
                  .map((c) => (
                    <div key={c.key} className="flex min-w-0 items-center gap-1.5">
                      <dt className="text-ink-3">{c.header}</dt>
                      <dd className="min-w-0">{c.cell(row)}</dd>
                    </div>
                  ))}
              </dl>
              {actions && <div className="flex flex-wrap gap-1.5 pt-0.5">{actions(row)}</div>}
            </li>
          );
        })}
      </ul>
    </>
  );
}
