import { extractDocument } from './extract.js';
import { importErrors, ImportError } from './import-errors.js';
import { MAX_UPLOAD_BYTES } from '../shared/formats.js';

// The subprocess receives bytes, not filesystem paths, Groq credentials or user data from other requests.
const chunks: Buffer[] = [];
let size = 0;
for await (const chunk of process.stdin) {
  size += chunk.length;
  if (size > MAX_UPLOAD_BYTES * 1.5) process.exit(1);
  chunks.push(Buffer.from(chunk));
}
try {
  const input = JSON.parse(Buffer.concat(chunks).toString()) as { filename: string; data: string };
  const result = await extractDocument(input.filename, Buffer.from(input.data, 'base64'));
  process.stdout.write(JSON.stringify({ ok: true, result }));
} catch (error) {
  const code = error instanceof ImportError && error.code in importErrors ? error.code : 'INVALID_FILE';
  process.stdout.write(JSON.stringify({ ok: false, code }));
}
