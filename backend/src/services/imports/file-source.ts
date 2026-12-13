/** A file on disk as a ByteSource for the shared import readers (`npm run db:import`, the seed). */
import fs from 'node:fs';
import path from 'node:path';
import type { ByteSource } from '../../../../shared/import-readers.js';

const CHUNK = 1 << 20;

export interface FileSource extends ByteSource {
  close(): Promise<void>;
}

export async function fileSource(file: string): Promise<FileSource> {
  const handle = await fs.promises.open(file, 'r');
  const { size } = await handle.stat();
  return {
    name: path.basename(file),
    size,
    async read(start, end) {
      const length = Math.max(0, Math.min(end, size) - start);
      const buf = Buffer.alloc(length);
      if (length) await handle.read(buf, 0, length, start);
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    },
    // Pulled one chunk at a time, so a reader that is busy (decompressing, parsing, writing) holds back the file reads.
    // (Readable.toWeb() would count its byte high-water mark as chunks and read the whole file ahead into memory.)
    stream(start, end) {
      let at = start;
      const stop = Math.min(end, size);
      return new ReadableStream<Uint8Array>(
        {
          async pull(controller) {
            if (at >= stop) return controller.close();
            const length = Math.min(CHUNK, stop - at);
            const buf = Buffer.allocUnsafe(length);
            const { bytesRead } = await handle.read(buf, 0, length, at);
            if (bytesRead === 0) return controller.close();
            at += bytesRead;
            controller.enqueue(new Uint8Array(buf.buffer, buf.byteOffset, bytesRead));
          },
        },
        { highWaterMark: 2 },
      );
    },
    close: () => handle.close(),
  };
}
