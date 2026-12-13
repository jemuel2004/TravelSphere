import { randomUUID } from 'node:crypto';
import type { Request, RequestHandler } from 'express';
import multer from 'multer';
import sharp, { type OutputInfo } from 'sharp';
import { PHOTO_MAX_PER_UPLOAD, PHOTO_THUMB_PX } from '../../../shared/constants.js';
import { config } from '../config/env.js';
import { query, type Db } from '../db/pool.js';
import { badRequest, parseJsonField } from '../utils/http.js';
import { deleteFiles, saveFile } from './storage.js';

const ACCEPTED_TYPES = /^image\/(jpeg|png|webp|gif|avif|heic|heif|tiff)$/;

/** Multipart parser for endpoints that accept photos (field "photos") plus a JSON "data" field. */
export const photoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadBytes, files: PHOTO_MAX_PER_UPLOAD, fields: 10, fieldSize: 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ACCEPTED_TYPES.test(file.mimetype)) {
      cb(badRequest('Only photos (JPEG, PNG or WebP) can be uploaded.'));
      return;
    }
    cb(null, true);
  },
}).array('photos', PHOTO_MAX_PER_UPLOAD);

/**
 * A form with one optional picture (field "cover") and its JSON fields in "data" – articles. JSON requests without a
 * picture pass straight through.
 */
export const coverUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadBytes, files: 1, fields: 2, fieldSize: 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ACCEPTED_TYPES.test(file.mimetype)) {
      cb(badRequest('Choose a JPEG, PNG or WebP picture for the cover.'));
      return;
    }
    cb(null, true);
  },
}).single('cover');

/** The JSON fields of a request: the "data" field of a multipart form, or the JSON body itself. */
export function formOrJson(req: Request): unknown {
  return req.is('multipart/form-data') ? parseJsonField((req.body as { data?: unknown } | undefined)?.data) : req.body;
}

/** Runs a rate limiter only for requests that carry files. */
export const forUploads =
  (limiter: RequestHandler): RequestHandler =>
  (req, res, next) =>
    req.is('multipart/form-data') ? limiter(req, res, next) : next();

/** Single data-file upload (GeoJSON) kept in memory, field name "file". */
export const dataFileUpload = (maxMb: number) =>
  multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxMb * 1024 * 1024, files: 1, fields: 5, fieldSize: 64 * 1024 },
  }).single('file');

export interface StoredImage {
  fileKey: string;
  thumbKey: string;
  width: number;
  height: number;
  bytes: number;
}

/** SQL fragment producing a PhotoDTO JSON object for photo alias `a`. */
export const PHOTO_JSON = (a = 'p') =>
  `json_build_object('id', ${a}.id, 'url', '/uploads/' || ${a}.file_key, 'thumbUrl', '/uploads/' || ${a}.thumb_key,
     'width', ${a}.width, 'height', ${a}.height, 'caption', ${a}.caption, 'credit', ${a}.credit,
     'license', ${a}.license, 'sourceUrl', ${a}.source_url)`;

/** SQL for the cover (first photo) of a destination as JSON, or NULL – destination alias `a`. */
export const COVER_JSON_SQL = (a = 'd') =>
  `(SELECT json_build_object('url', '/uploads/' || ph.file_key, 'thumbUrl', '/uploads/' || ph.thumb_key, 'width', ph.width, 'height', ph.height,
                            'credit', ph.credit)
      FROM photos ph WHERE ph.destination_id = ${a}.id ORDER BY ph.position, ph.id LIMIT 1)`;

/**
 * Decodes the upload (rejecting anything that is not a real image), applies EXIF orientation, strips all
 * metadata (including the GPS position of the photographer) and stores a WebP image plus a thumbnail.
 */
export async function storeImage(buffer: Buffer): Promise<StoredImage> {
  let main: { data: Buffer; info: OutputInfo };
  let thumb: Buffer;
  try {
    const base = sharp(buffer, { failOn: 'error', limitInputPixels: 60_000_000 }).rotate();
    main = await base
      .clone()
      .resize({ width: 1800, height: 1800, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
    thumb = await base
      .clone()
      .resize({ width: PHOTO_THUMB_PX, height: PHOTO_THUMB_PX, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 74 })
      .toBuffer();
  } catch {
    throw badRequest('One of the files is not a readable image. Please upload JPEG, PNG or WebP photos.');
  }
  const id = randomUUID();
  const image: StoredImage = {
    fileKey: `${id}.webp`,
    thumbKey: `${id}-thumb.webp`,
    width: main.info.width,
    height: main.info.height,
    bytes: main.info.size,
  };
  try {
    await saveFile(image.fileKey, main.data);
    await saveFile(image.thumbKey, thumb);
  } catch (err) {
    await deleteFiles([image.fileKey, image.thumbKey]); // no half-stored image
    throw err;
  }
  return image;
}

export async function removeStoredImages(images: { fileKey: string; thumbKey: string }[]): Promise<void> {
  await deleteFiles(images.flatMap((img) => [img.fileKey, img.thumbKey]));
}

/**
 * Stores uploaded files, runs `fn` (normally a DB transaction that inserts the photo rows) and deletes the
 * files again if `fn` fails, so no orphaned images are left behind.
 */
export async function withStoredImages<T>(
  files: Express.Multer.File[] | undefined,
  fn: (images: StoredImage[]) => Promise<T>,
): Promise<T> {
  const images: StoredImage[] = [];
  try {
    for (const file of files ?? []) images.push(await storeImage(file.buffer));
    return await fn(images);
  } catch (err) {
    await removeStoredImages(images);
    throw err;
  }
}

/** Adds photos to the end of a destination's gallery. */
export async function insertPhotos(
  db: Db,
  images: StoredImage[],
  destinationId: number,
  uploadedBy: number,
  meta: { caption?: string | null; credit?: string | null } = {},
): Promise<number[]> {
  const ids: number[] = [];
  const next = await query<{ n: number }>('SELECT coalesce(max(position) + 1, 0)::int AS n FROM photos WHERE destination_id = $1', [destinationId], db);
  let position = next[0]?.n ?? 0;
  for (const img of images) {
    const row = await query<{ id: number }>(
      `INSERT INTO photos (file_key, thumb_key, width, height, bytes, caption, credit, destination_id, position, uploaded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
      [img.fileKey, img.thumbKey, img.width, img.height, img.bytes, meta.caption ?? null, meta.credit ?? null, destinationId, position++, uploadedBy],
      db,
    );
    ids.push(row[0]!.id);
  }
  return ids;
}

/** Image keys of photos attached to a record – read them before deleting the record, remove files after commit. */
export async function photoKeysFor(db: Db, where: string, params: unknown[]): Promise<{ fileKey: string; thumbKey: string }[]> {
  return query<{ fileKey: string; thumbKey: string }>(
    `SELECT file_key AS "fileKey", thumb_key AS "thumbKey" FROM photos WHERE ${where}`,
    params,
    db,
  );
}
