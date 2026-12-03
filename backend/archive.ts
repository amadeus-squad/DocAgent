import { fromBuffer, type Entry } from 'yauzl';
import { ImportError } from './import-errors.js';

const MAX_EXPANDED = 20 * 1024 * 1024;
const MAX_ENTRIES = 2000;

/** Validate the complete ZIP directory and limit actual decompressed bytes too. */
export function readArchive(buffer: Buffer, select: (name: string) => boolean): Promise<Map<string, Buffer>> {
  return new Promise((resolve, reject) => {
    fromBuffer(buffer, { lazyEntries: true, validateEntrySizes: true }, (error, zip) => {
      if (error || !zip) { reject(new ImportError('INVALID_FILE')); return; }
      let total = 0, count = 0, actual = 0, failed = false;
      const names = new Set<string>(), files = new Map<string, Buffer>();
      function fail(error: Error) {
        if (failed) return;
        failed = true; zip!.close(); reject(error);
      }
      zip.on('error', () => fail(new ImportError('INVALID_FILE')));
      zip.on('entry', (entry: Entry) => {
        count++; total += entry.uncompressedSize;
        if (count > MAX_ENTRIES || total > MAX_EXPANDED) { fail(new ImportError('ARCHIVE_LIMIT')); return; }
        if (entry.generalPurposeBitFlag & 1) { fail(new ImportError('ENCRYPTED_FILE')); return; }
        const name = entry.fileName;
        if (names.has(name) || name.split('/').includes('..') || name.startsWith('/') || name.includes('\\')) {
          fail(new ImportError('INVALID_FILE')); return;
        }
        names.add(name);
        if (!select(name) || name.endsWith('/')) { zip.readEntry(); return; }
        zip.openReadStream(entry, (error, stream) => {
          if (error || !stream) { fail(new ImportError('INVALID_FILE')); return; }
          const chunks: Buffer[] = [];
          stream.on('data', (chunk: Buffer) => {
            actual += chunk.length;
            if (actual > MAX_EXPANDED) { stream.destroy(); fail(new ImportError('ARCHIVE_LIMIT')); return; }
            chunks.push(chunk);
          });
          stream.on('error', () => fail(new ImportError('INVALID_FILE')));
          stream.on('end', () => {
            if (failed) return;
            files.set(name, Buffer.concat(chunks));
            zip.readEntry();
          });
        });
      });
      zip.on('end', () => { if (!failed) resolve(files); });
      zip.readEntry();
    });
  });
}
