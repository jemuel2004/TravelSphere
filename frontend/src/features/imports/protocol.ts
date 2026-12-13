/**
 * Messages between the Import data page and its Web Worker (import.worker.ts). The worker reads the file – which may
 * be hundreds of megabytes – so the page never freezes: it inspects a sample, then reads, checks, compresses and
 * sends every row while the page shows the progress.
 */
import type { ReadPlan, SourceLayout, SourceRecord } from '@shared/import-readers';
import type { ImportDataset, ImportMapping } from '@shared/imports';

export type ToWorker =
  /** Work out what the file holds and read a sample. With a plan: sample that zip entry or worksheet instead. */
  | { type: 'inspect'; file: File; plan?: ReadPlan | null }
  /** Read the whole file and send the checked rows to the import's batch address. */
  | { type: 'upload'; file: File; plan: ReadPlan; dataset: ImportDataset; mapping: ImportMapping; url: string; credentials: RequestCredentials }
  /** Read on until SAMPLE_ROWS rows pass the mapping's rules (filters and skipped values) – for a better sample. */
  | { type: 'scan'; file: File; plan: ReadPlan; dataset: ImportDataset; mapping: ImportMapping }
  | { type: 'cancel' };

export interface ScanResult {
  /** Rows that pass the rules, with their row numbers in the file. */
  records: SourceRecord[];
  rowNumbers: number[];
  /** Rows read to find them, and whether that was the whole file. */
  rowsScanned: number;
  complete: boolean;
}

export interface Inspection {
  layout: SourceLayout;
  plan: ReadPlan | null;
  /** The first rows of the file (at most SAMPLE_ROWS). */
  records: SourceRecord[];
  columns: string[];
  /** Rows in the whole file, estimated from the bytes the sample took (exact when `complete`). */
  estimatedRows: number | null;
  /** The sample is the whole file. */
  complete: boolean;
  /** How long the sample took to read (ms). */
  sampleMs: number;
  /** Row numbers of the sample's records when they are not simply the first rows (after a scan). */
  rowNumbers?: number[];
  /** The sample holds the rows that pass the rules, found by reading this many rows (see ScanResult). */
  scanned?: { rows: number; complete: boolean };
}

export interface UploadProgress {
  /** Rows of the file read so far. */
  rowsRead: number;
  /** Rows the server accepted and staged. */
  rowsStaged: number;
  /** Rows that cannot be imported (checked in the browser or on the server). */
  rowsRejected: number;
  /** Rows left out by a filter or an option set to "skip". */
  rowsFiltered: number;
  /** Bytes of the file read so far, and the total – for the progress bar. */
  bytesRead: number;
  bytesTotal: number;
  /** Compressed bytes sent to the server. */
  bytesSent: number;
  /** Batches sent, and those still on their way. */
  batches: number;
  inFlight: number;
  elapsedMs: number;
}

export type FromWorker =
  | { type: 'inspected'; inspection: Inspection }
  | { type: 'scanned'; result: ScanResult }
  | { type: 'progress'; progress: UploadProgress }
  | { type: 'uploaded'; progress: UploadProgress; readMs: number }
  | { type: 'cancelled' }
  | { type: 'error'; message: string; status?: number };

/** Rows read for the preview and the column choices. */
export const SAMPLE_ROWS = 2_000;
