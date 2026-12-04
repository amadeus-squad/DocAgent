import './env.js';
import express, { type Request, type Response, type NextFunction } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { z, ZodError } from 'zod';
import { db, initializeDatabase } from './db.js';
import { MAX_TEXT } from './text.js';
import { runAgents } from './agents.js';
import type { Document } from './shared/types.js';
import { importDocument } from './imports.js';
import { ImportError } from './import-errors.js';
import { importExtensions, MAX_UPLOAD_BYTES } from './shared/formats.js';
import { exportDocument, exportExtensions } from './export.js';

const app = express();
app.disable('x-powered-by');
app.use(helmet());
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
const limitResponse = (_req: Request, res: Response) => {
  res.status(429).json({ error: 'Trop de requêtes. Patientez avant de réessayer / Too many requests. Please wait before retrying.', code: 'RATE_LIMITED' });
};
app.use('/api', rateLimit({ windowMs: 60_000, limit: 120, handler: limitResponse }));
app.get('/api/health', async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  await db.query('SELECT 1');
  res.json({ status: 'ok', groqConfigured: !!process.env.GROQ_API_KEY?.trim() && !!process.env.GROQ_MODEL?.trim() });
});
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const allowed = new Set((process.env.APP_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173').split(',').map(s => s.trim()));
    // Browser writes must have an explicitly trusted origin.
    if (!req.headers.origin || !allowed.has(req.headers.origin)) {
      res.status(403).json({ error: 'Origine non autorisée / Origin not allowed.' });
      return;
    }
  }
  next();
});

const authLimit = rateLimit({ windowMs: 15 * 60_000, limit: 25, handler: limitResponse });
const credentials = z.object({
  email: z.string().trim().email().max(254).transform(s => s.toLowerCase()),
  password: z.string().min(10).max(128).refine(s => Buffer.byteLength(s, 'utf8') <= 72, 'Password: maximum 72 UTF-8 bytes'),
});
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const cookieOptions = { httpOnly: true, sameSite: 'strict' as const, secure: process.env.NODE_ENV === 'production', path: '/' };

async function startSession(res: Response, userId: string) {
  const token = randomBytes(32).toString('hex');
  await db.query('DELETE FROM sessions WHERE expires < $1', [Date.now()]);
  await db.query('INSERT INTO sessions (token, user_id, expires) VALUES ($1, $2, $3)', [hashToken(token), userId, Date.now() + 7 * 86400_000]);
  res.cookie('docagent_session', token, { ...cookieOptions, maxAge: 7 * 86400_000 });
}

app.post('/api/auth/register', authLimit, async (req, res) => {
  const { email, password } = credentials.parse(req.body);
  if ((await db.query('SELECT id FROM users WHERE email = $1', [email])).rowCount) {
    res.status(409).json({ error: 'Inscription impossible avec cette adresse / Registration unavailable.' });
    return;
  }
  const passwordHash = await bcrypt.hash(password, 12);
  const id = randomUUID();
  // Atomic insert: a concurrent registration can complete while hashing the password.
  const inserted = await db.query(
    'INSERT INTO users (id, email, password) VALUES ($1, $2, $3) ON CONFLICT (email) DO NOTHING RETURNING id',
    [id, email, passwordHash],
  );
  if (!inserted.rowCount) {
    res.status(409).json({ error: 'Inscription impossible / Registration unavailable.' });
    return;
  }
  await startSession(res, id);
  res.status(201).json({ id, email });
});
const dummyPassword = bcrypt.hashSync(randomBytes(24).toString('hex'), 12);
app.post('/api/auth/login', authLimit, async (req, res) => {
  const { email, password } = credentials.parse(req.body);
  const user = (await db.query<{ id: string; email: string; password: string }>(
    'SELECT id, email, password FROM users WHERE email = $1', [email],
  )).rows[0];
  const valid = await bcrypt.compare(password, user?.password || dummyPassword);
  if (!user || !valid) {
    res.status(401).json({ error: 'Identifiants incorrects / Invalid credentials.' });
    return;
  }
  await startSession(res, user.id);
  res.json({ id: user.id, email: user.email });
});

app.use('/api', async (req, res, next) => {
  const token = req.cookies.docagent_session;
  const user = typeof token === 'string' ? (await db.query<{ id: string; email: string }>(`
    SELECT users.id, users.email FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE sessions.token = $1 AND sessions.expires > $2
  `, [hashToken(token), Date.now()])).rows[0] : undefined;
  if (!user) { res.status(401).json({ error: 'Connexion requise / Sign in required.' }); return; }
  res.locals.user = user;
  next();
});
app.get('/api/auth/me', (_req, res) => { res.json(res.locals.user); });
app.post('/api/auth/logout', async (req, res) => {
  if (typeof req.cookies.docagent_session === 'string') {
    await db.query('DELETE FROM sessions WHERE token = $1', [hashToken(req.cookies.docagent_session)]);
  }
  res.clearCookie('docagent_session', cookieOptions).json({ ok: true });
});

const sourceFormat = z.string().trim().toLowerCase().transform(value => value.replace(/^\./, ''))
  .refine(value => (importExtensions as readonly string[]).includes(`.${value}`), 'Unsupported source format').optional();
const docSchema = z.object({
  title: z.string().trim().min(1).max(160),
  content: z.string().max(MAX_TEXT),
  source_format: sourceFormat.nullable().optional(),
});
async function ownedDocument(id: string, res: Response): Promise<Document | undefined> {
  const doc = (await db.query<Document>(
    'SELECT id, title, content, version, updated_at, source_format FROM documents WHERE id = $1 AND user_id = $2',
    [id, res.locals.user.id],
  )).rows[0];
  if (!doc) res.status(404).json({ error: 'Document introuvable / Document not found.' });
  return doc;
}
async function snapshot(client: PoolClient, doc: Document) {
  await client.query(
    'INSERT INTO versions (document_id, version, title, content, created_at) VALUES ($1, $2, $3, $4, $5)',
    [doc.id, doc.version, doc.title, doc.content, doc.updated_at],
  );
}
app.get('/api/documents', async (_req, res) => {
  res.json((await db.query<Document>(
    'SELECT id, title, content, version, updated_at, source_format FROM documents WHERE user_id = $1 ORDER BY updated_at DESC',
    [res.locals.user.id],
  )).rows);
});
app.post('/api/documents', async (req, res) => {
  const data = docSchema.parse(req.body);
  const doc: Document = {
    id: randomUUID(), title: data.title, content: data.content,
    version: 1, updated_at: new Date().toISOString(), source_format: data.source_format ?? null,
  };
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      'INSERT INTO documents (id, user_id, title, content, version, updated_at, source_format) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [doc.id, res.locals.user.id, doc.title, doc.content, doc.version, doc.updated_at, doc.source_format ?? null],
    );
    await snapshot(client, doc);
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
  res.status(201).json(doc);
});
app.put('/api/documents/:id', async (req, res) => {
  const doc = await ownedDocument(String(req.params.id), res);
  if (!doc) return;
  const data = docSchema.extend({ version: z.number().int().positive() }).parse(req.body);
  if (data.version !== doc.version) {
    res.status(409).json({ error: 'Version modifiée ailleurs. Rechargez le document / Version conflict. Reload the document.' });
    return;
  }
  const updated: Document = { id: doc.id, title: data.title, content: data.content, version: doc.version + 1, updated_at: new Date().toISOString(), source_format: doc.source_format ?? null };
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const changed = await client.query(
      'UPDATE documents SET title = $1, content = $2, version = $3, updated_at = $4 WHERE id = $5 AND user_id = $6 AND version = $7',
      [updated.title, updated.content, updated.version, updated.updated_at, updated.id, res.locals.user.id, doc.version],
    );
    if (!changed.rowCount) {
      await client.query('ROLLBACK');
      res.status(409).json({ error: 'Version modifiée ailleurs. Rechargez le document / Version conflict. Reload the document.' });
      return;
    }
    await snapshot(client, updated);
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
  res.json(updated);
});
app.delete('/api/documents/:id', async (req, res) => {
  const doc = await ownedDocument(String(req.params.id), res);
  if (!doc) return;
  await db.query('DELETE FROM documents WHERE id = $1 AND user_id = $2', [doc.id, res.locals.user.id]);
  res.json({ ok: true });
});
app.get('/api/documents/:id/versions', async (req, res) => {
  const doc = await ownedDocument(String(req.params.id), res);
  if (!doc) return;
  res.json((await db.query(
    'SELECT version, title, content, created_at FROM versions WHERE document_id = $1 ORDER BY version DESC', [doc.id],
  )).rows);
});
app.get('/api/documents/:id/runs', async (req, res) => {
  const doc = await ownedDocument(String(req.params.id), res);
  if (!doc) return;
  const rows = (await db.query<{ id: string; action: string; document_version: number; result: string; created_at: string }>(
    'SELECT id, action, document_version, result, created_at FROM runs WHERE document_id = $1 ORDER BY created_at DESC LIMIT 20',
    [doc.id],
  )).rows;
  res.json(rows.map(row => {
    const { userRequest, ...result } = JSON.parse(row.result);
    return { ...row, result, request: userRequest || '' };
  }));
});

const aiLimit = rateLimit({ windowMs: 60_000, limit: 6, keyGenerator: (_req, res) => res.locals.user.id, handler: limitResponse });
const running = new Set<string>();
app.post('/api/documents/:id/run', aiLimit, async (req, res) => {
  const doc = await ownedDocument(String(req.params.id), res);
  if (!doc) return;
  const data = z.object({
    action: z.enum(['analyze', 'correct', 'verify', 'structure', 'simplify', 'summarize', 'chat']),
    language: z.enum(['fr', 'en', 'ar']),
    request: z.string().max(2000).default(''),
    selection: z.string().max(MAX_TEXT).default(''),
    version: z.number().int().positive(),
  }).parse(req.body);
  if (data.version !== doc.version) { res.status(409).json({ error: 'Version obsolète / Stale version.' }); return; }
  if (!doc.content.trim()) { res.status(400).json({ error: 'Document vide / Empty document.' }); return; }
  const userId = res.locals.user.id as string;
  if (running.has(userId)) { res.status(429).json({ error: 'Une analyse est déjà en cours / Analysis already running.' }); return; }
  running.add(userId);
  try {
    const context = data.action === 'chat' ? (await db.query<{ result: string }>(`
      SELECT result FROM runs WHERE document_id = $1 AND action = 'chat' AND document_version = $2
      ORDER BY created_at DESC LIMIT 4
    `, [doc.id, doc.version])).rows.reverse().map(row => {
      const prior = JSON.parse(row.result) as { userRequest?: string; summary: string };
      return { request: (prior.userRequest || '').slice(0, 2000), answer: prior.summary.slice(0, 3000) };
    }) : [];
    const result = await runAgents(data.action, doc.content, data.language, data.request, data.selection, undefined, context);
    const latest = (await db.query<{ version: number }>(
      'SELECT version FROM documents WHERE id = $1 AND user_id = $2', [doc.id, userId],
    )).rows[0];
    if (!latest || latest.version !== doc.version) {
      res.status(409).json({ error: 'Document modifié pendant l’analyse. Relancez / Document changed. Run again.' });
      return;
    }
    const run = { id: randomUUID(), action: data.action, document_version: doc.version, result, request: data.request, created_at: new Date().toISOString() };
    await db.query(
      'INSERT INTO runs (id, document_id, action, document_version, result, created_at) VALUES ($1, $2, $3, $4, $5, $6)',
      [run.id, doc.id, run.action, run.document_version, JSON.stringify({ ...result, userRequest: data.request }), run.created_at],
    );
    res.json(run);
  } finally { running.delete(userId); }
});

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });
const importLimit = rateLimit({ windowMs: 60_000, limit: 20, keyGenerator: (_req, res) => res.locals.user.id, handler: limitResponse });
app.post('/api/import', importLimit, upload.single('file'), async (req, res) => {
  const file = req.file;
  if (!file) { res.status(400).json({ error: 'Fichier requis / File required.' }); return; }
  res.json(await importDocument(file.originalname, file.buffer));
});

const exportLimit = rateLimit({ windowMs: 60_000, limit: 30, keyGenerator: (_req, res) => res.locals.user.id, handler: limitResponse });
app.post('/api/export', exportLimit, async (req, res) => {
  const data = z.object({
    title: z.string().trim().min(1).max(160),
    content: z.string().max(MAX_TEXT),
    format: z.enum(exportExtensions),
  }).parse(req.body);
  const file = await exportDocument(data.title, data.content, data.format);
  const ascii = file.filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  res.setHeader('Content-Type', file.mime);
  res.setHeader('Content-Disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.filename)}`);
  res.setHeader('X-DocAgent-Format', file.format);
  res.setHeader('X-DocAgent-Converted', file.converted ? '1' : '0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(file.data);
});

app.use('/api', (_req, res) => { res.status(404).json({ error: 'Route API introuvable / API route not found.' }); });
app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof ImportError) {
    res.status(error.code === 'IMPORT_BUSY' ? 429 : error.code === 'IMPORT_TIMEOUT' ? 422 : 400).json({ error: error.message, code: error.code });
    return;
  }
  if (error instanceof ZodError) {
    res.status(400).json({ error: 'Données invalides / Invalid data.', details: error.issues.map(i => ({ path: i.path.join('.'), message: i.message })) });
    return;
  }
  if (error instanceof multer.MulterError) {
    res.status(400).json({ error: 'Import refusé : un fichier de 8 Mo maximum / One file, maximum 8 MB.' }); return;
  }
  const message = error instanceof Error ? error.message : '';
  if (message === 'GROQ_CONFIG') {
    res.status(503).json({ error: 'Renseignez GROQ_API_KEY et GROQ_MODEL dans .env / Configure Groq in .env.' }); return;
  }
  if (message === 'AI_SELECTION') {
    res.status(422).json({ error: 'Sélection ambiguë ou modification hors sélection. Sélectionnez un passage unique puis réessayez / Ambiguous selection or edit outside selection.' }); return;
  }
  if (message === 'AI_FORMAT' || message === 'AI_GROUNDING' || message === 'AI_CONTRACT') {
    res.status(502).json({ error: 'Réponse IA non exploitable ou citations invalides. Réessayez / Invalid AI response. Try again.' }); return;
  }
  const status = (error as { status?: number })?.status;
  if (status === 429) { res.status(429).json({ error: 'Quota Groq atteint. Réessayez plus tard / Groq rate limit reached.' }); return; }
  if (status === 401 || status === 403) { res.status(502).json({ error: 'Vérifiez votre configuration Groq / Check Groq credentials.' }); return; }
  if (status === 400 || status === 404) { res.status(502).json({ error: 'Vérifiez le modèle Groq et sa compatibilité JSON / Check model and JSON support.' }); return; }
  // Never log document contents, provider bodies or secrets.
  console.error('Request failed:', error instanceof Error ? error.name : 'UnknownError');
  res.status(500).json({ error: 'Erreur du serveur. Réessayez / Server error. Please retry.' });
});

const port = Number(process.env.PORT || 3001);
const host = process.env.HOST || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
initializeDatabase().then(() => {
  app.listen(port, host, () => { console.log(`DocAgent backend: http://${host}:${port}`); });
}).catch(error => {
  console.error('PostgreSQL initialization failed:', error instanceof Error ? error.name : 'UnknownError');
  process.exitCode = 1;
  void db.end();
});
