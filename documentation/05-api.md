# 05 — Référence API

## 1. Conventions générales

- **Base URL** : `/api`.
- **Format** : JSON UTF-8, sauf `POST /api/import` (`multipart/form-data`) et `POST /api/export` (réponse binaire).
- **Authentification** : cookie `docagent_session`, posé par l'inscription ou la connexion.
- **Origine** : toute méthode autre que `GET`, `HEAD` et `OPTIONS` doit envoyer un en-tête `Origin` présent dans `APP_ORIGIN`.
- **Cache** : les réponses `/api` portent `Cache-Control: no-store`.
- **Erreurs** : objet JSON `{ "error": "message", "code": "CODE", "details": [...] }`. `code` et `details` sont optionnels.
- **Limitation** : les dépassements renvoient `429` avec le code `RATE_LIMITED` pour le limiteur global, sauf le verrou d'analyse qui renvoie un message dédié sans code.

### En-tête d'origine

Exemple d'écriture depuis le frontend local :

```http
Origin: http://localhost:5173
```

Une requête `POST`, `PUT` ou `DELETE` sans `Origin`, ou avec une origine non configurée, est refusée en `403` avant même la vérification de session.

### Client non-navigateur

`curl` doit envoyer explicitement `Origin` et conserver le cookie :

```bash
curl -c cookies.txt -H 'Origin: http://localhost:5173' \
  -H 'Content-Type: application/json' \
  -d '{"email":"demo@example.test","password":"mot-de-passe-de-demonstration"}' \
  http://127.0.0.1:3001/api/auth/register
```

Les valeurs ci-dessus sont fictives et ne doivent pas être réutilisées comme secrets.

## 2. Limites de débit

| Portée | Fenêtre | Limite | Clé |
| --- | --- | --- | --- |
| Global `/api` | 60 s | 120 requêtes | IP (comportement par défaut d'`express-rate-limit`) |
| Inscription / connexion | 15 min | 25 requêtes | IP |
| Action IA | 60 s | 6 requêtes | `user.id` |
| Import | 60 s | 20 requêtes | `user.id` |
| Export | 60 s | 30 requêtes | `user.id` |

Le verrou d'analyse autorise **une seule action IA simultanée par utilisateur**. Une seconde requête pendant l'exécution renvoie `429` avec un message spécifique, sans code `RATE_LIMITED`.

Les limiteurs et le verrou sont en mémoire : ils ne sont pas partagés entre plusieurs instances backend.

## 3. Codes et statuts

### Statuts HTTP utilisés

| Statut | Usage |
| --- | --- |
| `200` | Succès (lecture, connexion, mise à jour, suppression, export, run) |
| `201` | Création d'un compte ou d'un document |
| `400` | Corps invalide, document vide, import invalide |
| `401` | Session absente ou invalide, identifiants incorrects |
| `403` | Origine non autorisée |
| `404` | Document ou route inconnue |
| `409` | E-mail déjà utilisé, conflit de version |
| `422` | Sélection IA invalide, délai d'import |
| `429` | Limite de débit, analyse déjà en cours, quota Groq |
| `500` | Erreur interne non catégorisée |
| `502` | Réponse IA inexploitable ou configuration Groq refusée par le fournisseur |
| `503` | Configuration Groq absente ; proxy Vite si le backend est injoignable |

### Codes applicatifs

| Code | Origine | Signification |
| --- | --- | --- |
| `RATE_LIMITED` | Backend | Limiteur global, auth, IA, import ou export |
| `BACKEND_UNREACHABLE` | Proxy Vite | Le backend ne répond pas |
| `UNSUPPORTED_FORMAT` | Import | Extension non prise en charge |
| `INVALID_FILE` | Import | Fichier corrompu, incohérent ou illisible |
| `ENCRYPTED_FILE` | Import | Fichier chiffré ou protégé |
| `FILE_TOO_LARGE` | Extraction | Garde interne si le buffer dépasse 8 Mo ; un upload HTTP trop gros est refusé avant par multer, sans ce code |
| `ARCHIVE_LIMIT` | Import | Archive trop volumineuse ou trop complexe |
| `TEXT_LIMIT` | Import | Texte extrait supérieur à 40 000 caractères ou limites de feuilles dépassées |
| `EMPTY_FILE` | Import | Aucun texte exploitable |
| `UNSAFE_XML` | Import | DTD ou entité XML personnalisée |
| `IMPORT_TIMEOUT` | Import | Extraction supérieure à 15 s |
| `IMPORT_BUSY` | Import | Deux imports déjà en cours |
| `GROQ_CONFIG` | Backend | `GROQ_API_KEY` ou `GROQ_MODEL` absent |
| `AI_SELECTION` | Backend | Sélection ambiguë ou modification hors sélection |
| `AI_FORMAT` | Backend | Réponse non JSON, vide ou tronquée |
| `AI_GROUNDING` | Backend | Citation inventée, passage non unique, chevauchement |
| `AI_CONTRACT` | Backend | Contrat de tâche non respecté |

Côté client, `api.ts` utilise aussi `NETWORK_ERROR`, `INVALID_RESPONSE` et `HTTP_ERROR` ; ces codes ne sont pas émis par le backend.

## 4. Santé

### `GET /api/health`

- **Authentification** : aucune.
- **Origine** : non requise (GET).
- **Réponse 200** :

```json
{
  "status": "ok",
  "groqConfigured": false
}
```

`groqConfigured` vaut `true` si `GROQ_API_KEY` et `GROQ_MODEL` sont non vides. Aucune valeur de clé n'est exposée.

- **Erreurs** : `429` si le limiteur global est dépassé.

## 5. Authentification

### `POST /api/auth/register`

- **Corps** :

```json
{
  "email": "utilisateur@example.test",
  "password": "mot-de-passe-de-demonstration"
}
```

- `email` : chaîne valide, trim, minuscules, 254 caractères maximum.
- `password` : 10 à 128 caractères, **72 octets UTF-8 maximum**.

- **Réponse 201** :

```json
{
  "id": "8f0d5f4e-5f1a-4a4e-9a8f-2f0f0f0f0f0f",
  "email": "utilisateur@example.test"
}
```

Un cookie `docagent_session` est posé.

- **Erreurs** :
  - `400` : corps invalide, avec `details[]` ;
  - `403` : origine absente ou refusée ;
  - `409` : e-mail déjà utilisé (message générique) ;
  - `429` : limite d'authentification.

### `POST /api/auth/login`

- **Corps** : identique à l'inscription.
- **Réponse 200** : `{ "id": "...", "email": "..." }` + cookie.
- **Erreurs** : `400`, `401` (identifiants incorrects), `403`, `429`.

### `GET /api/auth/me`

- **Authentification** : cookie requis.
- **Réponse 200** : `{ "id": "...", "email": "..." }`.
- **Erreurs** : `401`.

### `POST /api/auth/logout`

- **Authentification** : cookie requis.
- **Origine** : requise.
- **Réponse 200** : `{ "ok": true }`.
- **Effet** : supprime la session courante et efface le cookie.
- **Erreurs** : `401`, `403`.

## 6. Documents

### Objet `Document`

```json
{
  "id": "0d6a1c3e-8b2f-4a7e-a9d1-4a6c2b8e9f10",
  "title": "Rapport d'atelier",
  "content": "Texte du document…",
  "version": 3,
  "updated_at": "2026-12-04T10:15:30.000Z",
  "source_format": "docx"
}
```

`source_format` peut être `null` pour un document saisi manuellement.

### `GET /api/documents`

- **Authentification** : cookie requis.
- **Réponse 200** : tableau de `Document`, trié par `updated_at` décroissant.
- **Remarque** : le contenu complet de chaque document est inclus.
- **Erreurs** : `401`.

### `POST /api/documents`

- **Corps** :

```json
{
  "title": "Rapport d'atelier",
  "content": "Texte du document…",
  "source_format": "docx"
}
```

- `title` : 1 à 160 caractères après trim ;
- `content` : 40 000 caractères maximum ;
- `source_format` : optionnel, avec ou sans point initial ; doit appartenir aux 16 extensions d'import.

- **Réponse 201** : `Document` avec `version: 1`.
- **Effet** : insertion du document et du snapshot de version 1 dans une transaction.
- **Erreurs** : `400`, `401`, `403`.

### `PUT /api/documents/:id`

- **Corps** :

```json
{
  "title": "Rapport d'atelier — version finale",
  "content": "Texte mis à jour…",
  "version": 3
}
```

- **Réponse 200** : `Document` avec `version` incrémentée.
- **Effet** : mise à jour et snapshot de la nouvelle version dans une transaction.
- **Erreurs** :
  - `400` : corps invalide ;
  - `401` ;
  - `403` ;
  - `404` : document absent ou non possédé ;
  - `409` : version obsolète.

### `DELETE /api/documents/:id`

- **Réponse 200** : `{ "ok": true }`.
- **Effet** : suppression du document, de ses versions et de ses runs par cascade.
- **Erreurs** : `401`, `403`, `404`.

### `GET /api/documents/:id/versions`

- **Réponse 200** : tableau trié par version décroissante :

```json
[
  {
    "version": 3,
    "title": "Rapport d'atelier — version finale",
    "content": "Texte mis à jour…",
    "created_at": "2026-12-04T10:15:30.000Z"
  }
]
```

- **Erreurs** : `401`, `404`.

### `GET /api/documents/:id/runs`

- **Réponse 200** : 20 derniers résultats :

```json
[
  {
    "id": "b0e4a6c8-6e2f-4b8b-9a2a-0c3d5e7f9a1b",
    "action": "verify",
    "document_version": 3,
    "result": {
      "summary": "Aucune incohérence détectée.",
      "issues": [],
      "suggestions": []
    },
    "request": "",
    "created_at": "2026-12-04T10:20:00.000Z"
  }
]
```

Le champ interne `userRequest` est retiré de `result` et renvoyé sous le nom `request`.

- **Erreurs** : `401`, `404`.

## 7. Action IA

### `POST /api/documents/:id/run`

- **Corps** :

```json
{
  "action": "verify",
  "language": "fr",
  "version": 3,
  "request": "Concentre-toi sur les dates.",
  "selection": ""
}
```

| Champ | Contrainte |
| --- | --- |
| `action` | `analyze`, `correct`, `verify`, `structure`, `simplify`, `summarize`, `chat` |
| `language` | `fr`, `en`, `ar` |
| `version` | entier positif, doit correspondre à la version courante |
| `request` | chaîne, 2 000 caractères maximum, défaut `""` |
| `selection` | chaîne, 40 000 caractères maximum, défaut `""` ; doit exister dans le document |

- **Réponse 200** :

```json
{
  "id": "4f2a8c1e-7b3d-4e6a-8c9f-1a2b3c4d5e6f",
  "action": "verify",
  "document_version": 3,
  "result": {
    "summary": "…",
    "issues": [],
    "suggestions": []
  },
  "request": "Concentre-toi sur les dates.",
  "created_at": "2026-12-04T10:20:00.000Z"
}
```

Le contenu exact de `result` dépend de l'action : `analysis`, `structuredDocument` ou `synthesis` peuvent s'y ajouter.

- **Erreurs** :
  - `400` : document vide ;
  - `401` ;
  - `403` ;
  - `404` ;
  - `409` : version obsolète avant ou après l'analyse ;
  - `422` : sélection invalide ou modification hors sélection ;
  - `429` : limite IA, analyse déjà en cours ou quota Groq ;
  - `502` : réponse IA invalide ou identifiants/modèle refusés ;
  - `503` : `GROQ_CONFIG`.

Le détail du pipeline est dans [06-pipeline-ia.md](06-pipeline-ia.md).

## 8. Import

### `POST /api/import`

- **Content-Type** : `multipart/form-data`.
- **Champ** : `file` (un seul fichier).
- **Taille** : 8 Mo maximum.
- **Extensions** : `.pdf`, `.docx`, `.doc`, `.txt`, `.md`, `.xlsx`, `.xls`, `.csv`, `.pptx`, `.ppt`, `.odt`, `.ods`, `.rtf`, `.html`, `.htm`, `.xml`.

Exemple :

```bash
curl -b cookies.txt -H 'Origin: http://localhost:5173' \
  -F 'file=@./document.pdf' \
  http://127.0.0.1:3001/api/import
```

- **Réponse 200** :

```json
{
  "title": "document",
  "content": "Texte extrait…",
  "format": "pdf",
  "warnings": [
    "PDF : seules les couches de texte sont lues ; images et scans sans OCR ne sont pas analysés / Text layer only; images and scans are not read."
  ]
}
```

- **Erreurs** :
  - `400` : `UNSUPPORTED_FORMAT`, `INVALID_FILE`, `ENCRYPTED_FILE`, `ARCHIVE_LIMIT`, `TEXT_LIMIT`, `EMPTY_FILE`, `UNSAFE_XML` ;
  - `401` ;
  - `403` ;
  - `422` : `IMPORT_TIMEOUT` ;
  - `429` : `IMPORT_BUSY` ou limite d'import.

Un fichier dépassant 8 Mo est refusé par multer avant l'extraction : la réponse est un `400` générique, sans code. Le code `FILE_TOO_LARGE` est une garde interne de l'extracteur, normalement inatteignable par HTTP.

Le champ `warnings` est informatif : il doit être affiché à l'utilisateur, car l'extraction peut perdre la mise en forme, les images ou les formules.

## 9. Export

### `POST /api/export`

- **Corps** :

```json
{
  "title": "Rapport d'atelier",
  "content": "Texte à exporter…",
  "format": "pdf"
}
```

- **Formats serveur** : `pdf`, `docx`, `doc`, `txt`, `md`, `xlsx`, `xls`, `csv`, `pptx`, `ppt`, `odt`, `ods`, `rtf`, `html`, `htm`, `xml`.
- **JSON** : **non accepté** par cette route. Il est généré côté navigateur.
- **Réponse 200** : fichier binaire avec :
  - `Content-Type` selon le format ;
  - `Content-Disposition: attachment; filename="…"; filename*=UTF-8''…` ;
  - `X-DocAgent-Format` : extension réellement produite ;
  - `X-DocAgent-Converted` : `1` si `.doc` → `.docx` ou `.ppt` → `.pptx`, sinon `0` ;
  - `X-Content-Type-Options: nosniff`.

- **Erreurs** :
  - `400` : corps invalide ou format hors énumération ;
  - `401` ;
  - `403` ;
  - `429` ;
  - `500` : erreur de génération non catégorisée.

Le nom de fichier produit est de la forme `titre-modifie.ext`. Les caractères non autorisés sont remplacés.

## 10. Route inconnue

Toute route `/api` non déclarée renvoie :

```json
{
  "error": "Route API introuvable / API route not found."
}
```

avec le statut `404`.

## 11. Exemple de parcours HTTP

```text
POST /api/auth/register        → 201 + cookie
GET  /api/documents            → 200 []
POST /api/documents            → 201 Document v1
POST /api/documents/:id/run    → 200 Run
PUT  /api/documents/:id        → 200 Document v2
GET  /api/documents/:id/versions → 200 [v2, v1]
POST /api/export               → 200 fichier
```

## 12. Fichiers sources

- [`../backend/index.ts`](../backend/index.ts)
- [`../backend/import-errors.ts`](../backend/import-errors.ts)
- [`../backend/shared/formats.ts`](../backend/shared/formats.ts)
- [`../frontend/src/api.ts`](../frontend/src/api.ts)
