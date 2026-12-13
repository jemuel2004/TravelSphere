import { useEffect } from 'react';
import { CircleAlert, CircleCheck, CircleMinus, TriangleAlert } from 'lucide-react';
import { IMPORT_DATASET_INFO, type ImportDataset, type MappedRow } from '@shared/imports';
import { SegmentedBar } from '@/components/charts/SegmentedBar';
import L from '@/components/map/leaflet';
import { useLeafletMap } from '@/components/map/useLeafletMap';
import { cn } from '@/components/ui/cn';
import { fmt } from '@/lib/format';
import { textOf } from './format';
import type { SampleCheck } from './sample';

/** The fields shown in the preview of converted rows. */
const PREVIEW_FIELDS: Record<ImportDataset, string[]> = {
  destinations: ['name', 'category', 'province', 'municipality', 'latitude', 'longitude'],
  facilities: ['name', 'kind', 'code', 'province', 'municipality', 'latitude', 'longitude'],
  places: ['name', 'kind', 'province', 'municipality', 'latitude', 'longitude'],
  events: ['title', 'category', 'startsOn', 'endsOn', 'province', 'locationName'],
};

/** What the sample of the file gives with the current mapping: importable, rejected and left-out rows. */
export function SampleResult({ check, sampled, complete, scanned }: { check: SampleCheck; sampled: number; complete: boolean; scanned?: { rows: number; complete: boolean } }) {
  const errors = check.problems.filter((p) => p.level === 'error');
  const warnings = check.problems.filter((p) => p.level === 'warning');
  return (
    <div className="space-y-4">
      <p className="text-[13px] text-ink-3">
        {scanned
          ? scanned.complete
            ? `All ${fmt.plural(sampled, 'row')} that pass the rules, found in the whole file (${fmt.plural(scanned.rows, 'row')}), checked exactly as the import will check them:`
            : `The first ${fmt.plural(sampled, 'row')} that pass the rules, found in the first ${fmt.plural(scanned.rows, 'row')}, checked exactly as the import will check them:`
          : `${complete ? `All ${fmt.number(sampled)} rows of the file` : `The first ${fmt.number(sampled)} rows of the file`}, checked exactly as the import will check them:`}
      </p>
      <SegmentedBar
        ariaLabel="Rows of the sample"
        segments={[
          { key: 'ok', label: 'Importable', value: check.ok, color: 'var(--status-good)' },
          { key: 'rejected', label: 'Problems', value: check.rejected, color: 'var(--status-critical)' },
          { key: 'skipped', label: 'Left out', value: check.skipped, color: 'var(--line-strong)', ink: 'var(--ink)' },
        ]}
      />
      <dl className="grid grid-cols-3 gap-2 text-center">
        <Count icon={<CircleCheck className="text-status-good" />} label="Importable" value={check.ok} />
        <Count icon={<CircleAlert className="text-status-critical" />} label="Problems" value={check.rejected} />
        <Count icon={<CircleMinus className="text-ink-3" />} label="Left out" value={check.skipped} />
      </dl>
      {errors.length > 0 && <ProblemList title="Why rows cannot be imported" tone="error" problems={errors} />}
      {warnings.length > 0 && <ProblemList title="Values that will be left out or corrected" tone="warning" problems={warnings} />}
    </div>
  );
}

function Count({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
  return (
    <div className="rounded-lg border border-line bg-canvas/50 px-2 py-2.5">
      <dt className="flex items-center justify-center gap-1 text-[11.5px] font-medium text-ink-3 [&_svg]:size-3.5">
        {icon}
        {label}
      </dt>
      <dd className="mt-0.5 font-display text-[1.35rem] font-semibold tabular text-ink">{fmt.number(value)}</dd>
    </div>
  );
}

function ProblemList({ title, tone, problems }: { title: string; tone: 'error' | 'warning'; problems: SampleCheck['problems'] }) {
  return (
    <div>
      <h4 className={cn('mb-1.5 flex items-center gap-1.5 text-[12.5px] font-semibold', tone === 'error' ? 'text-danger-ink' : 'text-warning-ink')}>
        {tone === 'error' ? <CircleAlert className="size-3.5" aria-hidden /> : <TriangleAlert className="size-3.5" aria-hidden />}
        {title}
      </h4>
      <ul className="space-y-1">
        {problems.slice(0, 6).map((p) => (
          <li key={`${p.field}|${p.message}`} className="flex items-baseline justify-between gap-3 rounded-md bg-subtle/70 px-2.5 py-1.5 text-[12.5px]">
            <span className="min-w-0">
              <span className="font-semibold text-ink">{p.field}</span> <span className="text-ink-2">{p.message}</span>
              {p.example && <span className="block truncate font-mono text-[11.5px] text-ink-3">“{p.example}”</span>}
            </span>
            <span className="shrink-0 tabular text-ink-3">{fmt.plural(p.count, 'row')}</span>
          </li>
        ))}
      </ul>
      {problems.length > 6 && <p className="mt-1 text-[12px] text-ink-3">and {fmt.plural(problems.length - 6, 'other problem')}.</p>}
    </div>
  );
}

function display(dataset: ImportDataset, key: string, value: unknown): { text: string; muted?: boolean } {
  if (value === null || value === undefined || value === '') {
    return key === 'province' || key === 'municipality' ? { text: 'from the location', muted: true } : { text: '–', muted: true };
  }
  const field = IMPORT_DATASET_INFO[dataset].fields.find((f) => f.key === key);
  if (field?.type === 'enum') return { text: field.optionLabels?.[value as string] ?? textOf(value) };
  if (field?.type === 'latitude' || field?.type === 'longitude') return { text: (value as number).toFixed(5) };
  if (Array.isArray(value)) return { text: value.map(textOf).join(', ') };
  return { text: textOf(value) };
}

/** The first importable rows, as they will be stored. */
export function PreviewTable({ dataset, rows }: { dataset: ImportDataset; rows: { rowNo: number; row: MappedRow }[] }) {
  const fields = PREVIEW_FIELDS[dataset];
  const info = IMPORT_DATASET_INFO[dataset];
  if (!rows.length) return <p className="px-5 py-6 text-center text-[13px] text-ink-3">No row of the sample can be imported yet – check the required fields.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">
        <caption className="sr-only">The first rows as they will be imported</caption>
        <thead className="border-b border-line bg-subtle/60 text-left text-[12px] text-ink-3">
          <tr>
            <th scope="col" className="px-3 py-2 pl-5 font-medium">
              Row
            </th>
            {fields.map((k) => (
              <th key={k} scope="col" className="whitespace-nowrap px-3 py-2 font-medium">
                {info.fields.find((f) => f.key === k)?.label ?? k}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.slice(0, 12).map(({ rowNo, row }) => (
            <tr key={rowNo}>
              <td className="px-3 py-2 pl-5 tabular text-ink-3">{rowNo}</td>
              {fields.map((k, i) => {
                const d = display(dataset, k, row[k]);
                return (
                  <td key={k} className={cn('max-w-[16rem] truncate px-3 py-2', i === 0 ? 'font-medium text-ink' : 'text-ink-2', d.muted && 'italic text-ink-3', /itude$/.test(k) && 'tabular')}>
                    {d.text}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Where the sample's importable rows are – a quick check that the coordinates are read the right way. */
export function SampleMap({ points }: { points: [number, number][] }) {
  const { ref, map } = useLeafletMap({ scale: true });
  useEffect(() => {
    if (!map) return;
    const group = L.featureGroup();
    for (const [lat, lng] of points.slice(0, 2_000)) {
      L.circleMarker([lat, lng], { radius: 4, weight: 1.5, color: '#ffffff', fillColor: '#c2410c', fillOpacity: 0.85, interactive: false }).addTo(group);
    }
    group.addTo(map);
    if (points.length) map.fitBounds(group.getBounds(), { padding: [24, 24], maxZoom: 12 });
    return () => {
      group.remove();
    };
  }, [map, points]);
  return (
    <div
      ref={ref}
      className="z-0 h-72 w-full overflow-hidden rounded-xl border border-line"
      role="img"
      aria-label={`Map of ${fmt.plural(points.length, 'location')} from the first rows of the file`}
    />
  );
}
