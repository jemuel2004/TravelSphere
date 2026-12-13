/**
 * Streaming readers for import files – CSV/TSV, Excel (.xlsx), GeoJSON/JSON, line-delimited JSON and KML, also inside
 * .zip, .kmz and .gz files.
 *
 * Files are never loaded whole: bytes stream through native decompression (DecompressionStream) and text decoding,
 * and each reader hands out records in batches as it finds them. A 350 MB GeoJSON uses the same memory as a 3 MB one.
 * The same code runs in the browser (a Web Worker reading a File) and in Node (`npm run db:import`), through ByteSource.
 *
 * Every record is a flat object of column → value. Features with a geometry also get "@latitude" and "@longitude":
 * the point itself, or a representative point (the centroid of the largest ring) for lines and polygons.
 */
import type { ImportFormat } from './imports.js';

/** Random access to the bytes of a file – a browser File or a file on disk. */
export interface ByteSource {
  readonly name: string;
  readonly size: number;
  /** Bytes [start, end). */
  read(start: number, end: number): Promise<Uint8Array>;
  /** A stream of the bytes [start, end). */
  stream(start: number, end: number): ReadableStream<Uint8Array>;
}

export type SourceRecord = Record<string, unknown>;

export interface RecordBatch {
  records: SourceRecord[];
  /** Bytes of the source file read so far (compressed bytes for .zip and .gz) – for progress. */
  bytesRead: number;
  /**
   * Characters of (decompressed) text the reader has used for the records so far – exact, unlike bytesRead, which
   * runs ahead of the reader as the bytes stream in. Estimates the rows in a file. Not for Excel workbooks.
   */
  textRead?: number;
}

/** What to read: the format, and where in a container the data is. */
export interface ReadPlan {
  format: ImportFormat;
  /** Entry of a .zip / .kmz file. */
  entry?: string | null;
  /** The whole file is gzip-compressed. */
  gzip?: boolean;
  /** Worksheet of an Excel workbook (0 = the first). */
  sheet?: number;
  /** Text encoding: utf-8 (default) or windows-1252 for older spreadsheets. */
  encoding?: string;
}

export interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  /** Offset of the local file header. */
  offset: number;
}

const GEO_EXT = /\.(geojson|json)$/i;
const DATA_EXT = /\.(csv|tsv|txt|tab|geojson|json|ndjson|jsonl|geojsonl|geojsons|kml|xlsx)$/i;

// ── Byte streams ─────────────────────────────────────────────────────────────
async function* iterate<T>(stream: ReadableStream<T>): AsyncGenerator<T> {
  const reader = stream.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    reader.releaseLock();
  }
}

/** Counts the bytes that pass, for progress through the source file. */
function counter(onBytes: (n: number) => void): TransformStream<Uint8Array, Uint8Array> {
  return new TransformStream({
    transform(chunk, controller) {
      onBytes(chunk.byteLength);
      controller.enqueue(chunk);
    },
  });
}

/**
 * Counts decompressed bytes as their share of the compressed size. Decompressors may take in all of their input long
 * before its output is read, so counting the input would show the file as read almost at once.
 */
function inflatedCounter(onBytes: (n: number) => void, compressed: number, inflated: number): TransformStream<Uint8Array, Uint8Array> {
  const ratio = inflated > 0 ? compressed / inflated : 0;
  let out = 0;
  let reported = 0;
  return counter((n) => {
    out += n;
    const now = Math.min(compressed, Math.floor(out * ratio));
    if (now > reported) {
      onBytes(now - reported);
      reported = now;
    }
  });
}

const inflate = (format: 'gzip' | 'deflate-raw') => new DecompressionStream(format) as unknown as TransformStream<Uint8Array, Uint8Array>;

/** Ends of a 32-bit little-endian value. */
const u16 = (b: Uint8Array, o: number) => b[o]! | (b[o + 1]! << 8);
const u32 = (b: Uint8Array, o: number) => (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;
const u64 = (b: Uint8Array, o: number) => u32(b, o) + u32(b, o + 4) * 2 ** 32;

/** The entries of a .zip file, from its central directory (ZIP64 included). */
export async function listZip(src: ByteSource): Promise<ZipEntry[]> {
  const tailSize = Math.min(src.size, 65_557);
  const tail = await src.read(src.size - tailSize, src.size);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (u32(tail, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('This is not a readable ZIP file.');
  let count = u16(tail, eocd + 10);
  let dirSize = u32(tail, eocd + 12);
  let dirOffset = u32(tail, eocd + 16);
  // ZIP64: the real values are in the ZIP64 end-of-central-directory record.
  if (dirOffset === 0xffffffff || count === 0xffff) {
    const locator = eocd - 20;
    if (locator >= 0 && u32(tail, locator) === 0x07064b50) {
      const recordOffset = u64(tail, locator + 8);
      const record = await src.read(recordOffset, recordOffset + 56);
      count = u64(record, 32);
      dirSize = u64(record, 40);
      dirOffset = u64(record, 48);
    }
  }
  const dir = await src.read(dirOffset, dirOffset + dirSize);
  const decoder = new TextDecoder();
  const entries: ZipEntry[] = [];
  for (let p = 0, i = 0; i < count && p + 46 <= dir.length; i++) {
    if (u32(dir, p) !== 0x02014b50) break;
    const method = u16(dir, p + 10);
    let compressedSize = u32(dir, p + 20);
    let size = u32(dir, p + 24);
    const nameLen = u16(dir, p + 28);
    const extraLen = u16(dir, p + 30);
    const commentLen = u16(dir, p + 32);
    let offset = u32(dir, p + 42);
    const name = decoder.decode(dir.subarray(p + 46, p + 46 + nameLen));
    // ZIP64 extra field: the 64-bit values replace those that are 0xFFFFFFFF, in this order.
    for (let e = p + 46 + nameLen; e + 4 <= p + 46 + nameLen + extraLen; ) {
      const id = u16(dir, e);
      const len = u16(dir, e + 2);
      if (id === 0x0001) {
        let q = e + 4;
        if (size === 0xffffffff) {
          size = u64(dir, q);
          q += 8;
        }
        if (compressedSize === 0xffffffff) {
          compressedSize = u64(dir, q);
          q += 8;
        }
        if (offset === 0xffffffff) offset = u64(dir, q);
      }
      e += 4 + len;
    }
    if (!name.endsWith('/')) entries.push({ name, method, compressedSize, size, offset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/** The (decompressed) bytes of one zip entry, as a stream. */
async function zipEntryStream(src: ByteSource, entry: ZipEntry, onBytes?: (n: number) => void): Promise<ReadableStream<Uint8Array>> {
  const header = await src.read(entry.offset, entry.offset + 30);
  if (u32(header, 0) !== 0x04034b50) throw new Error(`The ZIP entry ${entry.name} is damaged.`);
  const start = entry.offset + 30 + u16(header, 26) + u16(header, 28);
  const stream = src.stream(start, start + entry.compressedSize);
  if (entry.method === 0) return onBytes ? stream.pipeThrough(counter(onBytes)) : stream;
  if (entry.method === 8) {
    const out = stream.pipeThrough(inflate('deflate-raw'));
    return onBytes ? out.pipeThrough(inflatedCounter(onBytes, entry.compressedSize, entry.size)) : out;
  }
  throw new Error(`The ZIP entry ${entry.name} uses a compression method that is not supported (only "deflate").`);
}

async function readZipEntry(src: ByteSource, entry: ZipEntry): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of iterate(await zipEntryStream(src, entry))) {
    parts.push(chunk);
    total += chunk.byteLength;
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
}

/** The data bytes of the plan (the file, a decompressed .gz, or a zip entry), with progress in source bytes. */
async function dataStream(src: ByteSource, plan: ReadPlan, onBytes: (n: number) => void): Promise<ReadableStream<Uint8Array>> {
  if (plan.entry) {
    const entry = (await listZip(src)).find((e) => e.name === plan.entry);
    if (!entry) throw new Error(`The ZIP file has no entry “${plan.entry}”.`);
    return zipEntryStream(src, entry, onBytes);
  }
  if (!plan.gzip) return src.stream(0, src.size).pipeThrough(counter(onBytes));
  // The uncompressed size closes a gzip file (modulo 4 GiB): trusted when it is plausible.
  const isize = src.size >= 18 ? u32(await src.read(src.size - 4, src.size), 0) : 0;
  if (isize > src.size) return src.stream(0, src.size).pipeThrough(inflate('gzip')).pipeThrough(inflatedCounter(onBytes, src.size, isize));
  return src.stream(0, src.size).pipeThrough(counter(onBytes)).pipeThrough(inflate('gzip'));
}

/** Counts the characters handed to a reader (before it reads them, so a batch it yields includes them). */
async function* countText(chunks: AsyncIterable<string>, onChars: (n: number) => void): AsyncGenerator<string> {
  for await (const chunk of chunks) {
    onChars(chunk.length);
    yield chunk;
  }
}

/** The uncompressed size of what a plan reads, when it is known: the file, a zip entry, or a gzip file's own record. */
export async function dataSize(src: ByteSource, plan: ReadPlan, entries: readonly ZipEntry[] = []): Promise<number | null> {
  if (plan.format === 'xlsx') return null;
  if (plan.entry) return entries.find((e) => e.name === plan.entry)?.size ?? null;
  if (!plan.gzip) return src.size;
  // The last four bytes of a gzip file hold its uncompressed size (modulo 4 GiB) – trusted when it is plausible.
  const isize = src.size >= 18 ? u32(await src.read(src.size - 4, src.size), 0) : 0;
  return isize > src.size ? isize : null;
}

async function* decodeText(bytes: ReadableStream<Uint8Array>, encoding = 'utf-8'): AsyncGenerator<string> {
  const decoder = new TextDecoder(encoding);
  for await (const chunk of iterate(bytes)) {
    const text = decoder.decode(chunk, { stream: true });
    if (text) yield text;
  }
  const rest = decoder.decode();
  if (rest) yield rest;
}

/** UTF-8 unless the start of the data is not valid UTF-8 (then the Windows encoding older Excel versions save). */
export function sniffEncoding(head: Uint8Array): string {
  if (head[0] === 0xff && head[1] === 0xfe) return 'utf-16le';
  if (head[0] === 0xfe && head[1] === 0xff) return 'utf-16be';
  try {
    // A multi-byte character cut at the end of the sample is not an error.
    new TextDecoder('utf-8', { fatal: true }).decode(head.subarray(0, Math.max(0, head.length - 4)));
    return 'utf-8';
  } catch {
    return 'windows-1252';
  }
}

// ── Format detection ─────────────────────────────────────────────────────────
export interface SourceLayout {
  /** The data inside a container: a zip entry, or the whole (possibly gzipped) file. */
  container: 'file' | 'gzip' | 'zip' | 'xlsx';
  /** Readable entries of a .zip (largest first). */
  entries: ZipEntry[];
  plan: ReadPlan | null;
  /** Worksheets of an Excel workbook. */
  sheets: string[];
}

export function formatFromName(name: string, head = ''): ImportFormat | null {
  const n = name.toLowerCase().replace(/\.gz$/, '');
  if (/\.(csv|tsv|txt|tab)$/.test(n)) return 'csv';
  if (/\.xlsx$/.test(n)) return 'xlsx';
  if (/\.kml$/.test(n)) return 'kml';
  if (/\.(ndjson|jsonl|geojsonl|geojsons)$/.test(n)) return 'ndjson';
  if (GEO_EXT.test(n)) {
    const start = head.replace(/^\uFEFF/, '').trimStart();
    // One JSON object per line, each a feature or record.
    if (/^\{[^\n]*\}\s*\n\s*\{/.test(start)) return 'ndjson';
    return /"Feature(Collection)?"/.test(start.slice(0, 4096)) || n.endsWith('.geojson') ? 'geojson' : 'json';
  }
  if (head.trimStart().startsWith('<?xml') || head.includes('<kml')) return 'kml';
  return null;
}

/** Works out what is in a file: the container and the readable data in it. */
export async function inspectLayout(src: ByteSource): Promise<SourceLayout> {
  const lower = src.name.toLowerCase();
  const head = await src.read(0, Math.min(src.size, 4));
  const isZip = head.length >= 4 && u32(head, 0) === 0x04034b50;
  if (isZip) {
    const entries = await listZip(src);
    if (entries.some((e) => e.name === 'xl/workbook.xml')) {
      return { container: 'xlsx', entries, plan: { format: 'xlsx', sheet: 0 }, sheets: await xlsxSheetNames(src, entries) };
    }
    const readable = entries
      .filter((e) => DATA_EXT.test(e.name) && !/(^|\/)(__MACOSX|\.)/.test(e.name) && !/metadata\.json$|config\.ya?ml$/i.test(e.name))
      .sort((a, b) => b.size - a.size);
    const first = readable[0];
    return {
      container: 'zip',
      entries: readable,
      plan: first ? { format: formatFromName(first.name) ?? 'csv', entry: first.name } : null,
      sheets: [],
    };
  }
  const gzip = head.length >= 2 && head[0] === 0x1f && head[1] === 0x8b;
  const sample = gzip ? '' : new TextDecoder().decode(await src.read(0, Math.min(src.size, 4096)));
  const format = formatFromName(lower, sample);
  return { container: gzip ? 'gzip' : 'file', entries: [], plan: format ? { format, gzip } : null, sheets: [] };
}

// ── Records ──────────────────────────────────────────────────────────────────
/**
 * Reads the records of a file in batches. `stopAfter` ends early (for previews). The format readers are chosen by
 * the plan; progress is reported in source bytes through RecordBatch.bytesRead.
 */
export async function* readRecords(src: ByteSource, plan: ReadPlan, stopAfter = Infinity): AsyncGenerator<RecordBatch> {
  let bytesRead = 0;
  let produced = 0;
  if (plan.format === 'xlsx') {
    for await (const records of xlsxRecords(src, plan.sheet ?? 0, (n) => (bytesRead += n))) {
      produced += records.length;
      yield { records, bytesRead };
      if (produced >= stopAfter) return;
    }
    return;
  }
  const bytes = await dataStream(src, plan, (n) => (bytesRead += n));
  let encoding = plan.encoding;
  let stream = bytes;
  if (!encoding) {
    // Peek at the first chunk to choose the encoding, then put it back in front.
    const reader = bytes.getReader();
    const first = await reader.read();
    encoding = first.value ? sniffEncoding(first.value) : 'utf-8';
    stream = new ReadableStream<Uint8Array>({
      start(controller) {
        if (first.value) controller.enqueue(first.value);
        if (first.done) controller.close();
      },
      async pull(controller) {
        const next = await reader.read();
        if (next.done) controller.close();
        else controller.enqueue(next.value);
      },
      cancel: (reason) => reader.cancel(reason),
    });
  }
  let textRead = 0;
  const text = countText(decodeText(stream, encoding), (n) => (textRead += n));
  const reader =
    plan.format === 'csv' ? csvRecords(text) : plan.format === 'kml' ? kmlRecords(text) : plan.format === 'ndjson' ? ndjsonRecords(text) : jsonRecords(text);
  try {
    for await (const records of reader) {
      if (!records.length) continue;
      produced += records.length;
      yield { records, bytesRead, textRead };
      if (produced >= stopAfter) return;
    }
  } finally {
    await stream.cancel().catch(() => undefined);
  }
}

/** The columns of a set of records, in the order they first appear. */
export function columnsOf(records: readonly SourceRecord[]): string[] {
  const seen = new Set<string>();
  for (const r of records) for (const k of Object.keys(r)) seen.add(k);
  return [...seen];
}

// ── CSV ──────────────────────────────────────────────────────────────────────
const DELIMITERS = [',', ';', '\t', '|'];

function detectDelimiter(text: string): string {
  let line = '';
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if ((ch === '\n' || ch === '\r') && !quoted) break;
    line += ch;
  }
  let best = ',';
  let bestCount = 0;
  for (const d of DELIMITERS) {
    let count = 0;
    let q = false;
    for (const ch of line) {
      if (ch === '"') q = !q;
      else if (ch === d && !q) count++;
    }
    if (count > bestCount) {
      best = d;
      bestCount = count;
    }
  }
  return best;
}

/** Unique, non-empty column names ("name", "name (2)", "column 7"). */
function headerNames(cells: string[]): string[] {
  const seen = new Map<string, number>();
  return cells.map((c, i) => {
    const base = c.replace(/^\uFEFF/, '').trim() || `column ${i + 1}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base} (${n})`;
  });
}

/** RFC 4180 CSV (any of , ; tab |), with quoted fields, doubled quotes and line breaks inside quotes. */
export async function* csvRecords(chunks: AsyncIterable<string>): AsyncGenerator<SourceRecord[]> {
  let delimiter = '';
  let header: string[] | null = null;
  let field = '';
  let row: string[] = [];
  let inQuotes = false;
  let quoteInQuotes = false;
  let skipLf = false;
  let out: SourceRecord[] = [];

  const endRow = () => {
    row.push(field);
    field = '';
    const cells = row;
    row = [];
    if (cells.length === 1 && cells[0] === '') return;
    if (!header) {
      header = headerNames(cells);
      return;
    }
    const rec: SourceRecord = {};
    let any = false;
    for (let i = 0; i < header.length; i++) {
      const v = cells[i] ?? '';
      if (v !== '') any = true;
      rec[header[i]!] = v;
    }
    if (any) out.push(rec);
  };

  for await (const chunk of chunks) {
    if (!delimiter) delimiter = detectDelimiter(chunk);
    const d = delimiter.charCodeAt(0);
    let start = 0;
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk.charCodeAt(i);
      if (skipLf) {
        skipLf = false;
        if (c === 10) {
          start = i + 1;
          continue;
        }
      }
      if (inQuotes) {
        if (quoteInQuotes) {
          quoteInQuotes = false;
          if (c === 34) {
            // "" inside quotes is one quote character.
            field += '"';
            start = i + 1;
            continue;
          }
          inQuotes = false; // the quote closed the field – fall through to normal handling
        } else {
          if (c === 34) {
            field += chunk.slice(start, i);
            quoteInQuotes = true;
            start = i + 1;
          }
          continue;
        }
      }
      if (c === 34 && field === '' && start === i) {
        inQuotes = true;
        start = i + 1;
      } else if (c === d) {
        field += chunk.slice(start, i);
        row.push(field);
        field = '';
        start = i + 1;
      } else if (c === 10 || c === 13) {
        field += chunk.slice(start, i);
        endRow();
        start = i + 1;
        if (c === 13) skipLf = true;
      }
    }
    if (inQuotes && !quoteInQuotes) field += chunk.slice(start);
    else if (!inQuotes) field += chunk.slice(start);
    if (out.length) {
      yield out;
      out = [];
    }
  }
  if (field !== '' || row.length) endRow();
  if (out.length) yield out;
}

// ── JSON / GeoJSON ───────────────────────────────────────────────────────────
interface Geometry {
  type: string;
  coordinates?: unknown;
  geometries?: Geometry[];
}

/** Centroid of a ring (shoelace), or its first point when it has no area. */
function ringCentroid(ring: number[][]): { x: number; y: number; area: number } | null {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const p = ring[i]!;
    const q = ring[j]!;
    const f = q[0]! * p[1]! - p[0]! * q[1]!;
    a += f;
    cx += (q[0]! + p[0]!) * f;
    cy += (q[1]! + p[1]!) * f;
  }
  if (a === 0) return ring[0] ? { x: ring[0][0]!, y: ring[0][1]!, area: 0 } : null;
  return { x: cx / (3 * a), y: cy / (3 * a), area: Math.abs(a / 2) };
}

/** A point for any geometry: the point, the middle of a line, the centroid of the largest polygon ring. */
export function representativePoint(g: Geometry | null | undefined): [number, number] | null {
  if (!g || typeof g !== 'object') return null;
  const c = g.coordinates;
  const isPos = (p: unknown): p is number[] => Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number';
  switch (g.type) {
    case 'Point':
      return isPos(c) ? [c[0]!, c[1]!] : null;
    case 'MultiPoint':
    case 'LineString': {
      const pts = (c as unknown[]).filter(isPos);
      const mid = pts[Math.floor(pts.length / 2)];
      return mid ? [mid[0]!, mid[1]!] : null;
    }
    case 'MultiLineString':
      return representativePoint({ type: 'LineString', coordinates: (c as number[][][]).flat() });
    case 'Polygon':
    case 'MultiPolygon': {
      const polys = (g.type === 'Polygon' ? [c] : c) as number[][][][];
      let best: { x: number; y: number; area: number } | null = null;
      for (const poly of polys) {
        const outer = poly?.[0];
        if (!Array.isArray(outer)) continue;
        const ce = ringCentroid(outer.filter(isPos));
        if (ce && (!best || ce.area > best.area)) best = ce;
      }
      return best ? [best.x, best.y] : null;
    }
    case 'GeometryCollection':
      for (const part of g.geometries ?? []) {
        const p = representativePoint(part);
        if (p) return p;
      }
      return null;
    default:
      return null;
  }
}

const round7 = (n: number) => Math.round(n * 1e7) / 1e7;

/** A record from a parsed JSON value: a GeoJSON feature (properties + point) or a plain object. */
function toRecord(value: unknown): SourceRecord | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const obj = value as Record<string, unknown>;
  if (obj.type === 'Feature') {
    const props = obj.properties && typeof obj.properties === 'object' ? (obj.properties as Record<string, unknown>) : {};
    const rec: SourceRecord = { ...props };
    if (obj.id !== undefined && rec.id === undefined) rec.id = obj.id;
    const point = representativePoint(obj.geometry as Geometry | null);
    if (point) {
      rec['@longitude'] = round7(point[0]);
      rec['@latitude'] = round7(point[1]);
    }
    return rec;
  }
  return obj;
}

/**
 * Streams the records of a JSON document: the elements of a top-level array, or of the first array of objects
 * inside the top-level object (the "features" of a FeatureCollection). Each element is parsed on its own.
 */
export async function* jsonRecords(chunks: AsyncIterable<string>): AsyncGenerator<SourceRecord[]> {
  let depth = 0;
  let inString = false;
  let escape = false;
  /** Depth of the array whose elements are records (1 for a top-level array, 2 inside an object), once known. */
  let recordDepth = 0;
  let arrayFound = false;
  let found = 0;
  let capturing = false;
  let parts: string[] = [];
  /** Where the record being captured starts in the current chunk (0 when it began in an earlier chunk). */
  let captureStart: number;
  let topIsObject = false;
  let whole: string[] | null = null;
  let out: SourceRecord[] = [];
  let first = true;

  for await (let chunk of chunks) {
    if (first) {
      chunk = chunk.replace(/^\uFEFF/, '');
      first = false;
    }
    if (whole) whole.push(chunk);
    captureStart = 0;
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk.charCodeAt(i);
      if (inString) {
        if (escape) escape = false;
        else if (c === 92) escape = true;
        else if (c === 34) inString = false;
        continue;
      }
      if (c === 34) {
        inString = true;
      } else if (c === 123 || c === 91) {
        // { or [
        if (depth === 0) {
          topIsObject = c === 123;
          if (topIsObject) whole = [chunk.slice(i)];
          else {
            recordDepth = 1;
            arrayFound = true;
          }
        } else if (c === 91 && !arrayFound && depth === 1 && topIsObject) {
          recordDepth = 2;
          arrayFound = true;
        } else if (c === 123 && arrayFound && !capturing && depth === recordDepth) {
          capturing = true;
          captureStart = i;
          parts = [];
        }
        depth++;
      } else if (c === 125 || c === 93) {
        // } or ]
        depth--;
        if (capturing && depth === recordDepth && c === 125) {
          parts.push(chunk.slice(captureStart, i + 1));
          capturing = false;
          const rec = toRecord(JSON.parse(parts.join('')));
          parts = [];
          found++;
          if (rec) out.push(rec);
        } else if (arrayFound && depth === recordDepth - 1 && c === 93 && recordDepth === 2 && found === 0) {
          // That array held no objects (e.g. "bbox"): look for the next one.
          arrayFound = false;
        }
      }
    }
    if (capturing) {
      parts.push(chunk.slice(captureStart));
    }
    // A big top-level object turned out to hold its records in an array: no need to keep it whole.
    if (whole && found > 0) whole = null;
    if (out.length) {
      yield out;
      out = [];
    }
  }
  // A single object without an array of records (one Feature, or one plain object) – not an empty collection.
  if (whole && topIsObject && found === 0) {
    const value = JSON.parse(whole.join('')) as { type?: unknown; features?: unknown };
    const rec = value.type === 'FeatureCollection' || Array.isArray(value.features) ? null : toRecord(value);
    if (rec) yield [rec];
  }
}

/** GeoJSON text sequences (RFC 8142) start each feature with the record separator character, 0x1E. */
const withoutRecordSeparator = (s: string) => (s.charCodeAt(0) === 0x1e ? s.slice(1) : s);

/** One JSON object (a record or a GeoJSON feature) per line. */
export async function* ndjsonRecords(chunks: AsyncIterable<string>): AsyncGenerator<SourceRecord[]> {
  let rest = '';
  for await (const chunk of chunks) {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop() ?? '';
    const out: SourceRecord[] = [];
    for (const line of lines) {
      const s = withoutRecordSeparator(line.trim()).replace(/,$/, '');
      if (!s.startsWith('{')) continue;
      const rec = toRecord(JSON.parse(s));
      if (rec) out.push(rec);
    }
    if (out.length) yield out;
  }
  const s = withoutRecordSeparator(rest.trim());
  if (s.startsWith('{')) {
    const rec = toRecord(JSON.parse(s));
    if (rec) yield [rec];
  }
}

// ── XML (KML and Excel) ──────────────────────────────────────────────────────
const XML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function decodeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, t: string) => t.replace(/&/g, '&amp;'))
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : m;
      }
      return XML_ENTITIES[e.toLowerCase()] ?? m;
    });
}

/** HTML in a description as plain text. */
const stripHtml = (s: string) =>
  s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** Calls `onBlock` for every complete <tag …>…</tag> block in a stream of XML text. */
async function* xmlBlocks(chunks: AsyncIterable<string>, tag: string): AsyncGenerator<string[]> {
  const open = `<${tag}`;
  const close = `</${tag}>`;
  let buf = '';
  for await (const chunk of chunks) {
    buf += chunk;
    const blocks: string[] = [];
    let from = 0;
    for (;;) {
      const s = buf.indexOf(open, from);
      if (s < 0) {
        from = Math.max(from, buf.length - open.length);
        break;
      }
      const after = buf.charCodeAt(s + open.length);
      // <Placemark> or <Placemark id="…"> – not <PlacemarkFoo>.
      if (after !== 62 && after !== 32 && after !== 9 && after !== 10 && after !== 13 && after !== 47) {
        from = s + open.length;
        continue;
      }
      const gt = buf.indexOf('>', s);
      if (gt < 0) {
        from = s;
        break;
      }
      // <row …/> – an empty element.
      if (buf.charCodeAt(gt - 1) === 47) {
        from = gt + 1;
        continue;
      }
      const e = buf.indexOf(close, gt);
      if (e < 0) {
        from = s;
        break;
      }
      blocks.push(buf.slice(s, e + close.length));
      from = e + close.length;
    }
    buf = buf.slice(from);
    if (blocks.length) yield blocks;
  }
}

const firstTag = (xml: string, tag: string) => {
  const m = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(xml);
  return m ? m[1]! : null;
};

function kmlPlacemark(block: string): SourceRecord {
  const rec: SourceRecord = {};
  // Drop nested geometry and styles before reading the simple fields.
  const name = firstTag(block, 'name');
  if (name !== null) rec.name = decodeXml(name).trim();
  const description = firstTag(block, 'description');
  if (description !== null) rec.description = stripHtml(decodeXml(description));
  for (const m of block.matchAll(/<Data\s+name="([^"]*)"[^>]*>[\s\S]*?<value>([\s\S]*?)<\/value>[\s\S]*?<\/Data>/g)) rec[decodeXml(m[1]!)] = decodeXml(m[2]!).trim();
  for (const m of block.matchAll(/<SimpleData\s+name="([^"]*)"[^>]*>([\s\S]*?)<\/SimpleData>/g)) rec[decodeXml(m[1]!)] = decodeXml(m[2]!).trim();
  const coordsText = firstTag(block, 'coordinates');
  if (coordsText) {
    const points = coordsText
      .trim()
      .split(/\s+/)
      .map((t) => t.split(',').map(Number))
      .filter((p) => p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]));
    const type = /<Polygon[\s>]/.test(block) ? 'Polygon' : points.length > 1 ? 'LineString' : 'Point';
    const point = representativePoint(
      type === 'Polygon' ? { type, coordinates: [points] } : type === 'LineString' ? { type, coordinates: points } : { type, coordinates: points[0] },
    );
    if (point) {
      rec['@longitude'] = round7(point[0]);
      rec['@latitude'] = round7(point[1]);
    }
  }
  return rec;
}

/** Placemarks of a KML document (Google Earth, Google My Maps): name, description, extended data and a point. */
export async function* kmlRecords(chunks: AsyncIterable<string>): AsyncGenerator<SourceRecord[]> {
  for await (const blocks of xmlBlocks(chunks, 'Placemark')) yield blocks.map(kmlPlacemark);
}

// ── Excel (.xlsx) ────────────────────────────────────────────────────────────
async function xmlEntryText(src: ByteSource, entries: ZipEntry[], name: string): Promise<string | null> {
  const entry = entries.find((e) => e.name === name);
  return entry ? new TextDecoder().decode(await readZipEntry(src, entry)) : null;
}

/** Worksheets of a workbook in their tab order, with the entry that holds each. */
async function xlsxSheets(src: ByteSource, entries: ZipEntry[]): Promise<{ name: string; entry: string }[]> {
  const workbook = (await xmlEntryText(src, entries, 'xl/workbook.xml')) ?? '';
  const rels = (await xmlEntryText(src, entries, 'xl/_rels/workbook.xml.rels')) ?? '';
  const targets = new Map<string, string>();
  for (const m of rels.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const id = /\bId="([^"]+)"/.exec(m[1]!)?.[1];
    const target = /\bTarget="([^"]+)"/.exec(m[1]!)?.[1];
    if (id && target) targets.set(id, target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`);
  }
  const sheets: { name: string; entry: string }[] = [];
  for (const m of workbook.matchAll(/<sheet\b([^>]*)\/?>/g)) {
    const name = /\bname="([^"]*)"/.exec(m[1]!)?.[1];
    const rid = /\br:id="([^"]+)"/.exec(m[1]!)?.[1] ?? /\bid="([^"]+)"/.exec(m[1]!)?.[1];
    const entry = rid ? targets.get(rid) : undefined;
    if (name !== undefined && entry) sheets.push({ name: decodeXml(name), entry });
  }
  return sheets;
}

async function xlsxSheetNames(src: ByteSource, entries: ZipEntry[]): Promise<string[]> {
  return (await xlsxSheets(src, entries)).map((s) => s.name);
}

/** "AB" → 27 (zero-based column index). */
function columnIndex(ref: string): number {
  let n = 0;
  for (let i = 0; i < ref.length; i++) {
    const c = ref.charCodeAt(i);
    if (c < 65 || c > 90) break;
    n = n * 26 + (c - 64);
  }
  return n - 1;
}

/** The rows of one worksheet as records (the first non-empty row is the header). Cells keep their type. */
async function* xlsxRecords(src: ByteSource, sheetIndex: number, onBytes: (n: number) => void): AsyncGenerator<SourceRecord[]> {
  const entries = await listZip(src);
  const sheets = await xlsxSheets(src, entries);
  const sheet = sheets[sheetIndex] ?? sheets[0];
  if (!sheet) throw new Error('This workbook has no worksheets.');
  const strings: string[] = [];
  const shared = await xmlEntryText(src, entries, 'xl/sharedStrings.xml');
  if (shared) {
    for (const si of shared.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
      let text = '';
      for (const t of si[1]!.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) text += t[1];
      strings.push(decodeXml(text));
    }
  }
  const entry = entries.find((e) => e.name === sheet.entry);
  if (!entry) throw new Error(`The worksheet “${sheet.name}” is missing from the workbook.`);
  const text = decodeText(await zipEntryStream(src, entry, onBytes));
  let header: string[] | null = null;
  for await (const rows of xmlBlocks(text, 'row')) {
    const out: SourceRecord[] = [];
    for (const rowXml of rows) {
      const cells: unknown[] = [];
      let next = 0;
      for (const m of rowXml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = m[1]!;
        const inner = m[2] ?? '';
        const ref = /\br="([A-Z]+)\d*"/.exec(attrs)?.[1];
        const col = ref ? columnIndex(ref) : next;
        next = col + 1;
        const type = /\bt="([^"]+)"/.exec(attrs)?.[1] ?? 'n';
        const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
        let value: unknown;
        if (type === 's') value = v !== undefined ? (strings[Number(v)] ?? null) : null;
        else if (type === 'inlineStr') value = decodeXml([...inner.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join(''));
        else if (type === 'b') value = v === '1';
        else if (type === 'str' || type === 'd') value = v !== undefined ? decodeXml(v) : null;
        else if (type === 'e') value = null;
        else value = v !== undefined && v !== '' ? Number(v) : null;
        cells[col] = value;
      }
      if (!header) {
        const texts = Array.from(cells, (c) => (typeof c === 'string' ? c : typeof c === 'number' || typeof c === 'boolean' ? String(c) : ''));
        if (texts.some((t) => t.trim() !== '')) header = headerNames(texts);
        continue;
      }
      const rec: SourceRecord = {};
      let any = false;
      for (let i = 0; i < header.length; i++) {
        const v = cells[i] ?? null;
        if (v !== null && v !== '') any = true;
        rec[header[i]!] = v;
      }
      if (any) out.push(rec);
    }
    if (out.length) yield out;
  }
}
