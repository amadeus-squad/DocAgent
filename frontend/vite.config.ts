import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { ServerResponse } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { parse } from 'dotenv';

export default defineConfig(() => {
  // Read the target port without loadEnv's NODE_ENV side effects.
  // No backend value is injected into the browser bundle.
  const envFile = resolve(import.meta.dirname, '../backend/.env');
  const PORT = process.env.PORT || (existsSync(envFile) ? parse(readFileSync(envFile)).PORT : undefined) || '3001';
  return {
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${PORT}`,
        configure(proxy) {
          proxy.on('error', (_error, _req, res) => {
            if (res instanceof ServerResponse && !res.headersSent) {
              res.writeHead(503, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({
                error: 'Backend inaccessible. Lancez npm run dev depuis la racine du projet / Backend unreachable. Run npm run dev from the project root.',
                code: 'BACKEND_UNREACHABLE',
              }));
            }
          });
        },
      },
    },
  },
  };
});
