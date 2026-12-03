import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import type { ImportedDocument } from '../shared/formats.js';
import { ImportError, importErrors, type ImportErrorCode } from './import-errors.js';

let running = 0;
export async function importDocument(filename: string, buffer: Buffer): Promise<ImportedDocument> {
  if (running >= 2) throw new ImportError('IMPORT_BUSY');
  running++;
  try {
    return await new Promise((resolveResult, reject) => {
      const child = spawn(process.execPath, ['--max-old-space-size=192', '--import', 'tsx', resolve(import.meta.dirname, 'import-worker.ts')], {
        cwd: import.meta.dirname,
        env: { PATH: process.env.PATH, LANG: 'C.UTF-8', NODE_ENV: 'production' },
        stdio: ['pipe', 'pipe', 'ignore'],
      });
      const chunks: Buffer[] = [];
      let outputBytes = 0, expired = false;
      const timer = setTimeout(() => { expired = true; child.kill('SIGKILL'); }, 15_000);
      child.stdout.on('data', (data: Buffer) => {
        outputBytes += data.length;
        if (outputBytes > 1024 * 1024) { expired = true; child.kill('SIGKILL'); return; }
        chunks.push(data);
      });
      child.on('error', () => { clearTimeout(timer); reject(new ImportError('INVALID_FILE')); });
      child.stdin.on('error', () => { /* Early worker termination is handled on close. */ });
      child.on('close', code => {
        clearTimeout(timer);
        if (expired) { reject(new ImportError('IMPORT_TIMEOUT')); return; }
        if (code !== 0) { reject(new ImportError('INVALID_FILE')); return; }
        try {
          const response = JSON.parse(Buffer.concat(chunks).toString()) as { ok: boolean; result: ImportedDocument; code?: ImportErrorCode };
          if (response.ok) resolveResult(response.result);
          else reject(new ImportError(response.code && response.code in importErrors ? response.code : 'INVALID_FILE'));
        } catch { reject(new ImportError('INVALID_FILE')); }
      });
      child.stdin.end(JSON.stringify({ filename, data: buffer.toString('base64') }));
    });
  } finally { running--; }
}
