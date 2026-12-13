/**
 * Imports a file on disk through the same pipeline as the Admin Panel: read and check every row with the shared
 * readers and mapping, stage the rows, compare them with what is stored, then commit. Used by `npm run db:import`
 * and by the seed, which loads the open data in data/open-data this way.
 */
import { columnsOf, formatFromName, inspectLayout, readRecords, type ReadPlan, type SourceRecord } from '../../../../shared/import-readers.js';
import {
  compileMapping,
  detectPreset,
  IMPORT_BATCH_ROWS,
  IMPORT_MAX_ISSUES,
  IMPORT_PRESETS,
  importOptionsSchema,
  suggestMapping,
  type ImportDataset,
  type ImportMapping,
  type ImportOptionsInput,
  type ImportStatus,
  type MappedRow,
  type RowIssue,
} from '../../../../shared/imports.js';
import { maybeOne } from '../../db/pool.js';
import { createJob, discard, finishUpload, loadJobRecord, settled, stageBatch, startCommit, type Actor } from './engine.js';
import { fileSource } from './file-source.js';

export interface FileImportRequest {
  dataset: ImportDataset;
  /** Path of the file (.csv, .xlsx, .geojson, .json, .ndjson, .kml – or one of these in a .zip or .gz). */
  file: string;
  /** A preset id (e.g. osm-hot, ourairports); found automatically when the columns match one. */
  preset?: string;
  /** A column mapping to use instead of a preset or the suggested one. */
  mapping?: ImportMapping;
  /** The file inside a .zip to read (default: the largest readable one). */
  entry?: string;
  /** Worksheet of an Excel workbook (0 = the first). */
  sheet?: number;
  options?: ImportOptionsInput;
  actor: Actor;
  /** Check only: compare with the database and report, then discard (nothing is changed). */
  checkOnly?: boolean;
  log?: (message: string) => void;
}

export interface FileImportResult {
  jobId: number;
  status: ImportStatus;
  preset: string | null;
  rowsRead: number;
  rowsFiltered: number;
  rowsStaged: number;
  rowsRejected: number;
  analysis: { total: number; newRows: number; existing: number; duplicates: number; unplaced: number; locked: number } | null;
  inserted: number;
  updated: number;
  skipped: number;
  readMs: number;
  mergeMs: number | null;
  message: string | null;
  issues: RowIssue[];
  /** Photos given by address (destinations): downloaded and stored, or not. */
  photos: { queued: number; stored: number; failed: number } | null;
}

interface JobRow {
  status: ImportStatus;
  rows_read: number;
  rows_filtered: number;
  rows_staged: number;
  rows_rejected: number;
  inserted: number;
  updated: number;
  skipped: number;
  merge_ms: number | null;
  message: string | null;
  stats: { analysis?: FileImportResult['analysis']; photos?: FileImportResult['photos'] };
  errors: RowIssue[];
}

const jobRow = async (id: number) =>
  (await maybeOne<JobRow>(
    `SELECT status, rows_read, rows_filtered, rows_staged, rows_rejected, inserted, updated, skipped, merge_ms, message, stats, errors
       FROM import_jobs WHERE id = $1`,
    [id],
  ))!;

const STAGE_CONCURRENCY = 3;

export async function importFile(req: FileImportRequest): Promise<FileImportResult> {
  const log = req.log ?? (() => undefined);
  const src = await fileSource(req.file);
  try {
    const layout = await inspectLayout(src);
    let plan: ReadPlan | null = layout.plan;
    if (req.entry) {
      const entry = layout.entries.find((e) => e.name === req.entry || e.name.endsWith(`/${req.entry}`));
      if (!entry) throw new Error(`${src.name} has no readable file called ${req.entry}.`);
      plan = { format: formatFromName(entry.name) ?? 'csv', entry: entry.name };
    }
    if (req.sheet !== undefined && plan?.format === 'xlsx') plan = { ...plan, sheet: req.sheet };
    if (!plan) throw new Error(`Cannot tell what kind of data ${src.name} holds – use .csv, .xlsx, .geojson, .json, .ndjson or .kml.`);

    // The columns, from the first records.
    const sample: SourceRecord[] = [];
    for await (const batch of readRecords(src, plan, 200)) sample.push(...batch.records);
    const columns = columnsOf(sample);
    const preset = req.preset ? IMPORT_PRESETS.find((p) => p.id === req.preset) : req.mapping ? undefined : detectPreset(req.dataset, columns);
    if (req.preset && !preset) throw new Error(`Unknown preset “${req.preset}” – known: ${IMPORT_PRESETS.map((p) => p.id).join(', ')}.`);
    if (preset && !preset.datasets.includes(req.dataset)) throw new Error(`The ${preset.id} preset does not fill ${req.dataset}.`);
    const mapping = req.mapping ?? preset?.mapping(req.dataset) ?? suggestMapping(req.dataset, columns, sample);
    const options = importOptionsSchema.parse({ ...(preset ? { source: preset.source } : {}), ...req.options });
    log(`  ${src.name}: ${plan.format}${plan.entry ? ` (${plan.entry})` : ''}, ${(src.size / 1048576).toFixed(1)} MB${preset ? ` – ${preset.label}` : ''}`);

    const jobId = await createJob({ dataset: req.dataset, fileName: src.name, fileBytes: src.size, format: plan.format, mapping, options }, req.actor.id);
    const job = await loadJobRecord(jobId);
    const check = compileMapping(req.dataset, mapping);

    // Read, check and stage – up to three batches are written while the next ones are read.
    const started = Date.now();
    let rowNo = 0;
    let staged = 0;
    let issueBudget = IMPORT_MAX_ISSUES;
    // Set by a batch that failed (in a callback, so declared with its full type for the checks after an await).
    let failure = null as Error | null;
    const inflight = new Set<Promise<void>>();
    let batch = { rows: [] as [number, MappedRow][], read: 0, filtered: 0, rejected: 0, issues: [] as RowIssue[] };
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
      batch = { rows: [], read: 0, filtered: 0, rejected: 0, issues: [] };
      const work: Promise<void> = stageBatch({ ...job, rows_staged: staged }, body)
        .then((r) => void (staged += r.staged))
        .catch((err: unknown) => void (failure ??= err instanceof Error ? err : new Error('A batch of rows could not be staged.')))
        .finally(() => inflight.delete(work));
      inflight.add(work);
      if (inflight.size >= STAGE_CONCURRENCY) await Promise.race(inflight);
      if (failure) throw failure;
    };

    let lastLog = Date.now();
    try {
      for await (const { records, bytesRead } of readRecords(src, plan)) {
        for (const record of records) {
          rowNo++;
          batch.read++;
          const out = check(record, rowNo);
          if (out.kind === 'ok') {
            batch.rows.push([rowNo, out.row]);
            if (out.warnings.length) note(out.warnings);
          } else if (out.kind === 'rejected') {
            batch.rejected++;
            note(out.issues);
          } else batch.filtered++;
          if (batch.rows.length >= IMPORT_BATCH_ROWS) await flush();
        }
        if (Date.now() - lastLog > 2000) {
          lastLog = Date.now();
          const secs = (Date.now() - started) / 1000;
          log(`    read ${rowNo.toLocaleString('en-PH')} rows (${Math.round(rowNo / secs).toLocaleString('en-PH')}/s, ${Math.round((100 * bytesRead) / src.size)}%)`);
        }
      }
      await flush();
      await Promise.all(inflight);
      if (failure) throw failure;
    } catch (err) {
      await Promise.allSettled(inflight);
      await discard(await loadJobRecord(jobId)).catch(() => undefined);
      throw err;
    }
    const readMs = Date.now() - started;
    log(`    read ${rowNo.toLocaleString('en-PH')} rows in ${(readMs / 1000).toFixed(1)} s – ${staged.toLocaleString('en-PH')} staged; checking against the database…`);

    await finishUpload(await loadJobRecord(jobId), req.actor, readMs);
    await settled(jobId);
    let row = await jobRow(jobId);
    if (row.status === 'ready' && req.checkOnly) {
      await discard(await loadJobRecord(jobId));
      row = { ...(await jobRow(jobId)), status: 'ready' };
    } else if (row.status === 'ready') {
      await startCommit(await loadJobRecord(jobId), req.actor);
      await settled(jobId);
      row = await jobRow(jobId);
    }
    return {
      jobId,
      status: row.status,
      preset: preset?.id ?? null,
      rowsRead: row.rows_read,
      rowsFiltered: row.rows_filtered,
      rowsStaged: row.rows_staged,
      rowsRejected: row.rows_rejected,
      analysis: row.stats?.analysis ?? null,
      inserted: row.inserted,
      updated: row.updated,
      skipped: row.skipped,
      readMs,
      mergeMs: row.merge_ms,
      message: row.message,
      issues: row.errors ?? [],
      photos: row.stats?.photos ?? null,
    };
  } finally {
    await src.close();
  }
}
