import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChartColumn, Download, ExternalLink, FileChartColumn, Printer } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { REGION_CODES, REPORT_DESCRIPTIONS, REPORT_LABELS, REPORT_TYPES, regionLabel, type RegionCode, type ReportType } from '@shared/constants';
import type { ReportResult } from '@shared/types';
import { Button, LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { cn } from '@/components/ui/cn';
import { Field, Input, Select } from '@/components/ui/Form';
import { Page, PageHeader } from '@/components/ui/Layout';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/States';
import { LogoMark } from '@/layouts/Logo';
import { fmt, todayIso } from '@/lib/format';
import { api, buildUrl } from '@/services/api';

/** What the period means for each report (facility coverage is always the current network). */
const PERIOD_LABEL: Partial<Record<ReportType, string>> = {
  destination_inventory: 'Added',
  accessibility: 'Assessed',
  visitor_feedback: 'Reviews written',
  suggestions: 'Sent',
};
/** Suggestions can be about no destination at all, so they are not filtered by region. */
const NO_REGION: readonly ReportType[] = ['suggestions'];
const isType = (v: string | null): v is ReportType => REPORT_TYPES.some((t) => t === v);
const isRegion = (v: string | null): v is RegionCode => REGION_CODES.some((r) => r === v);

/** Admin Panel → Reports: tables to print (or save as PDF) for the tourism office, and to download for Excel. */
export default function ReportsPage() {
  const [params, setParams] = useSearchParams();
  const type: ReportType = isType(params.get('type')) ? (params.get('type') as ReportType) : 'destination_inventory';
  const region = isRegion(params.get('region')) ? (params.get('region') as RegionCode) : '';
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const periodLabel = PERIOD_LABEL[type];
  const regionUsed = !NO_REGION.includes(type);
  const query = {
    type,
    from: periodLabel ? from || undefined : undefined,
    to: periodLabel ? to || undefined : undefined,
    region: regionUsed ? region || undefined : undefined,
  };
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['report', query],
    queryFn: () => api.get<ReportResult>('/api/stats/reports', query),
    placeholderData: keepPreviousData,
  });
  const set = (patch: Record<string, string | undefined>) =>
    setParams(
      (prev) => {
        const n = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) {
          if (v) n.set(k, v);
          else n.delete(k);
        }
        return n;
      },
      { replace: true },
    );

  return (
    <Page wide>
      <PageHeader
        title="Reports"
        description="Print a report or save it as PDF for the tourism office, or download it for Excel."
        actions={
          <LinkButton to="/statistics" target="_blank" rel="noopener" icon={<ChartColumn />} iconRight={<ExternalLink />}>
            Public statistics
          </LinkButton>
        }
      />
      <div className="no-print mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3" role="radiogroup" aria-label="Report">
        {REPORT_TYPES.map((r) => (
          <button
            key={r}
            type="button"
            role="radio"
            aria-checked={type === r}
            onClick={() => set({ type: r === 'destination_inventory' ? undefined : r })}
            className={cn(
              'rounded-lg border p-4 text-left transition-[border-color,background-color]',
              type === r ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:border-line-strong',
            )}
          >
            <span className={cn('block text-[14.5px] font-semibold', type === r ? 'text-accent-ink' : 'text-ink')}>{REPORT_LABELS[r]}</span>
            <span className="mt-0.5 block text-[13px] text-ink-2">{REPORT_DESCRIPTIONS[r]}</span>
          </button>
        ))}
      </div>
      <Card className="no-print mb-6">
        <div className="flex flex-wrap items-end gap-3">
          {periodLabel && (
            <>
              <Field label={`${periodLabel} from`} htmlFor="rep-from">
                <Input id="rep-from" type="date" value={from} max={to || todayIso()} onChange={(e) => setFrom(e.target.value)} className="w-44" />
              </Field>
              <Field label="to" htmlFor="rep-to">
                <Input id="rep-to" type="date" value={to} min={from || undefined} max={todayIso()} onChange={(e) => setTo(e.target.value)} className="w-44" />
              </Field>
            </>
          )}
          {regionUsed && (
            <Field label="Region" htmlFor="rep-region">
              <Select id="rep-region" value={region} onChange={(e) => set({ region: e.target.value || undefined })} className="w-72">
                <option value="">All regions</option>
                {REGION_CODES.map((r) => (
                  <option key={r} value={r}>
                    {regionLabel(r)}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <div className="ml-auto flex gap-2">
            <Button icon={<Printer />} disabled={!data} onClick={() => window.print()}>
              Print / PDF
            </Button>
            <a
              href={buildUrl('/api/stats/reports', { ...query, format: 'csv' })}
              className="inline-flex h-10 items-center gap-2 rounded-md bg-accent px-4 text-sm font-medium text-on-accent shadow-xs hover:bg-accent-hover [&_svg]:size-[18px]"
            >
              <Download aria-hidden /> Download CSV
            </a>
          </div>
        </div>
      </Card>

      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLoading || !data ? (
        <LoadingRows />
      ) : (
        <article className={cn('print-plain rounded-lg border border-line bg-surface p-6 shadow-xs transition-opacity', isFetching && 'opacity-60')}>
          <header className="mb-5 flex flex-wrap items-start justify-between gap-4 border-b border-line pb-4">
            <div className="flex items-center gap-3">
              <LogoMark className="size-10" />
              <div>
                <h2 className="text-[1.25rem] font-semibold text-ink">{data.title}</h2>
                <p className="text-[13px] text-ink-3">
                  {query.region ? `${regionLabel(query.region)} · ` : ''}
                  {data.period.from || data.period.to
                    ? `${periodLabel ?? ''} ${data.period.from ? fmt.date(data.period.from) : 'from the beginning'} – ${data.period.to ? fmt.date(data.period.to) : 'today'}`.trim()
                    : 'All records'}{' '}
                  · Generated {fmt.dateTime(data.generatedAt)}
                </p>
              </div>
            </div>
          </header>
          {data.summary.length > 0 && (
            <dl className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {data.summary.map((s) => (
                <div key={s.label} className="rounded-md bg-subtle p-3">
                  <dt className="text-[12px] text-ink-3">{s.label}</dt>
                  <dd className="mt-0.5 text-[15px] font-semibold text-ink">{s.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {data.rows.length === 0 ? (
            <EmptyState icon={<FileChartColumn />} title="No data for this report and period" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-[13px]">
                <caption className="sr-only">{data.title}</caption>
                <thead>
                  <tr className="border-b-2 border-line text-left text-ink-2">
                    {data.columns.map((c) => (
                      <th key={c.key} scope="col" className={cn('px-2 py-2 font-semibold', c.align === 'right' && 'text-right')}>
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((row, i) => (
                    <tr key={i} className="border-b border-line">
                      {data.columns.map((c) => (
                        <td key={c.key} className={cn('px-2 py-1.5 text-ink', c.align === 'right' && 'tabular text-right')}>
                          {row[c.key] ?? '–'}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-[12px] text-ink-3">{fmt.plural(data.rows.length, 'row')}</p>
            </div>
          )}
        </article>
      )}
    </Page>
  );
}
