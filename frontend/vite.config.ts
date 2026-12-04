import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { ServerResponse } from 'node:http';

export default defineConfig(({ mode }) => {
  // Server-side dev proxy only. Nothing here is included in the browser bundle.
  const env = loadEnv(mode, import.meta.dirname, 'DOCAGENT_');
  const target = process.env.DOCAGENT_BACKEND_URL || env.DOCAGENT_BACKEND_URL || 'http://127.0.0.1:3001';
  return {
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
         target,
        configure(proxy) {
          proxy.on('error', (_error, _req, res) => {
            if (res instanceof ServerResponse && !res.headersSent) {
              res.writeHead(503, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({
                 error: 'Backend inaccessible. Vérifiez DOCAGENT_BACKEND_URL / Backend unreachable. Check DOCAGENT_BACKEND_URL.',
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
