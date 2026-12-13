import type { ReadPlan } from '@shared/import-readers';
import type { ImportDataset, ImportMapping } from '@shared/imports';
import { buildUrl } from '@/services/api';
import type { FromWorker, Inspection, ScanResult, UploadProgress } from './protocol';

export interface UploadResult {
  progress: UploadProgress;
  readMs: number;
}

export class UploadFailed extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

/** The page's handle on the import worker: one inspection or upload at a time. */
export class ImportWorkerClient {
  private readonly worker = new Worker(new URL('./import.worker.ts', import.meta.url), { type: 'module', name: 'travelsphere-import' });
  private listener: ((message: FromWorker) => void) | null = null;

  constructor() {
    this.worker.onmessage = (event: MessageEvent<FromWorker>) => this.listener?.(event.data);
    this.worker.onerror = (event) => {
      event.preventDefault();
      this.listener?.({ type: 'error', message: event.message || 'The file reader stopped unexpectedly.' });
    };
  }

  inspect(file: File, plan?: ReadPlan | null): Promise<Inspection> {
    return new Promise((resolve, reject) => {
      this.listener = (m) => {
        if (m.type === 'inspected') resolve(m.inspection);
        else if (m.type === 'error') reject(new Error(m.message));
      };
      this.worker.postMessage({ type: 'inspect', file, plan });
    });
  }

  /** Reads on until enough rows pass the mapping's rules; null when cancelled. */
  scan(args: { file: File; plan: ReadPlan; dataset: ImportDataset; mapping: ImportMapping }): Promise<ScanResult | null> {
    return new Promise((resolve, reject) => {
      this.listener = (m) => {
        if (m.type === 'scanned') resolve(m.result);
        else if (m.type === 'cancelled') resolve(null);
        else if (m.type === 'error') reject(new Error(m.message));
      };
      this.worker.postMessage({ type: 'scan', ...args });
    });
  }

  /** Reads and sends the whole file to an import; null when it was cancelled. */
  upload(
    args: { file: File; plan: ReadPlan; dataset: ImportDataset; mapping: ImportMapping; jobId: number },
    onProgress: (progress: UploadProgress) => void,
  ): Promise<UploadResult | null> {
    // The worker needs an absolute address; the session cookie goes along to an API on another origin.
    const url = new URL(buildUrl(`/api/imports/${args.jobId}/rows`), window.location.href);
    const credentials: RequestCredentials = url.origin === window.location.origin ? 'same-origin' : 'include';
    return new Promise((resolve, reject) => {
      this.listener = (m) => {
        if (m.type === 'progress') onProgress(m.progress);
        else if (m.type === 'uploaded') resolve({ progress: m.progress, readMs: m.readMs });
        else if (m.type === 'cancelled') resolve(null);
        else if (m.type === 'error') reject(new UploadFailed(m.message, m.status));
      };
      this.worker.postMessage({ type: 'upload', file: args.file, plan: args.plan, dataset: args.dataset, mapping: args.mapping, url: url.href, credentials });
    });
  }

  cancel(): void {
    this.worker.postMessage({ type: 'cancel' });
  }

  terminate(): void {
    this.listener = null;
    this.worker.terminate();
  }
}
