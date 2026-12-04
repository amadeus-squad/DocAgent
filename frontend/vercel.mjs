// Vercel evaluates this configuration at deploy time, not in the browser bundle.
const backendUrl = process.env.RENDER_BACKEND_ORIGIN;
if (!backendUrl) throw new Error('Set RENDER_BACKEND_ORIGIN to the public HTTPS URL of the Render backend.');

const backend = new URL(backendUrl);
if (backend.protocol !== 'https:' || backend.pathname !== '/' || backend.search || backend.hash || backend.username || backend.password) {
  throw new Error('RENDER_BACKEND_ORIGIN must be an HTTPS origin without path, query, or credentials.');
}

export const config = {
  rewrites: [
    { source: '/api', destination: `${backend.origin}/api` },
    { source: '/api/:path*', destination: `${backend.origin}/api/:path*` },
    { source: '/(.*)', destination: '/index.html' },
  ],
};
