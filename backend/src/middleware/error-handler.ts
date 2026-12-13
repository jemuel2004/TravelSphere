import type { ErrorRequestHandler } from 'express';
import multer from 'multer';
import { ZodError } from 'zod';
import { config } from '../config/env.js';
import { HttpError } from '../utils/http.js';

/** Friendly messages for database constraint violations (never exposes SQL). */
const CONSTRAINT_MESSAGES: Record<string, string> = {
  users_email_key: 'An account with this email already exists.',
  destinations_slug_key: 'A destination with a very similar name already exists – adjust the name.',
  destinations_name_municipality_key: 'This destination is already listed for that city or municipality.',
  facilities_kind_code_key: 'Another facility of this kind already uses this code.',
  destinations_source_key: 'Another destination already comes from this source record.',
  facilities_source_key: 'Another facility already comes from this source record.',
  places_source_key: 'Another place already comes from this source record.',
  events_source_key: 'Another event already comes from this source record.',
  map_layers_name_key: 'A map layer with this name already exists.',
  articles_slug_key: 'A guide with a very similar title already exists – adjust the title.',
  events_slug_key: 'An event with a very similar title already exists – adjust the title.',
  reviews_user_destination_key: 'You have already reviewed this destination – edit your review instead.',
  trip_stops_position_key: 'Two stops ended up in the same place in the trip – please try again.',
};

interface PgError {
  code?: string;
  constraint?: string;
}

function fieldsFromZod(err: ZodError): Record<string, string[]> {
  const fields: Record<string, string[]> = {};
  for (const issue of err.issues) {
    const key = issue.path.length ? issue.path.join('.') : '_form';
    (fields[key] ??= []).push(issue.message);
  }
  return fields;
}

/** Turns any error into a JSON response without exposing SQL, stack traces or file paths. */
export const errorHandler: ErrorRequestHandler = (err: unknown, req, res, _next) => {
  const send = (status: number, message: string, code?: string, fields?: Record<string, string[]>) => {
    if (res.headersSent) return;
    res.status(status).json({ error: { message, code, fields, requestId: req.requestId } });
  };

  if (err instanceof ZodError) return send(400, 'Please check the highlighted fields.', 'VALIDATION', fieldsFromZod(err));
  if (err instanceof HttpError) return send(err.status, err.message, err.code, err.fields);
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') return send(413, `Each file must be smaller than ${config.maxUploadMb} MB.`, err.code);
    if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE')
      return send(400, 'Too many files were uploaded at once.', err.code);
    return send(400, 'The upload could not be processed.', err.code);
  }

  const bodyErr = err as { type?: string; status?: number };
  if (bodyErr.type === 'entity.too.large') return send(413, 'The request is too large.', 'TOO_LARGE');
  if (bodyErr.type === 'entity.parse.failed') return send(400, 'The request body is not valid JSON.', 'BAD_JSON');
  // Client errors raised by Express itself (e.g. a missing photo under /uploads).
  if (typeof bodyErr.status === 'number' && bodyErr.status >= 400 && bodyErr.status < 500) {
    return bodyErr.status === 404 ? send(404, 'Not found.', 'NOT_FOUND') : send(bodyErr.status, 'The request could not be processed.', 'BAD_REQUEST');
  }

  const pgErr = err as PgError;
  if (typeof pgErr.code === 'string' && /^[0-9A-Z]{5}$/.test(pgErr.code)) {
    const known = pgErr.constraint ? CONSTRAINT_MESSAGES[pgErr.constraint] : undefined;
    switch (pgErr.code) {
      case '23505':
        return send(409, known ?? 'This record already exists.', 'DUPLICATE');
      case '23503': // foreign_key_violation
      case '23001': // restrict_violation (ON DELETE RESTRICT)
        return send(409, known ?? 'This item is linked to other records and cannot be changed that way.', 'IN_USE');
      case '23514':
      case '23502':
      case '22P02':
      case '22003':
      case '22007':
      case '22008':
        return send(400, known ?? 'Some values are not valid.', 'INVALID_VALUE');
      case '57014':
        return send(503, 'The request took too long. Try narrowing your filters.', 'TIMEOUT');
      case '40001':
      case '40P01':
        return send(503, 'The server is busy. Please retry.', 'RETRY');
      default:
        break;
    }
  }

  console.error(`[${req.requestId}] ${req.method} ${req.originalUrl}`, err);
  send(500, 'Something went wrong on our side. Please try again.', 'INTERNAL');
};
