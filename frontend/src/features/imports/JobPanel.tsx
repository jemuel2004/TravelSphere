import { useEffect, useRef, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CircleAlert, Download, FileWarning, Map as MapIcon, Plane, RotateCcw, Sparkles, Undo2, X } from 'lucide-react';
import { IMPORT_DATASET_INFO, IMPORT_FORMAT_LABELS, IMPORT_STATUS_LABELS, type ImportStatus } from '@shared/imports';
import type { ImportJobDTO } from '@shared/types';
import { Badge } from '@/components/ui/Badge';
import { Button, LinkButton } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { useConfirm, useToast } from '@/components/ui/feedback-context';
import { ErrorState, LoadingRows } from '@/components/ui/States';
import { useManage } from '@/hooks/auth';
import { fmt } from '@/lib/format';
import { api, buildUrl, errorMessage } from '@/services/api';
import { bytes, DATASET_ADMIN_PATH, perSecond, seconds, STATUS_TONE } from './format';
import type { UploadProgress } from './protocol';
import { useImportJob } from './queries';

/** A progress bar drawn as a flight: a dashed route, the flown part in coral, a plane at the head. */
export function RouteProgress({ value, label, className }: { value: number | null; label: string; className?: string }) {
  const pct = value == null ? null : Math.max(0, Math.min(100, value * 100));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct == null ? undefined : Math.round(pct)}
      className={cn('relative h-7', className)}
    >
      <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 border-t-2 border-dashed border-line-strong" />
      {pct == null ? (
        <svg className="absolute inset-x-0 top-1/2 h-1 w-full -translate-y-1/2 overflow-visible text-accent" preserveAspectRatio="none" aria-hidden>
          <line x1="0" y1="2" x2="100%" y2="2" stroke="currentColor" strokeWidth="3" className="flight-path" />
        </svg>
      ) : (
        <>
          <div className="absolute left-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-accent transition-[width] duration-300 ease-out" style={{ width: `${pct}%` }} />
          <span
            className="absolute top-1/2 grid size-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-surface text-accent shadow-sm ring-1 ring-accent/30 transition-[left] duration-300 ease-out"
            style={{ left: `${pct}%` }}
          >
            <Plane className="size-4 rotate-45" aria-hidden />
          </span>
        </>
      )}
    </div>
  );
}

function Metric({ label, value, hint, className }: { label: string; value: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <dt className="text-[11.5px] font-semibold uppercase tracking-[0.08em] text-ink-3">{label}</dt>
      <dd className="mt-0.5 truncate font-display text-[1.45rem] font-semibold leading-tight tabular text-ink">{value}</dd>
      {hint && <dd className="truncate text-[12px] text-ink-3">{hint}</dd>}
    </div>
  );
}

// ── Sending the file (in the browser) ────────────────────────────────────────
export function UploadView({ fileName, progress, onCancel, cancelling }: { fileName: string; progress: UploadProgress | null; onCancel: () => void; cancelling: boolean }) {
  const share = progress && progress.bytesTotal > 0 ? progress.bytesRead / progress.bytesTotal : null;
  const elapsed = progress?.elapsedMs ?? 0;
  const left = share && share > 0.02 ? (elapsed / share) * (1 - share) : null;
  return (
    <section aria-live="polite" className="rounded-2xl border border-line bg-surface p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-accent-ink">Reading and sending</p>
          <h3 className="mt-1 truncate text-[1.15rem] font-semibold text-ink">{fileName}</h3>
          <p className="mt-0.5 text-[13px] text-ink-3">Read in a background thread, checked row by row, and sent in compressed batches – keep this page open.</p>
        </div>
        <Button icon={<X />} onClick={onCancel} loading={cancelling}>
          Cancel
        </Button>
      </div>
      <RouteProgress value={share} label="Share of the file read" className="mt-5" />
      <div className="mt-1 flex justify-between text-[12.5px] tabular text-ink-3">
        <span>{share == null ? 'Starting…' : `${Math.round(share * 100)}% of ${bytes(progress!.bytesTotal)}`}</span>
        <span>{left == null ? '' : left < 1500 ? 'almost done' : `about ${seconds(left)} left`}</span>
      </div>
      <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-line pt-4 sm:grid-cols-4">
        <Metric label="Rows read" value={fmt.number(progress?.rowsRead ?? 0)} hint={`${fmt.number(perSecond(progress?.rowsRead ?? 0, elapsed))} rows a second`} />
        <Metric label="Accepted" value={fmt.number(progress?.rowsStaged ?? 0)} hint={`${fmt.plural(progress?.batches ?? 0, 'batch', 'batches')} · ${progress?.inFlight ?? 0} on the way`} />
        <Metric label="Problems" value={fmt.number(progress?.rowsRejected ?? 0)} hint="listed after the check" />
        <Metric label="Left out" value={fmt.number(progress?.rowsFiltered ?? 0)} hint={`${bytes(progress?.bytesSent ?? 0)} sent, compressed`} />
      </dl>
    </section>
  );
}

// ── The import on the server ─────────────────────────────────────────────────
export function JobView({ id, onAnother }: { id: number; onAnother: () => void }) {
  const { data: job, error, refetch, isLoading } = useImportJob(id);
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const { can } = useManage();
  const previous = useRef<ImportStatus | null>(null);

  // Once an import is saved (or undone), everything that shows its records is out of date.
  useEffect(() => {
    if (!job) return;
    const was = previous.current;
    previous.current = job.status;
    if (was && was !== job.status && (job.status === 'completed' || job.status === 'undone')) {
      void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'import-job' });
    }
  }, [job, qc]);

  const setJob = (next: ImportJobDTO) => qc.setQueryData(['import-job', id], next);
  const commit = useMutation({
    mutationFn: () => api.post<{ job: ImportJobDTO }>(`/api/imports/${id}/commit`),
    onSuccess: ({ job: next }) => setJob(next),
    onError: (err) => toast.error(errorMessage(err)),
  });
  const discard = useMutation({
    mutationFn: () => api.del(`/api/imports/${id}`),
    onSuccess: async () => {
      await refetch();
      void qc.invalidateQueries({ queryKey: ['imports'] });
      toast.success('The import was discarded. Nothing was changed.');
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const undo = useMutation({
    mutationFn: () => api.post<{ removed: number; job: ImportJobDTO }>(`/api/imports/${id}/undo`),
    onSuccess: ({ removed, job: next }) => {
      setJob(next);
      void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'import-job' });
      toast.success(`Undone: ${fmt.plural(removed, IMPORT_DATASET_INFO[next.dataset].one, IMPORT_DATASET_INFO[next.dataset].many)} removed.`);
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const askUndo = async () => {
    if (!job) return;
    const info = IMPORT_DATASET_INFO[job.dataset];
    const ok = await confirm({
      title: `Undo the import of ${job.fileName}?`,
      message: `The ${fmt.number(job.inserted)} ${info.many} it added are deleted. Records it updated keep their new values.`,
      confirmLabel: 'Undo import',
      tone: 'danger',
    });
    if (ok) undo.mutate();
  };

  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (isLoading || !job) return <LoadingRows rows={4} />;
  const info = IMPORT_DATASET_INFO[job.dataset];

  return (
    <section aria-live="polite" className="space-y-5">
      <JobTicket job={job} />

      {(job.status === 'analyzing' || job.status === 'committing') && (
        <div className="rounded-2xl border border-line bg-surface p-5 shadow-sm sm:p-6">
          <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-accent-ink">
            {job.status === 'analyzing' ? 'Checking on the server' : 'Saving'}
          </p>
          <h3 className="mt-1 text-[1.15rem] font-semibold text-ink">{job.phase ?? IMPORT_STATUS_LABELS[job.status]}…</h3>
          <p className="mt-0.5 text-[13px] text-ink-3">
            {job.status === 'analyzing'
              ? `Every row is placed in its province and city or municipality and compared with the ${info.many} already stored – all at once in the database, not row by row.`
              : `One transaction: if anything goes wrong, nothing is changed.`}
          </p>
          <RouteProgress value={job.progress} label={job.phase ?? 'Progress'} className="mt-5" />
        </div>
      )}

      {job.status === 'ready' && <Review job={job} onCommit={() => commit.mutate()} committing={commit.isPending} onDiscard={() => discard.mutate()} discarding={discard.isPending} />}

      {job.status === 'completed' && (
        <Completed job={job} canUndo={can('content.delete')} onUndo={() => void askUndo()} undoing={undo.isPending} onAnother={onAnother} />
      )}

      {job.status === 'failed' && (
        <div className="flex flex-wrap items-start gap-3 rounded-2xl border border-danger/30 bg-danger-soft p-5 text-[14px] text-danger-ink">
          <CircleAlert className="mt-0.5 size-5 shrink-0" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">The import stopped – nothing was changed.</p>
            {job.message && <p className="mt-1 text-[13px]">{job.message}</p>}
          </div>
          <Button onClick={() => discard.mutate()} loading={discard.isPending}>
            Discard
          </Button>
        </div>
      )}

      {job.status === 'uploading' && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-5 text-[14px] text-ink-2 shadow-sm">
          <FileWarning className="size-5 shrink-0 text-warning-ink" aria-hidden />
          <p className="min-w-0 flex-1">This file was not sent completely – the page that was sending it was closed. Discard it and import the file again.</p>
          <Button onClick={() => discard.mutate()} loading={discard.isPending}>
            Discard
          </Button>
        </div>
      )}

      {(job.status === 'cancelled' || job.status === 'undone') && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-5 text-[14px] text-ink-2 shadow-sm">
          <p>
            {job.status === 'undone'
              ? `This import was undone${job.undoneAt ? ` ${fmt.relative(job.undoneAt)}` : ''}: ${fmt.plural(job.removed, info.one, info.many)} removed.`
              : 'This import was discarded – nothing was changed.'}
          </p>
          <Button variant="primary" icon={<Sparkles />} onClick={onAnother}>
            Start a new import
          </Button>
        </div>
      )}

      {job.issues && job.issues.length > 0 && job.status !== 'cancelled' && <IssueTable job={job} />}
    </section>
  );
}

/** The import as a boarding pass: from the file, to the dataset. */
function JobTicket({ job }: { job: ImportJobDTO }) {
  const info = IMPORT_DATASET_INFO[job.dataset];
  return (
    <div className="ticket overflow-hidden rounded-2xl border border-line bg-surface shadow-sm [--notch-at:5.25rem]">
      <div className="grid gap-4 px-6 pb-4 pt-5 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-center">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-3">From</p>
          <p className="truncate font-display text-[1.2rem] font-semibold text-ink" title={job.fileName}>
            {job.fileName}
          </p>
          <p className="text-[12.5px] text-ink-3">
            {IMPORT_FORMAT_LABELS[job.format]} · {bytes(job.fileBytes)}
          </p>
        </div>
        <Plane className="hidden size-6 rotate-45 text-accent sm:block" aria-hidden />
        <div className="min-w-0 sm:text-right">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-3">To</p>
          <p className="truncate font-display text-[1.2rem] font-semibold text-ink">{info.label}</p>
          <p className="text-[12.5px] text-ink-3">
            Import #{job.id} · {job.createdBy?.fullName ?? 'Command line'} · {fmt.relative(job.createdAt)}
          </p>
        </div>
      </div>
      <div className="ticket-tear mx-5" />
      <dl className="grid grid-cols-2 gap-4 px-6 py-4 sm:grid-cols-4">
        <Metric label="Rows read" value={fmt.number(job.rowsRead)} hint={job.readMs ? `in ${seconds(job.readMs)} · ${fmt.number(perSecond(job.rowsRead, job.readMs))}/s` : undefined} />
        <Metric label="Checked rows" value={fmt.number(job.rowsStaged)} hint="sent to the server" />
        <Metric label="Problems" value={fmt.number(job.rowsRejected)} hint={job.rowsRejected ? 'listed below' : 'none'} />
        <Metric label="Left out" value={fmt.number(job.rowsFiltered)} hint="by the rules" />
      </dl>
      <div className="flex items-center justify-between gap-2 border-t border-line bg-subtle/50 px-6 py-2.5">
        <Badge tone={STATUS_TONE[job.status]}>{IMPORT_STATUS_LABELS[job.status]}</Badge>
        <span className="text-[12px] text-ink-3">
          When a row matches a stored {info.one}: <span className="font-medium text-ink-2">{job.options.onDuplicate === 'update' ? 'update it' : 'keep it as it is'}</span>
          {' · '}source <span className="font-mono text-ink-2">{job.options.source}</span>
        </span>
      </div>
    </div>
  );
}

function Review({ job, onCommit, committing, onDiscard, discarding }: { job: ImportJobDTO; onCommit: () => void; committing: boolean; onDiscard: () => void; discarding: boolean }) {
  const info = IMPORT_DATASET_INFO[job.dataset];
  const a = job.stats.analysis;
  if (!a) return null;
  const updating = job.options.onDuplicate === 'update' ? a.existing - a.locked : 0;
  const changes = a.newRows + updating;
  const rows: { label: string; value: number; note: string; tone?: 'good' | 'muted' | 'warn' }[] = [
    { label: `New ${info.many}`, value: a.newRows, note: 'will be added', tone: 'good' },
    {
      label: `Already stored`,
      value: a.existing,
      note: job.options.onDuplicate === 'update' ? `will be updated with the file's values${a.locked ? ` (${fmt.number(a.locked)} published – only an administrator may change them)` : ''}` : 'kept as they are',
      tone: 'good',
    },
    { label: 'Repeated in the file', value: a.duplicates, note: 'the last copy is used', tone: 'muted' },
    {
      label: 'Outside the provinces',
      value: a.unplaced,
      note: job.dataset === 'destinations' ? 'not in any province or city on the map – not imported' : 'not in any province on the map – not imported',
      tone: 'warn',
    },
  ];
  return (
    <div className="rounded-2xl border border-line bg-surface p-5 shadow-sm sm:p-6">
      <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-accent-ink">Checked · ready to import</p>
      <h3 className="mt-1 font-display text-[1.45rem] font-semibold text-ink">
        {changes ? `${fmt.number(changes)} ${changes === 1 ? info.one : info.many} will be added or updated` : `Nothing would change`}
      </h3>
      <p className="mt-1 text-[13px] text-ink-3">Compared with what is stored – nothing has been changed yet. Import it, or discard it.</p>
      <ul className="mt-5 divide-y divide-line rounded-xl border border-line">
        {rows.map((r) => (
          <li key={r.label} className="flex items-center justify-between gap-4 px-4 py-3">
            <span className="min-w-0">
              <span className="block text-[14px] font-semibold text-ink">{r.label}</span>
              <span className="block text-[12.5px] text-ink-3">{r.note}</span>
            </span>
            <span className={cn('shrink-0 font-display text-[1.3rem] font-semibold tabular', r.value === 0 ? 'text-ink-3' : r.tone === 'warn' ? 'text-warning-ink' : 'text-ink')}>
              {fmt.number(r.value)}
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <Button variant="primary" size="lg" icon={<Plane />} onClick={onCommit} loading={committing} disabled={changes === 0}>
          Import {fmt.number(changes)} {changes === 1 ? info.one : info.many}
        </Button>
        <Button size="lg" onClick={onDiscard} loading={discarding}>
          Discard
        </Button>
      </div>
    </div>
  );
}

function Completed({ job, canUndo, onUndo, undoing, onAnother }: { job: ImportJobDTO; canUndo: boolean; onUndo: () => void; undoing: boolean; onAnother: () => void }) {
  const info = IMPORT_DATASET_INFO[job.dataset];
  const photos = job.stats.photos;
  const photosDone = photos ? photos.stored + photos.failed : 0;
  return (
    <div className="relative overflow-hidden rounded-2xl border border-line bg-surface p-5 shadow-sm sm:p-6">
      <div className="stamp pointer-events-none absolute right-7 top-6 hidden size-[7.5rem] text-center sm:grid" aria-hidden>
        <span className="leading-none">
          <span className="block text-[10px] font-bold uppercase tracking-[0.16em]">Imported</span>
          <span className="mt-1 block font-display text-[15px] font-semibold">{job.committedAt ? fmt.date(job.committedAt).replace(/,? \d{4}$/, '') : ''}</span>
          <span className="mt-0.5 block text-[9.5px] font-bold uppercase tracking-[0.1em]">TravelSphere</span>
        </span>
      </div>
      <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-lagoon-ink">Done</p>
      <h3 className="mt-1 max-w-[34rem] font-display text-[1.45rem] font-semibold text-ink">
        {fmt.number(job.inserted)} new and {fmt.number(job.updated)} updated {info.many}
      </h3>
      <p className="mt-1 max-w-[36rem] text-[13px] text-ink-3">
        Saved in {seconds(job.mergeMs ?? 0)}
        {job.readMs ? ` after reading the file in ${seconds(job.readMs)}` : ''}.{' '}
        {job.stats.rescored ? `The accessibility grades of ${fmt.plural(job.stats.rescored, 'destination')} were recomputed. ` : ''}
        {job.skipped ? `${fmt.plural(job.skipped, 'row')} matched records that were kept or repeated rows.` : ''}
      </p>
      {photos && (
        <div className="mt-4 max-w-xl rounded-xl border border-line bg-canvas/60 p-4">
          <p className="text-[13px] font-semibold text-ink">
            Photos {job.phase ? 'downloading' : 'downloaded'}: {fmt.number(photos.stored)} of {fmt.number(photos.queued)}
            {photos.failed ? <span className="font-normal text-ink-3"> · {fmt.number(photos.failed)} could not be downloaded</span> : null}
          </p>
          {job.phase && <RouteProgress value={photos.queued ? photosDone / photos.queued : null} label="Photos downloaded" className="mt-2" />}
          <p className="mt-1 text-[12px] text-ink-3">Photos are fetched from their web address in the background; you can leave this page.</p>
        </div>
      )}
      <div className="mt-5 flex flex-wrap gap-2">
        <LinkButton to={DATASET_ADMIN_PATH[job.dataset]} variant="primary">
          Open {info.many}
        </LinkButton>
        <LinkButton to="/admin/map" icon={<MapIcon />}>
          See them on the map
        </LinkButton>
        <Button icon={<RotateCcw />} onClick={onAnother}>
          Import another file
        </Button>
        {canUndo && job.inserted > 0 && (
          <Button variant="ghost" icon={<Undo2 />} onClick={onUndo} loading={undoing}>
            Undo this import
          </Button>
        )}
      </div>
    </div>
  );
}

function IssueTable({ job }: { job: ImportJobDTO }) {
  const issues = job.issues ?? [];
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
        <div>
          <h3 className="text-[15px] font-semibold text-ink">Problems found</h3>
          <p className="text-[12.5px] text-ink-3">
            {issues.length >= 500 ? 'The first 500 problems' : fmt.plural(issues.length, 'problem')} – rows marked “not imported” were left out; other values were left empty.
          </p>
        </div>
        <a
          href={buildUrl(`/api/imports/${job.id}/issues.csv`)}
          className="inline-flex h-9 items-center gap-2 rounded-full border border-line-strong bg-surface px-4 text-[13px] font-semibold text-ink hover:bg-hover"
          download
        >
          <Download className="size-4" aria-hidden />
          Download as CSV
        </a>
      </div>
      <div className="max-h-[22rem] overflow-auto">
        <table className="w-full text-[13px]">
          <caption className="sr-only">Problems found in the file</caption>
          <thead className="sticky top-0 border-b border-line bg-subtle text-left text-[12px] text-ink-3">
            <tr>
              <th scope="col" className="px-3 py-2 pl-5 font-medium">
                Row
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Result
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Problem
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Value in the file
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {issues.slice(0, 200).map((i, n) => (
              <tr key={n}>
                <td className="px-3 py-1.5 pl-5 tabular text-ink-3">{fmt.number(i.row)}</td>
                <td className="whitespace-nowrap px-3 py-1.5">{i.level === 'error' ? <Badge tone="danger">Not imported</Badge> : <Badge tone="warning">Value left out</Badge>}</td>
                <td className="px-3 py-1.5 text-ink-2">
                  <span className="font-semibold text-ink">{i.field}</span> {i.message}
                </td>
                <td className="max-w-[16rem] truncate px-3 py-1.5 font-mono text-[12px] text-ink-3">{i.value ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

