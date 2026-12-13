import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useBlocker, useSearchParams } from 'react-router';
import {
  ArrowLeft,
  ArrowRight,
  BedDouble,
  CalendarDays,
  Check,
  Cpu,
  Database,
  ExternalLink,
  FileSpreadsheet,
  Gauge,
  MapPinned,
  Plane,
  ScanSearch,
  Sparkles,
  UploadCloud,
  type LucideIcon,
} from 'lucide-react';
import { columnsOf, formatFromName, type ReadPlan } from '@shared/import-readers';
import {
  detectPreset,
  IMPORT_DATASET_INFO,
  IMPORT_DATASETS,
  IMPORT_FORMAT_LABELS,
  IMPORT_PRESETS,
  suggestMapping,
  type ImportDataset,
  type ImportMapping,
  type ImportOptions,
} from '@shared/imports';
import type { Permission } from '@shared/permissions';
import type { ImportJobDTO } from '@shared/types';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { cn } from '@/components/ui/cn';
import { useConfirm, useToast } from '@/components/ui/feedback-context';
import { Checkbox, Field, Input, Select } from '@/components/ui/Form';
import { Page, PageHeader, Tabs } from '@/components/ui/Layout';
import { EmptyState } from '@/components/ui/States';
import { useManage } from '@/hooks/auth';
import { fmt } from '@/lib/format';
import { api, errorMessage } from '@/services/api';
import { PreviewTable, SampleMap, SampleResult } from '@/features/imports/CheckPanel';
import { ImportHistory } from '@/features/imports/ImportHistory';
import { bytes, textOf } from '@/features/imports/format';
import { JobView, UploadView } from '@/features/imports/JobPanel';
import { MappingEditor } from '@/features/imports/MappingEditor';
import type { Inspection, UploadProgress } from '@/features/imports/protocol';
import { checkSample } from '@/features/imports/sample';
import { ImportWorkerClient } from '@/features/imports/worker-client';

const DATASET_PERMISSION: Record<ImportDataset, Permission> = {
  destinations: 'destinations.edit',
  facilities: 'facilities.edit',
  places: 'places.edit',
  events: 'events.edit',
};
const DATASET_ICON: Record<ImportDataset, LucideIcon> = { destinations: MapPinned, facilities: Plane, places: BedDouble, events: CalendarDays };
const ACCEPT = '.csv,.tsv,.txt,.tab,.xlsx,.geojson,.json,.ndjson,.jsonl,.geojsonl,.kml,.kmz,.zip,.gz';

type Step = 'choose' | 'map' | 'check' | 'sending';
const STEPS: { key: Step; label: string }[] = [
  { key: 'choose', label: 'Choose a file' },
  { key: 'map', label: 'Match the columns' },
  { key: 'check', label: 'Check & options' },
  { key: 'sending', label: 'Import' },
];

/**
 * Admin Panel → Import data. Brings in destinations, facilities, places to stay and eat, or events from a file of any
 * size: CSV, Excel, GeoJSON, JSON, KML – also zipped or gzipped. The file is read in a background thread in the
 * browser, checked with the same rules the server uses, sent in compressed batches, compared with what is stored in
 * one pass on the server, and only then saved – in one transaction that can be undone.
 */
export default function ImportPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'history' ? 'history' : 'new';
  const jobId = Number(params.get('job')) || null;
  const [busy, setBusy] = useState(false);
  const [wizardKey, setWizardKey] = useState(0);

  const openJob = (id: number) => setParams({ job: String(id) });
  const another = () => {
    setWizardKey((k) => k + 1);
    setParams({});
  };

  return (
    <Page wide>
      <PageHeader
        eyebrow={<span className="text-[13px] font-semibold italic text-accent-ink">Bring your data aboard</span>}
        title="Import data"
        description="Load destinations, airports and ports, places to stay and eat, or festivals from a spreadsheet or GIS file – thousands or millions of rows. Nothing is saved until you have seen what will change."
        actions={
          jobId ? (
            <Button icon={<ArrowLeft />} onClick={another}>
              New import
            </Button>
          ) : undefined
        }
      />
      {jobId ? (
        <JobView id={jobId} onAnother={another} />
      ) : (
        <>
          <Tabs<'new' | 'history'>
            label="Import"
            value={tab}
            onChange={(t) => !busy && setParams(t === 'history' ? { tab: 'history' } : {})}
            className="mb-6"
            tabs={[
              { value: 'new', label: 'New import' },
              { value: 'history', label: 'History' },
            ]}
          />
          {tab === 'history' ? <ImportHistory onOpen={openJob} /> : <ImportWizard key={wizardKey} onJob={openJob} onBusy={setBusy} />}
        </>
      )}
    </Page>
  );
}

// ── The wizard ───────────────────────────────────────────────────────────────
function ImportWizard({ onJob, onBusy }: { onJob: (id: number) => void; onBusy: (busy: boolean) => void }) {
  const { can, canPublish } = useManage();
  const toast = useToast();
  const confirm = useConfirm();
  const allowed = IMPORT_DATASETS.filter((d) => can(DATASET_PERMISSION[d]));
  const [dataset, setDataset] = useState<ImportDataset>(allowed[0] ?? 'destinations');
  const [file, setFile] = useState<File | null>(null);
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const [mapping, setMapping] = useState<ImportMapping>({ fields: {}, filters: [] });
  const [presetId, setPresetId] = useState<string | null>(null);
  const [options, setOptions] = useState<ImportOptions>({ onDuplicate: 'update', publish: false, source: 'file', fetchPhotos: true });
  const [step, setStep] = useState<Step>('choose');
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const worker = useRef<ImportWorkerClient | null>(null);
  const sendingJob = useRef<number | null>(null);
  const client = () => (worker.current ??= new ImportWorkerClient());

  // Leaving the page stops the reader; an import that was still being sent is discarded.
  useEffect(
    () => () => {
      worker.current?.terminate();
      const id = sendingJob.current;
      if (id != null) void api.del(`/api/imports/${id}`).catch(() => undefined);
    },
    [],
  );
  useEffect(() => {
    if (step !== 'sending') return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [step]);
  // Leaving while the file is sent asks first. A ref, not the step: it is cleared before the page moves on to the
  // finished import, in the same tick, so that move is never blocked.
  const sending = useRef(false);
  const blocker = useBlocker(() => sending.current);
  const asking = useRef(false);
  useEffect(() => {
    if (blocker.state !== 'blocked' || asking.current) return;
    asking.current = true;
    void confirm({
      title: 'Stop the import?',
      message: 'The file is still being sent. Leaving this page stops it, and nothing is imported.',
      confirmLabel: 'Leave and stop',
      cancelLabel: 'Keep importing',
      tone: 'danger',
    }).then((leave) => {
      asking.current = false;
      if (leave) blocker.proceed();
      else blocker.reset();
    });
  }, [blocker, confirm]);

  const freshMapping = (ds: ImportDataset, insp: Inspection) => {
    const preset = detectPreset(ds, insp.columns);
    setPresetId(preset?.id ?? null);
    setMapping(preset ? preset.mapping(ds) : suggestMapping(ds, insp.columns, insp.records));
    setOptions((o) => ({ ...o, source: preset?.source ?? 'file' }));
  };

  const readFile = async (f: File, plan?: ReadPlan | null) => {
    setFile(f);
    setReading(true);
    setReadError(null);
    try {
      const insp = await client().inspect(f, plan);
      if (!insp.plan)
        throw new Error('TravelSphere cannot tell what this file holds. Use CSV, Excel (.xlsx), GeoJSON, JSON, line-delimited JSON or KML – or a .zip or .gz with one of them inside.');
      if (!insp.records.length) throw new Error('No rows were found in this file.');
      setInspection(insp);
      freshMapping(dataset, insp);
    } catch (err) {
      setInspection(null);
      setReadError(errorMessage(err, 'The file could not be read.'));
    } finally {
      setReading(false);
    }
  };

  const chooseDataset = (d: ImportDataset) => {
    setDataset(d);
    if (inspection) freshMapping(d, inspection);
  };

  // The sample is checked again on every change to the mapping (deferred, so typing stays smooth).
  const deferred = useDeferredValue(mapping);
  const check = useMemo(() => (inspection ? checkSample(dataset, deferred, inspection.records, inspection.rowNumbers) : null), [dataset, deferred, inspection]);
  const preset = IMPORT_PRESETS.find((p) => p.id === presetId);
  const info = IMPORT_DATASET_INFO[dataset];

  // Sorted or worldwide files may leave out every one of their first rows: read on for rows that pass the rules.
  const [scanning, setScanning] = useState(false);
  const scanMore = async () => {
    if (!file || !inspection?.plan) return;
    setScanning(true);
    try {
      const result = await client().scan({ file, plan: inspection.plan, dataset, mapping });
      if (result)
        setInspection((i) =>
          i && {
            ...i,
            records: result.records,
            rowNumbers: result.rowNumbers,
            scanned: { rows: result.rowsScanned, complete: result.complete },
            columns: [...new Set([...i.columns, ...columnsOf(result.records)])],
          },
        );
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setScanning(false);
    }
  };

  const start = async () => {
    if (!file || !inspection?.plan) return;
    let jobId: number | null = null;
    setProgress(null);
    setStep('sending');
    sending.current = true;
    onBusy(true);
    try {
      const { job } = await api.post<{ job: ImportJobDTO }>('/api/imports', {
        dataset,
        fileName: file.name.slice(0, 200),
        fileBytes: file.size,
        format: inspection.plan.format,
        mapping,
        options,
      });
      jobId = job.id;
      sendingJob.current = job.id;
      const result = await client().upload({ file, plan: inspection.plan, dataset, mapping, jobId: job.id }, setProgress);
      if (!result) {
        sending.current = false;
        sendingJob.current = null;
        await api.del(`/api/imports/${job.id}`).catch(() => undefined);
        toast.info('The import was cancelled – nothing was changed.');
        setStep('check');
        return;
      }
      await api.post(`/api/imports/${job.id}/finish`, { readMs: result.readMs });
      sending.current = false;
      sendingJob.current = null;
      onJob(job.id);
    } catch (err) {
      sending.current = false;
      if (jobId != null) {
        sendingJob.current = null;
        await api.del(`/api/imports/${jobId}`).catch(() => undefined);
      }
      toast.error(errorMessage(err));
      setStep('check');
    } finally {
      sending.current = false;
      onBusy(false);
      setCancelling(false);
    }
  };

  if (!allowed.length) return <EmptyState icon={<Database />} title="Your role cannot import data" description="Ask an administrator for the permission to edit destinations, facilities, places or events." />;
  const stepIndex = STEPS.findIndex((s) => s.key === step);

  return (
    <div>
      <Stepper current={stepIndex} />

      {step === 'choose' && (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="space-y-6">
            <section aria-labelledby="choose-dataset">
              <h2 id="choose-dataset" className="mb-3 text-[1.15rem] font-semibold text-ink">
                1. What does the file hold?
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {allowed.map((d) => (
                  <DatasetCard key={d} dataset={d} active={d === dataset} onClick={() => chooseDataset(d)} />
                ))}
              </div>
            </section>
            <section aria-labelledby="choose-file">
              <h2 id="choose-file" className="mb-3 text-[1.15rem] font-semibold text-ink">
                2. Choose the file
              </h2>
              {file && (inspection || reading || readError) ? (
                <FileSummary
                  file={file}
                  inspection={inspection}
                  reading={reading}
                  error={readError}
                  presetLabel={preset?.label ?? null}
                  presetDescription={preset?.description ?? null}
                  onPlan={(plan) => void readFile(file, plan)}
                  onReplace={(f) => void readFile(f)}
                  onClear={() => {
                    setFile(null);
                    setInspection(null);
                    setReadError(null);
                  }}
                />
              ) : (
                <DropZone onFile={(f) => void readFile(f)} />
              )}
            </section>
            <div className="flex justify-end">
              <Button variant="primary" size="lg" iconRight={<ArrowRight />} disabled={!inspection || reading} onClick={() => setStep('map')}>
                Match the columns
              </Button>
            </div>
          </div>
          <aside className="space-y-4">
            <BigDataCard />
            <SourcesCard />
          </aside>
        </div>
      )}

      {step === 'map' && inspection && check && (
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_23rem]">
          <div className="min-w-0 space-y-4">
            {preset ? (
              <Notice icon={<Sparkles />} tone="lagoon">
                <strong className="font-semibold">Recognised: {preset.label}.</strong> {preset.description}{' '}
                <button
                  type="button"
                  className="font-semibold underline underline-offset-2"
                  onClick={() => {
                    setPresetId(null);
                    setMapping(suggestMapping(dataset, inspection.columns, inspection.records));
                  }}
                >
                  Match the columns myself instead
                </button>
              </Notice>
            ) : (
              <Notice icon={<Sparkles />} tone="lagoon">
                Columns were matched by their names. Check each field – the preview on the right updates as you change them.
              </Notice>
            )}
            <MappingEditor dataset={dataset} columns={inspection.columns} records={inspection.records} mapping={mapping} onChange={setMapping} />
            <RawPreview inspection={inspection} />
          </div>
          <aside className="space-y-4 xl:sticky xl:top-4">
            <Card title={inspection.scanned ? 'Check of the rows that pass' : 'Check of the first rows'}>
              <SampleResult check={check} sampled={inspection.records.length} complete={inspection.complete} scanned={inspection.scanned} />
              {!inspection.complete && !inspection.scanned && check.skipped > check.ok && (
                <div className="mt-4 rounded-lg border border-dashed border-line-strong bg-canvas/60 p-3 text-[13px] text-ink-2">
                  <p>
                    {check.ok === 0 ? 'None' : 'Few'} of the first {fmt.number(inspection.records.length)} rows pass the rules – the file may be sorted, or hold much more
                    than you import.
                  </p>
                  <Button size="sm" className="mt-2" icon={<ScanSearch />} loading={scanning} onClick={() => void scanMore()}>
                    Find rows that pass
                  </Button>
                </div>
              )}
            </Card>
            <div className="flex justify-between gap-2">
              <Button icon={<ArrowLeft />} onClick={() => setStep('choose')}>
                Back
              </Button>
              <Button
                variant="primary"
                iconRight={<ArrowRight />}
                // With no importable row in the sample, continue only while the rest of the file may still hold some.
                disabled={scanning || (check.ok === 0 && (check.skipped === 0 || inspection.complete || !!inspection.scanned?.complete))}
                onClick={() => setStep('check')}
              >
                Check & options
              </Button>
            </div>
          </aside>
        </div>
      )}

      {step === 'check' && inspection && check && file && (
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_23rem]">
          <div className="min-w-0 space-y-6">
            <Card title={`The first ${info.many}, as they will be saved`} description="Province and city or municipality are found from the location on the server when the file has none." padded={false}>
              <PreviewTable dataset={dataset} rows={check.rows} />
            </Card>
            <Card title="Where they are" description={`The ${fmt.plural(check.points.length, 'location')} of the first rows – a quick check that latitude and longitude are read the right way.`}>
              <SampleMap points={check.points} />
            </Card>
          </div>
          <aside className="space-y-4 xl:sticky xl:top-4">
            <Card title="Options">
              <div className="space-y-4">
                <Field label={`When a row matches a stored ${info.one}`} htmlFor="imp-dup" hint={info.matching}>
                  <Select id="imp-dup" value={options.onDuplicate} onChange={(e) => setOptions((o) => ({ ...o, onDuplicate: e.target.value as 'update' | 'skip' }))}>
                    <option value="update">Update it with the file's values</option>
                    <option value="skip">Keep the stored {info.one} as it is</option>
                  </Select>
                </Field>
                <Field label="Source name" htmlFor="imp-source" hint="Saved with every record and its id there, so importing a newer copy of the same data updates these records.">
                  <Input
                    id="imp-source"
                    className="font-mono"
                    maxLength={40}
                    value={options.source}
                    onChange={(e) => setOptions((o) => ({ ...o, source: e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, '') }))}
                  />
                </Field>
                {(dataset === 'destinations' || dataset === 'events') && (
                  <Checkbox
                    label="Publish right away"
                    description={canPublish ? `Otherwise new ${info.many} are saved as drafts to review first.` : `Only an administrator can publish on import – new ${info.many} are saved as drafts.`}
                    disabled={!canPublish}
                    checked={options.publish && canPublish}
                    onChange={(e) => setOptions((o) => ({ ...o, publish: e.target.checked }))}
                  />
                )}
                {dataset === 'destinations' && (
                  <Checkbox
                    label="Download photos given by address"
                    description="Fetched after the import, in the background, and stored like uploaded photos."
                    checked={options.fetchPhotos}
                    onChange={(e) => setOptions((o) => ({ ...o, fetchPhotos: e.target.checked }))}
                  />
                )}
              </div>
            </Card>
            <div className="ticket rounded-2xl border border-line bg-surface p-5 shadow-sm [--notch-at:4.4rem]">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-3">Ready for departure</p>
              <p className="mt-1 truncate font-display text-[1.2rem] font-semibold text-ink" title={file.name}>
                {file.name}
              </p>
              <p className="text-[12.5px] text-ink-3">
                {inspection.complete ? fmt.plural(inspection.records.length, 'row') : `about ${fmt.compact(inspection.estimatedRows ?? 0)} rows`} · {bytes(file.size)} → {info.label}
              </p>
              <div className="ticket-tear -mx-1 my-4" />
              <Button variant="primary" size="lg" block icon={<Plane />} onClick={() => void start()}>
                Start the import
              </Button>
              <p className="mt-2 text-center text-[12px] text-ink-3">You will see what changes before anything is saved.</p>
            </div>
            <Button icon={<ArrowLeft />} onClick={() => setStep('map')}>
              Back to the columns
            </Button>
          </aside>
        </div>
      )}

      {step === 'sending' && file && (
        <UploadView
          fileName={file.name}
          progress={progress}
          cancelling={cancelling}
          onCancel={() => {
            setCancelling(true);
            worker.current?.cancel();
          }}
        />
      )}
    </div>
  );
}

// ── Pieces ───────────────────────────────────────────────────────────────────
/** The steps as stops on a route. */
function Stepper({ current }: { current: number }) {
  return (
    <ol aria-label="Steps" className="mb-7 flex items-center overflow-x-auto pb-1">
      {STEPS.map((s, i) => (
        <li key={s.key} aria-current={i === current ? 'step' : undefined} className={cn('flex items-center gap-2', i < STEPS.length - 1 && 'flex-1')}>
          <span
            className={cn(
              'grid size-8 shrink-0 place-items-center rounded-full text-[13px] font-bold transition-colors',
              i < current ? 'bg-navy text-on-navy' : i === current ? 'bg-accent text-on-accent shadow-[0_6px_14px_-6px_var(--accent)]' : 'border-2 border-dashed border-line-strong text-ink-3',
            )}
          >
            {i < current ? <Check className="size-4" strokeWidth={3} aria-hidden /> : i + 1}
          </span>
          <span className={cn('whitespace-nowrap text-[13.5px] font-semibold', i === current ? 'text-ink' : 'text-ink-3')}>{s.label}</span>
          {i < STEPS.length - 1 && <span className={cn('mx-3 h-0 min-w-6 flex-1 border-t-2 border-dashed', i < current ? 'border-navy' : 'border-line-strong')} aria-hidden />}
        </li>
      ))}
    </ol>
  );
}

function DatasetCard({ dataset, active, onClick }: { dataset: ImportDataset; active: boolean; onClick: () => void }) {
  const info = IMPORT_DATASET_INFO[dataset];
  const Icon = DATASET_ICON[dataset];
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'group flex items-start gap-3 rounded-xl border bg-surface p-4 text-left shadow-xs transition-[border-color,box-shadow] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        active ? 'border-accent shadow-[0_0_0_3px_var(--accent-soft)]' : 'border-line hover:border-line-strong hover:shadow-sm',
      )}
    >
      <span className={cn('grid size-10 shrink-0 place-items-center rounded-full', active ? 'bg-accent text-on-accent' : 'bg-subtle text-ink-2 group-hover:text-ink')}>
        <Icon className="size-5" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="flex items-center gap-2 text-[15px] font-semibold text-ink">
          {info.label}
          {active && <Check className="size-4 text-accent-ink" strokeWidth={3} aria-hidden />}
        </span>
        <span className="mt-0.5 block text-[12.5px] leading-relaxed text-ink-3">{info.description}</span>
      </span>
    </button>
  );
}

function DropZone({ onFile }: { onFile: (f: File) => void }) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files[0];
        if (f) onFile(f);
      }}
      className={cn('paper grid place-items-center rounded-2xl border-2 border-dashed px-6 py-12 text-center transition-colors', over ? 'border-accent bg-accent-soft' : 'border-line-strong')}
    >
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        aria-label="Choose a file to import"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = '';
        }}
      />
      <span className={cn('grid size-16 place-items-center rounded-full bg-surface shadow-md transition-transform', over ? 'scale-110 text-accent' : 'text-accent-ink')}>
        <UploadCloud className="size-7" aria-hidden />
      </span>
      <p className="mt-4 font-display text-[1.35rem] font-semibold text-ink">Drop your file here</p>
      <p className="mt-1 text-[14px] text-ink-2">
        or{' '}
        <button type="button" onClick={() => input.current?.click()} className="font-semibold text-accent-ink underline decoration-2 underline-offset-4 hover:text-accent">
          choose one on this computer
        </button>
      </p>
      <div className="mt-5 flex flex-wrap justify-center gap-1.5">
        {['CSV', 'Excel', 'GeoJSON', 'JSON', 'KML / KMZ', '.zip', '.gz'].map((f) => (
          <span key={f} className="rounded-full border border-line bg-surface px-2.5 py-0.5 text-[12px] font-semibold text-ink-2">
            {f}
          </span>
        ))}
      </div>
      <p className="mt-3 text-[12.5px] text-ink-3">Any size – the file stays on this computer until its checked rows are sent.</p>
    </div>
  );
}

function FileSummary({
  file,
  inspection,
  reading,
  error,
  presetLabel,
  presetDescription,
  onPlan,
  onReplace,
  onClear,
}: {
  file: File;
  inspection: Inspection | null;
  reading: boolean;
  error: string | null;
  presetLabel: string | null;
  presetDescription: string | null;
  onPlan: (plan: ReadPlan) => void;
  onReplace: (f: File) => void;
  onClear: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const layout = inspection?.layout;
  const plan = inspection?.plan;
  const container = layout?.container === 'gzip' ? ' (gzip)' : layout?.container === 'zip' ? ' (in a .zip)' : '';
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-sm">
      <div className="flex flex-wrap items-start gap-4 p-5">
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-lagoon-soft text-lagoon-ink">
          <FileSpreadsheet className="size-6" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold text-ink" title={file.name}>
            {file.name}
          </p>
          <p className="text-[13px] text-ink-3">
            {bytes(file.size)}
            {plan && ` · ${IMPORT_FORMAT_LABELS[plan.format]}${container}`}
          </p>
          {reading && (
            <p className="mt-2 flex items-center gap-2 text-[13px] text-ink-2">
              <ScanSearch className="size-4 animate-pulse text-accent" aria-hidden />
              Reading the first rows…
            </p>
          )}
          {error && !reading && (
            <p role="alert" className="mt-2 text-[13px] font-medium text-danger-ink">
              {error}
            </p>
          )}
          {inspection && !reading && (
            <p className="mt-2 text-[13px] text-ink-2">
              <strong className="font-semibold text-ink">
                {inspection.complete ? fmt.plural(inspection.records.length, 'row') : `About ${fmt.compact(inspection.estimatedRows ?? 0)} rows`}
              </strong>{' '}
              · {fmt.plural(inspection.columns.length, 'column')} · the first {fmt.number(inspection.records.length)} read in {fmt.number(inspection.sampleMs)} ms
            </p>
          )}
        </div>
        <div className="flex gap-2">
          <input
            ref={input}
            type="file"
            accept={ACCEPT}
            className="sr-only"
            aria-label="Choose another file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onReplace(f);
              e.target.value = '';
            }}
          />
          <Button size="sm" onClick={() => input.current?.click()} disabled={reading}>
            Another file
          </Button>
          <Button size="sm" variant="ghost" onClick={onClear} disabled={reading}>
            Clear
          </Button>
        </div>
      </div>
      {layout && plan && (layout.entries.length > 1 || layout.sheets.length > 1) && (
        <div className="flex flex-wrap items-center gap-3 border-t border-line bg-subtle/50 px-5 py-3">
          <label htmlFor="imp-entry" className="text-[13px] font-medium text-ink-2">
            {layout.container === 'xlsx' ? 'Worksheet' : 'File inside the .zip'}
          </label>
          {layout.container === 'xlsx' ? (
            <Select id="imp-entry" className="h-9 max-w-xs" value={String(plan.sheet ?? 0)} onChange={(e) => onPlan({ format: 'xlsx', sheet: Number(e.target.value) })}>
              {layout.sheets.map((s, i) => (
                <option key={s} value={i}>
                  {s}
                </option>
              ))}
            </Select>
          ) : (
            <Select id="imp-entry" className="h-9 max-w-md" value={plan.entry ?? ''} onChange={(e) => onPlan({ format: formatFromName(e.target.value) ?? 'csv', entry: e.target.value })}>
              {layout.entries.map((en) => (
                <option key={en.name} value={en.name}>
                  {en.name} ({bytes(en.size)})
                </option>
              ))}
            </Select>
          )}
        </div>
      )}
      {presetLabel && inspection && !reading && (
        <div className="flex gap-3 border-t border-line bg-lagoon-soft/60 px-5 py-3 text-[13px] text-lagoon-ink">
          <Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>
            <strong className="font-semibold">Recognised: {presetLabel}.</strong> {presetDescription}
          </p>
        </div>
      )}
    </div>
  );
}

function Notice({ icon, tone, children }: { icon: ReactNode; tone: 'lagoon'; children: ReactNode }) {
  return (
    <div className={cn('flex gap-3 rounded-xl border px-4 py-3 text-[13.5px] leading-relaxed [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0', tone === 'lagoon' && 'border-lagoon/25 bg-lagoon-soft text-lagoon-ink')}>
      {icon}
      <p>{children}</p>
    </div>
  );
}

/** The first rows of the file exactly as they are in it. */
function RawPreview({ inspection }: { inspection: Inspection }) {
  const rows = inspection.records.slice(0, 6);
  return (
    <details className="group overflow-hidden rounded-xl border border-line bg-surface shadow-sm">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-3 text-[14px] font-semibold text-ink hover:bg-hover">
        The first rows of the file, as they are
        <span className="text-[12.5px] font-normal text-ink-3 group-open:hidden">Show</span>
        <span className="hidden text-[12.5px] font-normal text-ink-3 group-open:inline">Hide</span>
      </summary>
      <div className="overflow-x-auto border-t border-line">
        <table className="text-[12.5px]">
          <thead className="bg-subtle/70 text-left text-ink-3">
            <tr>
              {inspection.columns.map((c) => (
                <th key={c} scope="col" className="whitespace-nowrap px-3 py-2 font-mono font-medium">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r, i) => (
              <tr key={i}>
                {inspection.columns.map((c) => {
                  const s = textOf(r[c]);
                  return (
                    <td key={c} className="max-w-[14rem] truncate whitespace-nowrap px-3 py-1.5 text-ink-2" title={s}>
                      {s}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** How a big file is handled, in three short points. */
function BigDataCard() {
  const points: { icon: LucideIcon; title: string; text: string }[] = [
    { icon: Cpu, title: 'Read in your browser', text: 'Streamed in a background thread – a 400 MB file needs only a few megabytes of memory, and the page stays responsive.' },
    { icon: Gauge, title: 'Sent in compressed batches', text: 'Checked rows go in gzip batches of up to 5,000, three at a time, while the next ones are read.' },
    { icon: Database, title: 'Saved in one pass', text: 'The server places and matches every row at once with set-based SQL, in one transaction – and an import can be undone.' },
  ];
  return (
    <div className="overflow-hidden rounded-2xl bg-navy p-5 text-on-navy shadow-md">
      <p className="text-[11.5px] font-semibold uppercase tracking-[0.14em] text-on-navy-2">Built for big files</p>
      <p className="mt-1 font-display text-[1.3rem] font-semibold leading-snug">62,000 places imported in under 10 seconds</p>
      <ul className="mt-4 space-y-3.5">
        {points.map(({ icon: Icon, title, text }) => (
          <li key={title} className="flex gap-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white/10 text-[#ffb08a]">
              <Icon className="size-4" aria-hidden />
            </span>
            <span className="min-w-0">
              <span className="block text-[13.5px] font-semibold">{title}</span>
              <span className="block text-[12.5px] leading-relaxed text-on-navy-2">{text}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SourcesCard() {
  const sources = [
    { label: 'OpenStreetMap exports (HOT, on HDX)', note: 'Hotels, restaurants, banks, hospitals, ports – recognised automatically', href: 'https://data.humdata.org/organization/hot' },
    { label: 'OurAirports', note: 'Airports with scheduled flights – recognised automatically', href: 'https://ourairports.com/data/' },
    { label: 'Wikidata Query Service', note: 'Tourist attractions with coordinates and photos', href: 'https://query.wikidata.org/' },
  ];
  return (
    <Card title="Where to find open data">
      <ul className="space-y-3">
        {sources.map((s) => (
          <li key={s.href}>
            <a href={s.href} target="_blank" rel="noreferrer" className="group inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-accent-ink hover:text-accent">
              {s.label}
              <ExternalLink className="size-3.5" aria-hidden />
            </a>
            <p className="text-[12.5px] text-ink-3">{s.note}</p>
          </li>
        ))}
        <li className="border-t border-line pt-3 text-[12.5px] text-ink-3">
          A tourism office spreadsheet works too: its columns are matched by name, and the{' '}
          <Link to="/admin/import?tab=history" className="font-semibold text-ink-2 underline underline-offset-2">
            history
          </Link>{' '}
          keeps every import.
          <Badge tone="info" className="ml-1">
            Excel
          </Badge>
        </li>
      </ul>
    </Card>
  );
}
