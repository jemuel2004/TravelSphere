/// <reference lib="webworker" />
/**
 * The Import data page's background thread. It reads the file with the shared streaming readers (the file is never
 * loaded whole: a 400 MB GeoJSON uses the memory of a few megabytes), checks every row with the same compiled mapping
 * the API uses, and sends the checked rows in gzip-compressed batches – three on their way while the next ones are
 * read. The page only receives a progress report a few times a second, so it stays responsive whatever the file size.
 */
import { columnsOf, dataSize, inspectLayout, readRecords, type ByteSource, type ReadPlan, type SourceRecord } from '@shared/import-readers';
import { compileMapping, IMPORT_BATCH_BYTES, IMPORT_BATCH_ROWS, IMPORT_MAX_ISSUES, type MappedRow, type RowIssue } from '@shared/imports';
import { SAMPLE_ROWS, type FromWorker, type Inspection, type ScanResult, type ToWorker, type UploadProgress } from './protocol';

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (message: FromWorker) => scope.postMessage(message);

/** Batches on their way at once: enough to keep the connection busy while the next batch is read. */
const CONCURRENCY = 3;
const PROGRESS_EVERY_MS = 150;
const MAX_ATTEMPTS = 5;

/** A browser File as the readers' random-access byte source. */
function fileSource(file: File): ByteSource {
  return {
    name: file.name,
    size: file.size,
    read: async (start, end) => new Uint8Array(await file.slice(start, end).arrayBuffer()),
    stream: (start, end) => file.slice(start, end).stream(),
  };
}

class UploadError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : 'The file could not be read.');
const isAbort = (err: unknown) => err instanceof DOMException && err.name === 'AbortError';
const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (clearTimeout(timer), reject(new DOMException('Cancelled', 'AbortError'))), { once: true });
  });

// ── Inspecting ───────────────────────────────────────────────────────────────
async function inspect(file: File, wanted?: ReadPlan | null): Promise<Inspection> {
  const started = performance.now();
  const src = fileSource(file);
  const layout = await inspectLayout(src);
  const plan = wanted ?? layout.plan;
  if (!plan) return { layout, plan: null, records: [], columns: [], estimatedRows: null, complete: true, sampleMs: 0 };
  const records: SourceRecord[] = [];
  let bytesRead = 0;
  let textRead = 0;
  let complete = true;
  for await (const batch of readRecords(src, plan, SAMPLE_ROWS)) {
    records.push(...batch.records);
    bytesRead = batch.bytesRead;
    textRead = batch.textRead ?? 0;
    if (records.length >= SAMPLE_ROWS) {
      complete = false;
      break;
    }
  }
  // Rows in the whole file: from the text the sample took and the uncompressed size; otherwise (Excel) from the
  // compressed bytes read so far, which run a little ahead of the reader.
  let estimatedRows: number | null = records.length;
  if (!complete) {
    const size = await dataSize(src, plan, layout.entries);
    const entry = plan.entry ? layout.entries.find((e) => e.name === plan.entry) : undefined;
    const total = entry?.compressedSize ?? src.size;
    estimatedRows =
      size && textRead > 0
        ? Math.round((records.length * size) / textRead)
        : bytesRead > 0
          ? Math.round((records.length * total) / bytesRead)
          : null;
  }
  return {
    layout,
    plan,
    records: records.slice(0, SAMPLE_ROWS),
    columns: columnsOf(records),
    estimatedRows,
    complete,
    sampleMs: Math.round(performance.now() - started),
  };
}

/** The first rows that pass the mapping's rules – for files whose first rows are all left out (sorted or worldwide data). */
async function scan(message: Extract<ToWorker, { type: 'scan' }>): Promise<ScanResult> {
  controller?.abort();
  const ctrl = new AbortController();
  controller = ctrl;
  try {
    const check = compileMapping(message.dataset, message.mapping);
    const records: SourceRecord[] = [];
    const rowNumbers: number[] = [];
    let rowNo = 0;
    for await (const batch of readRecords(fileSource(message.file), message.plan)) {
      if (ctrl.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      for (const record of batch.records) {
        rowNo++;
        if (check(record, rowNo).kind === 'skipped') continue;
        records.push(record);
        rowNumbers.push(rowNo);
      }
      if (records.length >= SAMPLE_ROWS) return { records: records.slice(0, SAMPLE_ROWS), rowNumbers: rowNumbers.slice(0, SAMPLE_ROWS), rowsScanned: rowNo, complete: false };
    }
    return { records, rowNumbers, rowsScanned: rowNo, complete: true };
  } finally {
    if (controller === ctrl) controller = null;
  }
}

// ── Uploading ────────────────────────────────────────────────────────────────
let controller: AbortController | null = null;

/** Rough size of a row as JSON – cheap enough to run for every row, to keep each batch near IMPORT_BATCH_BYTES. */
function sizeOf(row: MappedRow): number {
  let n = 24;
  for (const key in row) {
    const v = row[key];
    n += key.length + 4;
    if (typeof v === 'string') n += v.length * 1.1 + 2;
    else if (Array.isArray(v)) n += v.length * 14 + 2;
    else n += 8;
  }
  return n;
}

async function gzip(text: string): Promise<ArrayBuffer> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

interface Batch {
  rows: [number, MappedRow][];
  read: number;
  filtered: number;
  rejected: number;
  issues: RowIssue[];
}
const emptyBatch = (): Batch => ({ rows: [], read: 0, filtered: 0, rejected: 0, issues: [] });

async function upload(message: Extract<ToWorker, { type: 'upload' }>): Promise<void> {
  controller?.abort();
  const ctrl = new AbortController();
  controller = ctrl;
  const { signal } = ctrl;
  const src = fileSource(message.file);
  const entry = message.plan.entry ? (await inspectLayout(src)).entries.find((e) => e.name === message.plan.entry) : undefined;
  const check = compileMapping(message.dataset, message.mapping);
  const started = performance.now();
  const progress: UploadProgress = {
    rowsRead: 0,
    rowsStaged: 0,
    rowsRejected: 0,
    rowsFiltered: 0,
    bytesRead: 0,
    bytesTotal: entry?.compressedSize ?? src.size,
    bytesSent: 0,
    batches: 0,
    inFlight: 0,
    elapsedMs: 0,
  };
  const report = () => {
    progress.elapsedMs = Math.round(performance.now() - started);
    post({ type: 'progress', progress: { ...progress } });
  };

  /** Sends one batch, again after a pause when the server is busy or the connection drops. */
  const send = async (batch: Batch) => {
    const body = await gzip(JSON.stringify(batch));
    for (let attempt = 1; ; attempt++) {
      let res: Response;
      try {
        res = await fetch(message.url, {
          method: 'POST',
          body,
          headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', Accept: 'application/json' },
          credentials: message.credentials,
          signal,
        });
      } catch (err) {
        if (isAbort(err) || attempt >= MAX_ATTEMPTS) throw isAbort(err) ? err : new UploadError('The connection to the server was lost while sending the file.', 0);
        await wait(1000 * 2 ** attempt, signal);
        continue;
      }
      if (res.ok) {
        const result = (await res.json()) as { staged: number; rejected: number };
        progress.rowsStaged += result.staged;
        // The batch's own rejected rows were counted when they were read; add those the server's check refused.
        progress.rowsRejected += result.rejected - batch.rejected;
        progress.bytesSent += body.byteLength;
        progress.batches++;
        return;
      }
      if ((res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) && attempt < MAX_ATTEMPTS) {
        const retryAfter = Number(res.headers.get('Retry-After'));
        await wait(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1000 * 2 ** attempt, signal);
        continue;
      }
      const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      throw new UploadError(data?.error?.message ?? `The server refused the rows (${res.status}).`, res.status);
    }
  };

  const inflight = new Set<Promise<void>>();
  // Set by a batch that failed (in a callback, so declared with its full type for the checks after an await).
  let failure = null as Error | null;
  let batch = emptyBatch();
  let batchBytes = 0;
  let issueBudget = IMPORT_MAX_ISSUES;
  const note = (issues: RowIssue[]) => {
    for (const issue of issues) {
      if (issueBudget <= 0) return;
      batch.issues.push(issue);
      issueBudget--;
    }
  };
  const flush = async () => {
    if (!batch.rows.length && !batch.read) return;
    const body = batch;
    batch = emptyBatch();
    batchBytes = 0;
    const work: Promise<void> = send(body)
      .catch((err: unknown) => void (failure ??= err instanceof Error ? err : new Error(messageOf(err))))
      .finally(() => {
        inflight.delete(work);
        progress.inFlight = inflight.size;
      });
    inflight.add(work);
    progress.inFlight = inflight.size;
    // Reading waits while three batches are on their way, so memory stays flat on a slow connection.
    if (inflight.size >= CONCURRENCY) await Promise.race(inflight);
    if (failure) throw failure;
  };

  try {
    let rowNo = 0;
    let lastReport = 0;
    for await (const { records, bytesRead } of readRecords(src, message.plan)) {
      if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      for (const record of records) {
        rowNo++;
        batch.read++;
        const out = check(record, rowNo);
        if (out.kind === 'ok') {
          batch.rows.push([rowNo, out.row]);
          batchBytes += sizeOf(out.row);
          if (out.warnings.length) note(out.warnings);
        } else if (out.kind === 'rejected') {
          batch.rejected++;
          progress.rowsRejected++;
          note(out.issues);
        } else {
          batch.filtered++;
          progress.rowsFiltered++;
        }
        if (batch.rows.length >= IMPORT_BATCH_ROWS || batchBytes >= IMPORT_BATCH_BYTES) await flush();
      }
      progress.rowsRead = rowNo;
      progress.bytesRead = bytesRead;
      if (performance.now() - lastReport > PROGRESS_EVERY_MS) {
        lastReport = performance.now();
        report();
      }
    }
    progress.bytesRead = progress.bytesTotal;
    await flush();
    await Promise.all(inflight);
    if (failure) throw failure;
    report();
    post({ type: 'uploaded', progress: { ...progress }, readMs: progress.elapsedMs });
  } catch (err) {
    ctrl.abort();
    await Promise.allSettled(inflight);
    if (isAbort(err)) post({ type: 'cancelled' });
    else post({ type: 'error', message: messageOf(err), status: err instanceof UploadError ? err.status : undefined });
  } finally {
    if (controller === ctrl) controller = null;
  }
}

scope.onmessage = (event: MessageEvent<ToWorker>) => {
  const message = event.data;
  if (message.type === 'cancel') controller?.abort();
  else if (message.type === 'inspect')
    inspect(message.file, message.plan).then(
      (inspection) => post({ type: 'inspected', inspection }),
      (err: unknown) => post({ type: 'error', message: messageOf(err) }),
    );
  else if (message.type === 'scan')
    scan(message).then(
      (result) => post({ type: 'scanned', result }),
      (err: unknown) => post(isAbort(err) ? { type: 'cancelled' } : { type: 'error', message: messageOf(err) }),
    );
  else void upload(message);
};
