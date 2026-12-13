import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BarChart3, Table2 } from 'lucide-react';
import { cn } from '@/components/ui/cn';
import { whenVisible } from '@/hooks/motion';

export interface TableView {
  columns: { key: string; label: string; align?: 'left' | 'right' }[];
  rows: Record<string, ReactNode>[];
}

/**
 * Card for a chart with a title, an optional legend and the accessible table-view twin
 * (every value stays reachable without hovering).
 */
export function ChartFrame({
  title,
  description,
  legend,
  table,
  children,
  className,
  actions,
}: {
  title: string;
  description?: ReactNode;
  legend?: ReactNode;
  table?: TableView;
  children: ReactNode;
  className?: string;
  actions?: ReactNode;
}) {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  // Charts ease in as they scroll into view.
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    return whenVisible(el, () => {
      el.dataset.revealed = '';
    });
  }, []);
  return (
    <figure ref={ref} className={cn('reveal print-plain flex min-w-0 flex-col rounded-xl border border-line bg-surface p-5 shadow-xs', className)}>
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <figcaption className="text-[15px] font-semibold text-ink">{title}</figcaption>
          {description && <p className="mt-0.5 text-[13px] text-ink-3">{description}</p>}
        </div>
        <div className="no-print flex shrink-0 items-center gap-1">
          {actions}
          {table && (
            <div className="flex rounded-md border border-line p-0.5" role="group" aria-label="Chart view">
              {(['chart', 'table'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={view === v}
                  aria-label={v === 'chart' ? 'Show chart' : 'Show table'}
                  title={v === 'chart' ? 'Chart' : 'Table'}
                  onClick={() => setView(v)}
                  className={cn(
                    'grid size-7 place-items-center rounded-[5px] transition-colors pointer-coarse:size-9',
                    view === v ? 'bg-subtle text-ink' : 'text-ink-3 hover:text-ink',
                  )}
                >
                  {v === 'chart' ? <BarChart3 className="size-4" /> : <Table2 className="size-4" />}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      {view === 'chart' || !table ? (
        <div key="chart" className={table ? 'animate-fade-in' : undefined}>
          {children}
          {legend && <div className="mt-3">{legend}</div>}
        </div>
      ) : (
        <div key="table" className="max-h-80 animate-fade-in overflow-auto rounded-md border border-line">
          <table className="w-full text-[13px]">
            <thead className="sticky top-0 bg-subtle">
              <tr>
                {table.columns.map((c) => (
                  <th key={c.key} scope="col" className={cn('px-3 py-2 font-medium text-ink-2', c.align === 'right' ? 'text-right' : 'text-left')}>
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row, i) => (
                <tr key={i} className="border-t border-line">
                  {table.columns.map((c) => (
                    <td key={c.key} className={cn('px-3 py-1.5 text-ink', c.align === 'right' && 'text-right tabular')}>
                      {row[c.key]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </figure>
  );
}

export function LegendItem({ color, label, shape = 'rect' }: { color: string; label: ReactNode; shape?: 'rect' | 'line' | 'dot' }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[12.5px] text-ink-2">
      <span
        aria-hidden
        className={cn('shrink-0', shape === 'line' ? 'h-0.5 w-4 rounded-full' : shape === 'dot' ? 'size-2.5 rounded-full' : 'size-2.5 rounded-[3px]')}
        style={{ background: color }}
      />
      {label}
    </span>
  );
}
