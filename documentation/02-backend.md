# 02 — Architecture du backend

## 1. Environnement d'exécution

Le backend est une application **Node.js + TypeScript** exécutée avec `tsx` :

- développement : `tsx watch index.ts` ;
- production : `tsx index.ts` ;
- compilation de vérification : `tsc --noEmit` (aucun artefact JS n'est généré) ;
- écoute : `127.0.0.1:${PORT}` en développement, `0.0.0.0:${PORT}` en production (`HOST` facultatif).

La base est PostgreSQL via le pool asynchrone `pg`. `DATABASE_URL` est obligatoire ; les tables sont initialisées avant l'ouverture du port. L'ancien SQLite n'est lu que par l'outil facultatif de migration.

Le chargement de l'environnement est centralisé dans `backend/env.ts` :

```ts
import { config } from 'dotenv';
import { resolve } from 'node:path';

config({ path: resolve(import.meta.dirname, '.env') });
```

Le chemin de `.env` est résolu depuis `backend/`, indépendamment du répertoire courant. `db.ts` importe également `./env.js` avant de créer le pool.

## 2. Point d'entrée et ordre des middlewares

Tout le HTTP est déclaré dans `backend/index.ts`. L'ordre est important et correspond au code suivant :

```ts
const app = express();
app.disable('x-powered-by');
app.use(helmet());
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use('/api', rateLimit({ windowMs: 60_000, limit: 120, handler: limitResponse }));
app.get('/api/health', ...);
app.use('/api', origineEtNoStore);
app.post('/api/auth/register', authLimit, ...);
app.post('/api/auth/login', authLimit, ...);
app.use('/api', session);
// routes authentifiées
app.use('/api', notFound);
app.use(gestionnaireErreurs);
await initializeDatabase();
app.listen(port, host);
```

### Détail de l'ordre

| Ordre | Élément | Effet |
| --- | --- | --- |
| 1 | `helmet()` | En-têtes de sécurité HTTP par défaut |
| 2 | `express.json({ limit: '1mb' })` | Corps JSON limité à 1 Mo |
| 3 | `cookieParser()` | Lecture de `docagent_session` |
| 4 | Rate limit global `/api` | 120 requêtes/minute, réponse JSON `RATE_LIMITED` |
| 5 | `GET /api/health` | Route publique, avant le contrôle d'origine et la session |
| 6 | Middleware `/api` | `Cache-Control: no-store` + contrôle d'origine sur les écritures |
| 7 | `authLimit` | 25 requêtes/15 minutes pour inscription et connexion |
| 8 | Middleware de session | Vérifie le cookie et charge `res.locals.user` |
| 9 | Routes métier | Documents, IA, import, export |
| 10 | 404 API | Toute route `/api` non trouvée renvoie un JSON |
| 11 | Gestionnaire d'erreurs | Traduit les erreurs connues en statuts JSON |

`GET /api/health` est volontairement déclaré **avant** le contrôle d'origine et la session : il est public. Il est toutefois soumis au rate limit global puisqu'il est monté sous `/api`.

## 3. Modules backend

| Fichier | Responsabilité | Dépendances notables |
| --- | --- | --- |
| `index.ts` | Application Express, routes, auth, erreurs | `express`, `helmet`, `bcryptjs`, `zod`, `multer` |
| `db.ts` | Pool PostgreSQL et initialisation du schéma | `pg` |
| `migrate-sqlite.ts` | Import facultatif d'une ancienne base SQLite en lecture seule | `node:sqlite`, `pg` |
| `env.ts` | Chargement de `backend/.env` | `dotenv` |
| `agents.ts` | Orchestration Groq, réparation bornée | `groq-sdk` |
| `prompts.ts` | Prompts système par action et par langue | — |
| `text.ts` | Schémas Zod, contrats par action, grounding | `zod` |
| `extract.ts` | Extraction de texte multi-format | `mammoth`, `pdf-parse`, `xlsx`, `cfb`, etc. |
| `imports.ts` | Isolation des imports dans un sous-processus | `node:child_process` |
| `import-worker.ts` | Processus d'extraction, entrée base64 | `extract.ts` |
| `archive.ts` | Validation des ZIP et limites de décompression | `yauzl` |
| `office.ts` | OOXML, OLE, tableurs, présentations | `xlsx`, `cfb`, `iconv-lite` |
| `markup.ts` | XML, HTML, encodages | `saxes`, `cheerio` |
| `docx-markdown.ts` | Conversion DOCX → Markdown structuré | `mammoth`, `cheerio` |
| `export.ts` | Génération des 16 formats | `docx`, `pdfkit`, `pptxgenjs`, `jszip`, `xlsx` |
| `fixtures.ts` | Réponses simulées pour les tests | — |
| `live-groq.ts` | Scénarios réseau réels | `groq-sdk` |
| `*.test.ts` | Tests déterministes | `node:test` |

## 4. Authentification et sessions

### Inscription

`POST /api/auth/register` :

1. valide `email` (max 254, minuscules) et `password` (10 à 128 caractères, 72 octets UTF-8 maximum) ;
2. vérifie l'unicité de l'e-mail ;
3. hache le mot de passe avec **bcrypt, coût 12** ;
4. insère avec `ON CONFLICT (email) DO NOTHING RETURNING id` pour éviter la course entre deux inscriptions ;
5. renvoie `409` si l'e-mail existe déjà ;
6. crée une session et pose le cookie ;
7. répond `201` avec `{ id, email }`.

Un doublon renvoie `409` avec un message générique. Le message ne cite pas l'adresse, mais le statut `409` révèle indirectement qu'un compte existe déjà.

### Connexion

`POST /api/auth/login` :

- recherche l'utilisateur ;
- compare toujours le mot de passe à un hash réel ou à un **hash factice** (`dummyPassword`), afin de limiter les différences de temps ;
- renvoie `401` générique si l'utilisateur ou le mot de passe est invalide ;
- crée une nouvelle session en cas de succès.

### Session

```ts
const token = randomBytes(32).toString('hex');
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
```

- Le token brut n'est présent que dans le cookie.
- La base stocke uniquement son **hash SHA-256**.
- Durée : **7 jours**.
- Cookie : `docagent_session`, `HttpOnly`, `SameSite=strict`, `path=/`, `Secure` si `NODE_ENV=production`.
- Les sessions expirées sont supprimées à chaque nouvelle création de session.
- La déconnexion supprime la session courante et efface le cookie.

### Middleware de session

Le middleware s'applique à tout `/api` après les routes d'inscription et de connexion. Il lit le cookie, joint `sessions` et `users`, vérifie `expires > Date.now()`, puis place `{ id, email }` dans `res.locals.user`. Toute absence de session valide renvoie `401`.

## 5. Contrôle d'origine

Sur toute méthode autre que `GET`, `HEAD` et `OPTIONS`, l'en-tête `Origin` est obligatoire et doit appartenir à la liste `APP_ORIGIN` :

```ts
const allowed = new Set(
  (process.env.APP_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',').map(s => s.trim())
);
if (!req.headers.origin || !allowed.has(req.headers.origin)) {
  res.status(403).json({ error: 'Origine non autorisée / Origin not allowed.' });
  return;
}
```

Conséquences :

- une requête `curl` sans `Origin` est refusée sur les écritures ;
- l'origine doit correspondre **exactement** (protocole, hôte, port, sans slash final) ;
- ce contrôle s'applique aussi à l'inscription et à la connexion ;
- il ne remplace pas un jeton CSRF, mais il réduit fortement les écritures cross-origin.

## 6. Routes et orchestration

### Documents

- `GET /api/documents` : liste les documents de l'utilisateur, triés par `updated_at` décroissant. La réponse inclut **le contenu complet** de chaque document.
- `POST /api/documents` : valide `title` (1–160), `content` (≤ 40 000), `source_format` optionnel ; insère le document et un snapshot de version 1 dans une transaction.
- `PUT /api/documents/:id` : vérifie la propriété, exige la version courante, renvoie `409` en cas de conflit, met à jour le document et crée un snapshot de la nouvelle version dans une transaction.
- `DELETE /api/documents/:id` : supprime le document ; les versions et résultats sont supprimés en cascade par les clés étrangères.
- `GET /api/documents/:id/versions` : historique décroissant.
- `GET /api/documents/:id/runs` : 20 derniers résultats, sans le champ interne `userRequest` ; celui-ci est renvoyé sous le nom `request`.

La fonction `ownedDocument(id, res)` centralise la vérification d'appartenance et renvoie `404` si le document n'existe pas ou n'appartient pas à l'utilisateur.

### Action IA

`POST /api/documents/:id/run` applique :

1. propriété du document ;
2. validation Zod de `action`, `language`, `version`, `request` (≤ 2 000) et `selection` (≤ 40 000) ;
3. contrôle de version (`409` si obsolète) ;
4. refus d'un document vide (`400`) ;
5. verrou en mémoire : une seule analyse par utilisateur (`429` si déjà en cours) ;
6. contexte de conversation : uniquement pour `chat`, quatre derniers échanges de la même version ;
7. appel `runAgents(...)` ;
8. **relecture de la version** après l'appel : si le document a changé, `409` ;
9. insertion dans `runs` avec le résultat et `userRequest` ;
10. réponse `Run`.

Le verrou `running` est un `Set<string>` local au processus. Il ne protège pas contre plusieurs instances du backend.

### Import

`POST /api/import` :

- `multer` en mémoire, un seul fichier, 8 Mo maximum ;
- rate limit 20/minute/utilisateur ;
- appel `importDocument()` qui délègue à un sous-processus ;
- réponse `{ title, content, format, warnings }`.

### Export

`POST /api/export` :

- rate limit 30/minute/utilisateur ;
- validation `title`, `content`, `format` parmi les 16 formats serveur ;
- réponse binaire avec `Content-Disposition`, `X-DocAgent-Format` et `X-DocAgent-Converted` ;
- `X-Content-Type-Options: nosniff`.

## 7. Intégration IA

`backend/agents.ts` crée un client Groq **par appel** :

```ts
const client = new Groq({
  apiKey: process.env.GROQ_API_KEY,
  timeout: 60_000,
  maxRetries: 0,
});
```

- température `0.1` ;
- `max_tokens` : 3 000 si la requête utilisateur fait moins de 4 000 caractères, sinon 6 000 ;
- `json_schema` strict pour les modèles exactement listés (`openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `qwen/qwen3.8-27b`) ;
- `json_object` pour les autres modèles ;
- une seule réparation bornée en cas de sortie invalide ;
- les erreurs fournisseur ne sont jamais transformées en succès.

Le pipeline complet est décrit dans [06-pipeline-ia.md](06-pipeline-ia.md).

## 8. Gestion des erreurs

Le gestionnaire central est le dernier middleware :

| Erreur | Statut | Réponse |
| --- | --- | --- |
| `ImportError` `IMPORT_BUSY` | 429 | message et code |
| `ImportError` `IMPORT_TIMEOUT` | 422 | message et code |
| Autre `ImportError` | 400 | message et code |
| `ZodError` | 400 | `Données invalides`, `details[]` |
| `MulterError` | 400 | message 8 Mo / un fichier |
| `GROQ_CONFIG` | 503 | configurer `GROQ_API_KEY` et `GROQ_MODEL` |
| `AI_SELECTION` | 422 | sélection ambiguë ou hors sélection |
| `AI_FORMAT`, `AI_GROUNDING`, `AI_CONTRACT` | 502 | réponse IA inexploitable |
| Erreur fournisseur `status 429` | 429 | quota Groq atteint |
| Erreur fournisseur `401`/`403` | 502 | vérifier les identifiants Groq |
| Erreur fournisseur `400`/`404` | 502 | vérifier le modèle et le support JSON |
| Tout le reste | 500 | message générique |

Le journal d'erreur n'écrit que le **nom** de l'erreur :

```ts
console.error('Request failed:', error instanceof Error ? error.name : 'UnknownError');
```

Aucun contenu de document, corps de fournisseur ou secret n'est journalisé.

## 9. Frontend statique séparé

Express ne sert pas `frontend/dist` : son service Render n'expose que l'API. Vite sert la SPA et proxyfie `/api` en développement ; Vercel sert les fichiers statiques et réécrit `/api` vers Render en production. Le navigateur garde une seule origine HTTPS pour les cookies de session.

## 10. Ce que le backend ne fait pas

- Pas de CORS : l'intégration doit être same-origin.
- Pas de vérification d'e-mail, de récupération de mot de passe ni de MFA.
- Pas de stockage de fichiers : les octets importés restent en mémoire puis seul le texte extrait est conservé.
- Pas d'exécution de macros, scripts, formules ou ressources externes.
- Pas d'appel à un moteur de recherche ou à un RAG.
- Pas de file d'attente ni de reprise automatique des appels IA.
- Pas de rotation de session.
- Pas de journal d'audit applicatif.

## 11. Fichiers sources principaux

- [`../backend/index.ts`](../backend/index.ts)
- [`../backend/db.ts`](../backend/db.ts)
- [`../backend/env.ts`](../backend/env.ts)
- [`../backend/agents.ts`](../backend/agents.ts)
- [`../backend/text.ts`](../backend/text.ts)
- [`../backend/imports.ts`](../backend/imports.ts)
- [`../backend/import-worker.ts`](../backend/import-worker.ts)
- [`../backend/export.ts`](../backend/export.ts)

Voir aussi [05-api.md](05-api.md) pour les contrats HTTP et [04-base-de-donnees.md](04-base-de-donnees.md) pour le schéma.
