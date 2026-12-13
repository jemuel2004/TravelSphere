/**
 * Bulk import (Admin Panel → Import data). The browser reads and checks the file in a background thread, then:
 *
 *   POST   /api/imports                create the import (dataset, file details, column mapping, options)
 *   POST   /api/imports/:id/rows       a batch of checked rows (gzip-compressed JSON is welcome)
 *   POST   /api/imports/:id/finish     every row is sent – the server compares them with what is stored
 *   GET    /api/imports/:id            status and counts (polled while the server works)
 *   POST   /api/imports/:id/commit     import the checked rows (one transaction)
 *   DELETE /api/imports/:id            discard an import that was not committed
 *   POST   /api/imports/:id/undo       remove the records a completed import created (administrators)
 *   GET    /api/imports/:id/issues.csv the rows that were rejected and the values that were left out
 *   GET    /api/imports                the latest imports
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { IMPORT_DATASET_INFO, importCreateSchema, importFinishSchema, type ImportDataset } from '../../../shared/imports.js';
import { can, type Permission } from '../../../shared/permissions.js';
import { idParam } from '../../../shared/schemas.js';
import type { ImportJobDTO } from '../../../shared/types.js';
import { maybeOne, query } from '../db/pool.js';
import { importLimiter } from '../middleware/rate-limit.js';
import { createJob, discard, finishUpload, loadJobRecord, stageBatch, startCommit, undo, type ImportJobRecord } from '../services/imports/engine.js';
import { toCsv } from '../utils/csv.js';
import { currentUser, forbidden, notFound, requirePermission } from '../utils/http.js';

export const importsRouter = Router();

/** The permission that lets a role import each dataset. */
export const IMPORT_PERMISSION: Record<ImportDataset, Permission> = {
  destinations: 'destinations.edit',
  facilities: 'facilities.edit',
  places: 'places.edit',
  events: 'events.edit',
};

const JOB_COLUMNS = `j.id, j.dataset, j.file_name AS "fileName", j.file_bytes AS "fileBytes", j.file_format AS format, j.status,
  j.phase, j.progress, j.rows_read AS "rowsRead", j.rows_filtered AS "rowsFiltered", j.rows_staged AS "rowsStaged",
  j.rows_rejected AS "rowsRejected", j.matched, j.inserted, j.updated, j.skipped, j.removed, j.stats, j.message,
  j.read_ms AS "readMs", j.merge_ms AS "mergeMs", j.options, j.created_at AS "createdAt", j.committed_at AS "committedAt",
  j.finished_at AS "finishedAt", j.undone_at AS "undoneAt",
  CASE WHEN u.id IS NULL THEN NULL ELSE json_build_object('id', u.id, 'fullName', u.full_name) END AS "createdBy"`;

async function loadJob(id: number, withDetails = false): Promise<ImportJobDTO> {
  const job = await maybeOne<ImportJobDTO>(
    `SELECT ${JOB_COLUMNS}${withDetails ? ', j.mapping, j.errors AS issues' : ''}
       FROM import_jobs j LEFT JOIN users u ON u.id = j.created_by WHERE j.id = $1`,
    [id],
  );
  if (!job) throw notFound('Import');
  return job;
}

/** The job, if the signed-in user may work on it: they started it (or are an administrator) and may import its dataset. */
async function ownJob(req: Request): Promise<ImportJobRecord> {
  const user = currentUser(req);
  const job = await loadJobRecord(idParam.parse(req.params.id));
  if (!can(user.role, IMPORT_PERMISSION[job.dataset])) throw forbidden('Your role cannot import this kind of data.');
  if (job.created_by !== user.id && user.role !== 'admin') throw forbidden('Only the person who started this import (or an administrator) can continue it.');
  return job;
}

const actorOf = (req: Request) => {
  const user = currentUser(req);
  return { id: user.id, role: user.role };
};

importsRouter.get('/', requirePermission('panel.access'), async (_req, res) => {
  const items = await query<ImportJobDTO>(`SELECT ${JOB_COLUMNS} FROM import_jobs j LEFT JOIN users u ON u.id = j.created_by ORDER BY j.id DESC LIMIT 50`);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ items });
});

importsRouter.post('/', requirePermission('panel.access'), async (req, res) => {
  const user = currentUser(req);
  const input = importCreateSchema.parse(req.body);
  if (!can(user.role, IMPORT_PERMISSION[input.dataset])) throw forbidden(`Your role cannot import ${IMPORT_DATASET_INFO[input.dataset].many}.`);
  // Publishing on import is for administrators; others import drafts.
  const options = { ...input.options, publish: input.options.publish && can(user.role, 'content.publish') };
  const id = await createJob({ ...input, options }, user.id);
  res.status(201).json({ job: await loadJob(id) });
});

importsRouter.get('/:id', requirePermission('panel.access'), async (req, res) => {
  const id = idParam.parse(req.params.id);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ job: await loadJob(id, true) });
});

importsRouter.post('/:id/rows', importLimiter, async (req, res) => {
  const job = await ownJob(req);
  res.json(await stageBatch(job, req.body));
});

importsRouter.post('/:id/finish', async (req, res) => {
  const job = await ownJob(req);
  const { readMs } = importFinishSchema.parse(req.body);
  await finishUpload(job, actorOf(req), readMs);
  res.json({ job: await loadJob(job.id) });
});

importsRouter.post('/:id/commit', async (req, res) => {
  const job = await ownJob(req);
  await startCommit(job, actorOf(req));
  res.json({ job: await loadJob(job.id) });
});

importsRouter.delete('/:id', async (req, res) => {
  const job = await ownJob(req);
  await discard(job);
  res.status(204).end();
});

importsRouter.post('/:id/undo', requirePermission('content.delete'), async (req, res) => {
  const job = await ownJob(req);
  const removed = await undo(job, actorOf(req));
  res.json({ removed, job: await loadJob(job.id) });
});

const issueList = z.array(z.object({ row: z.number(), field: z.string(), message: z.string(), level: z.string(), value: z.string().optional() }));

importsRouter.get('/:id/issues.csv', requirePermission('panel.access'), async (req, res) => {
  const id = idParam.parse(req.params.id);
  const row = await maybeOne<{ errors: unknown; file_name: string }>('SELECT errors, file_name FROM import_jobs WHERE id = $1', [id]);
  if (!row) throw notFound('Import');
  const issues = issueList.parse(row.errors).map((i) => ({ ...i, level: i.level === 'error' ? 'Not imported' : 'Value left out' }));
  const csv = toCsv(
    [
      { key: 'row', label: 'Row' },
      { key: 'level', label: 'Result' },
      { key: 'field', label: 'Field' },
      { key: 'message', label: 'Problem' },
      { key: 'value', label: 'Value in the file' },
    ],
    issues,
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="import-${id}-issues.csv"`);
  // A byte-order mark first, so Excel opens the file as UTF-8.
  res.send(`\uFEFF${csv}`);
});
