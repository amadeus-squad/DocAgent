# 10 — Développement et tests

## 1. Prérequis

| Outil | Version / condition | Remarque |
| --- | --- | --- |
| Node.js | `>=22.13` | Runtime du backend et des outils |
| npm | fourni avec Node | Workspaces npm |
| Docker + Compose | instance PostgreSQL 17 locale | Application et bases de tests isolées |
| Chrome | canal `chrome` | Uniquement pour les tests Playwright |
| Groq | clé et modèle | Uniquement pour les actions IA et `test:groq` |

PostgreSQL doit être disponible pour démarrer le backend et exécuter les tests HTTP/navigateur ; Docker Compose fournit l'instance locale.

## 2. Installation

Depuis la racine :

```bash
npm ci
docker compose -f backend/compose.yaml up -d --wait
```

Le dépôt utilise les workspaces `frontend` et `backend`. Le fichier `package-lock.json` verrouille l'ensemble ; chaque application a également son propre lockfile pour les déploiements indépendants.

> Si `npm run dev` ou le build signale que `@fontsource/inter` ou `@fontsource/ibm-plex-sans-arabic` est introuvable, exécuter `npm install` à la racine : ces paquets sont déclarés dans `frontend/package.json` et verrouillés, mais peuvent manquer dans un `node_modules` antérieur à leur ajout.

## 3. Configuration

### Fichier d'environnement

```bash
cp backend/.env.example backend/.env
```

`backend/env.ts` charge **explicitement** `backend/.env`, quel que soit le répertoire de lancement.

```dotenv
GROQ_API_KEY=votre_cle
GROQ_MODEL=identifiant_exact_du_modele
PORT=3001
APP_ORIGIN=http://localhost:5173,http://127.0.0.1:5173
DATABASE_URL=postgresql://docagent:docagent_dev_only@127.0.0.1:55432/docagent
NODE_ENV=development
```

### Variables

| Variable | Défaut | Rôle | Précautions |
| --- | --- | --- | --- |
| `GROQ_API_KEY` | vide | Clé Groq | Jamais commitée ni exposée au navigateur |
| `GROQ_MODEL` | vide | Identifiant exact du modèle | Doit supporter le mode JSON |
| `PORT` | `3001` | Port HTTP du backend | Fourni par Render en production |
| `APP_ORIGIN` | `http://localhost:5173,http://127.0.0.1:5173` | Origines autorisées pour les écritures | Correspondance exacte, séparateur virgule |
| `DATABASE_URL` | aucun (obligatoire) | Chaîne de connexion PostgreSQL | URL locale dans `.env.example`, URL interne de la base Render en production ; ne pas exposer |
| `TEST_DATABASE_URL` | base Docker locale | Base administratrice de tests | Crée des bases distinctes ; ne jamais utiliser une URL de production |
| `NODE_ENV` | `development` | Mode d'exécution | `production` active le cookie `Secure` |
| `GROQ_BASE_URL` | non défini | Base URL lue par le SDK Groq | Non listé dans `.env.example` ; réservé aux tests locaux |

### Points importants

- `APP_ORIGIN` ne doit pas contenir de slash final, de chemin ni de `*`.
- En production, `APP_ORIGIN` doit contenir l'origine publique réelle.
- `NODE_ENV=production` sans HTTPS empêche le navigateur d'envoyer le cookie `Secure`.
- Le proxy Vite utilise `DOCAGENT_BACKEND_URL` depuis `frontend/.env` (défaut `http://127.0.0.1:3001`) ; cette variable n'est pas injectée dans le bundle.
- `GROQ_BASE_URL` est une variable du SDK, pas une variable DocAgent. Les tests E2E l'utilisent pour pointer vers un faux fournisseur local ; `test:groq` refuse une valeur différente de `https://api.groq.com`.

## 4. Développement

```bash
npm run dev
```

Cette commande lance en parallèle :

- `tsx watch index.ts` dans `backend/` ;
- `vite --host 127.0.0.1` dans `frontend/`.

| Service | URL | Détail |
| --- | --- | --- |
| Frontend | `http://127.0.0.1:5173` | Port fixe, `strictPort: true` |
| Backend | `http://127.0.0.1:3001` | Écoute uniquement en local |
| Proxy | `/api` → backend | Erreur proxy traduite en `503 BACKEND_UNREACHABLE` |

Ouvrir `http://127.0.0.1:5173`. `http://localhost:5173` est aussi autorisé par défaut, mais le serveur Vite est lié à `127.0.0.1`.

### Lancer les parties séparément

```bash
npm run dev --workspace backend
```

```bash
npm run dev --workspace frontend
```

### Sans configuration Groq

Tout fonctionne sauf les actions IA :

- comptes, sessions et documents ;
- imports ;
- versions et historique ;
- exports ;
- interface, langues et responsive.

`POST /run` renvoie `503` avec le message de configuration.

## 5. Base de données locale

`docker compose -f backend/compose.yaml up -d --wait` expose PostgreSQL sur `127.0.0.1:55432`. Le backend initialise ses tables au démarrage ; il refuse de démarrer si `DATABASE_URL` manque ou si la base est inaccessible. Pour arrêter le conteneur sans effacer les données : `docker compose -f backend/compose.yaml down` (ne pas ajouter `-v`). Les tests créent leurs propres bases et ne modifient pas la base applicative `docagent`.

L'ancien fichier `backend/data/docagent.sqlite` reste inchangé. Pour transférer ses données vers une base PostgreSQL **vide**, voir [04-base-de-donnees.md](04-base-de-donnees.md). Ne pas effacer le fichier source avant d'avoir vérifié l'import.

## 6. Vérifications rapides

### TypeScript

```bash
npx tsc --noEmit -p backend/tsconfig.json
npx tsc --noEmit -p frontend/tsconfig.json
```

La configuration est `strict: true` des deux côtés. Le build frontend exécute aussi `tsc --noEmit`.

### Santé du backend

```bash
curl http://127.0.0.1:3001/api/health
```

```json
{
  "status": "ok",
  "groqConfigured": true
}
```

### Parcours HTTP minimal

Les écritures exigent `Origin`. Exemple avec un cookie jar :

```bash
curl -i -c /tmp/docagent.cookies \
  -H 'Origin: http://127.0.0.1:5173' \
  -H 'Content-Type: application/json' \
  -d '{"email":"test@example.com","password":"mot-de-passe-123"}' \
  http://127.0.0.1:3001/api/auth/register
```

```bash
curl -s -b /tmp/docagent.cookies \
  -H 'Origin: http://127.0.0.1:5173' \
  -H 'Content-Type: application/json' \
  -d '{"title":"Test","content":"Contenu de test."}' \
  http://127.0.0.1:3001/api/documents
```

```bash
curl -s -b /tmp/docagent.cookies \
  -H 'Origin: http://127.0.0.1:5173' \
  -H 'Content-Type: application/json' \
  -d '{"title":"Test","content":"Contenu de test.","format":"pdf"}' \
  -o /tmp/test.pdf \
  http://127.0.0.1:3001/api/export
```

Sans `Origin`, la réponse est `403`. Sans cookie, les routes documentaires renvoient `401`.

## 7. Stratégie de test

```mermaid
flowchart TB
  A[Tests déterministes<br/>npm test] --> B[Backend: 34 tests]
  A --> C[Frontend: 7 tests]
  D[Tests navigateur<br/>npm run test:e2e] --> E[10 scénarios Playwright]
  E --> F[Frontend + backend réels]
  E --> G[Fournisseur Groq simulé local]
  H[Tests réseau réels<br/>npm run test:groq] --> I[11 scénarios Groq]
  I --> J[Quota réel + revue humaine]
```

| Niveau | Commande | Dépendances | Ce que cela prouve |
| --- | --- | --- | --- |
| Unitaire et intégration | `npm test` | Node + PostgreSQL local | Contrats, parseurs, API, versions, sécurité de base |
| Navigateur | `npm run test:e2e` | Chrome + PostgreSQL local | Parcours utilisateur complet avec IA simulée |
| Réseau réel | `npm run test:groq` | Clé Groq + quota | Comportement d'un vrai modèle, sans garantie sémantique |

## 8. Tests déterministes

```bash
npm test
```

Exécute **backend puis frontend** :

```json
{
  "test": "npm run test --workspace backend && npm run test --workspace frontend"
}
```

### Backend

`tsx --test *.test.ts` exécute les fichiers à la racine de `backend/` :

| Fichier | Couverture |
| --- | --- |
| `api.test.ts` | Inscription, connexion, isolation, versions, import, export, Origin, rate limit |
| `agents.test.ts` | Prompts, schémas, contrats, réparation, grounding, sélection, erreurs fournisseur |
| `text.test.ts` | Passage unique, arabe, preuves inventées, structures invalides, tableaux |
| `import.test.ts` | Tous les formats annoncés, tableaux, ancien PPT, refus, worker isolé |
| `export.test.ts` | Tous les formats, tables reconstruites, format non supporté |
| `features.test.ts` | Cinq actions HTTP via le SDK Groq et un fournisseur **local simulé**, imports TXT/PDF/DOCX |
| `migrate-sqlite.test.ts` | Import SQLite en lecture seule, refus d'une seconde importation |

Les tests d'API démarrent un vrai processus backend avec une base PostgreSQL temporaire distincte (via `backend/test-db.ts`) et `GROQ_API_KEY` vide. Les tests d'import/export utilisent de vrais fichiers de test et les parseurs réels.

### Frontend

`tsx --test src/*.test.ts` exécute :

| Fichier | Couverture |
| --- | --- |
| `api.test.ts` | JSON valide, 429 texte, page HTML inattendue, erreurs backend, proxy inaccessible |
| `document-title.test.ts` | Titre depuis la première ligne, marqueurs Markdown, longueur bornée |

### Résultat attendu

```text
# backend
34 tests passés

# frontend
7 tests passés
```

Le décompte exact peut évoluer avec les ajouts ; les tests ne doivent pas être considérés comme une preuve de qualité sémantique du modèle.

## 9. Tests navigateur

```bash
npm run test:e2e
```

### Configuration

- Playwright, `channel: "chrome"` ;
- `baseURL: http://127.0.0.1:5175` ;
- un seul worker, pas de parallélisme complet ;
- timeout de 45 s ;
- capture d'écran en cas d'échec ;
- trace conservée en cas d'échec ;
- serveur lancé par `scripts/e2e-servers.ts`.

Le script E2E :

- crée une base PostgreSQL temporaire sur l'instance configurée pour les tests ;
- lance un backend sur `19319` ;
- lance un frontend sur `5175` ;
- lance un second frontend sur `5176` avec un backend fermé ;
- démarre un faux fournisseur Groq local ;
- supprime la base temporaire à la fin.

Il ne touche ni à `backend/.env`, ni à la base de développement, ni au quota Groq.

### Dix scénarios

1. Inscription, saisie, édition, exports, historique, imports, langues, suppression et reconnexion.
2. Cinq fonctions, acceptation/refus, exports de synthèse et chat (IA simulée).
3. Conversation documentaire conservée après rechargement (IA simulée).
4. Réponse `429` en texte brut affichée comme limite de débit, pas comme panne.
5. Backend absent au démarrage : erreur visible.
6. Mobile et saisie arabe.
7. Navigation mobile à 320, 390 et 768 px.
8. Proxy Vite réel avec port backend fermé : JSON `BACKEND_UNREACHABLE`.
9. Correction ciblée et annulation préservant le reste du texte (IA simulée).
10. Design n°4 fixe et titres automatiques modifiables.

### Prérequis

- Chrome installé et accessible via le canal `chrome` ;
- dépendances frontend installées, notamment `@fontsource` ;
- ports `5175`, `5176`, `19319` et `55432` libres (ou `TEST_DATABASE_URL` vers une autre instance).

En cas d'échec de démarrage, consulter `test-results/` et `playwright-report/`. Ces dossiers sont ignorés par Git.

## 10. Tests réels Groq

```bash
npm run test:groq
```

Cette commande appelle réellement Groq avec des documents fictifs. Elle **consomme le quota** et **écrit** :

- `docs/GROQ_TESTS.md` ;
- `docs/groq-live-results.json`.

Ne pas la lancer si ces fichiers ne doivent pas être modifiés.

### Onze scénarios

1. `analyze` en français ;
2. `correct` en français ;
3. `verify` en français ;
4. `structure` en français ;
5. `summarize` en français ;
6. correction ciblée avec sélection ;
7. analyse en arabe ;
8. synthèse en anglais ;
9. document contenant une instruction malveillante ;
10. simplification ;
11. conversation documentaire.

### Comportement

- refuse de démarrer sans `GROQ_API_KEY` ou `GROQ_MODEL` ;
- refuse un `GROQ_BASE_URL` autre que `https://api.groq.com` ;
- espace les appels de 30 secondes ;
- autorise au plus une nouvelle tentative après un `429`, si `Retry-After` est inférieur ou égal à 90 secondes ;
- arrête les scénarios restants après une erreur de configuration ou de quota ;
- conserve les réponses même en cas d'échec sémantique pour une revue humaine ;
- ne considère jamais un test bloqué comme réussi.

Les assertions vérifient des propriétés précises (faits conservés, contradiction détectée, budget manquant, dates non résolues, sélection respectée), mais **ne remplacent pas une lecture humaine**.

## 11. Build et production

```bash
npm run build
```

Le script racine exécute :

1. `tsc --noEmit` dans `backend/` ;
2. `tsc --noEmit && vite build` dans `frontend/`.

Le backend n'est **pas compilé en JavaScript** : `npm start` utilise `tsx index.ts`. Le build produit uniquement `frontend/dist/`, ignoré par Git.

```bash
npm start
```

- initialise PostgreSQL, puis démarre Express sur `127.0.0.1:${PORT}` en local (ou `0.0.0.0` en production) ;
- expose uniquement les routes `/api`, sans servir les fichiers du frontend.

En production :

```bash
NODE_ENV=production npm start
```

Sur Render, définir `DATABASE_URL` (URL **interne** PostgreSQL), `APP_ORIGIN` (origine HTTPS Vercel), `NODE_ENV=production` et les secrets Groq. Vercel publie le frontend et réécrit `/api` vers l'URL **publique HTTPS** du service Render. `NODE_ENV=production` active le cookie `Secure`.

### Absence de scripts

Il n'y a pas de script `lint`, `format` ou `typecheck` dédié. Utiliser les commandes `tsc` ci-dessus et respecter le style existant. Le build frontend effectue déjà le typecheck.

## 12. Ajouter un test

### Backend

- créer `backend/mon-sujet.test.ts` ;
- utiliser `node:test` et `node:assert/strict` ;
- le script `tsx --test *.test.ts` le prendra automatiquement ;
- pour un test HTTP, démarrer un processus avec une base temporaire et un port libre, comme `api.test.ts`.

### Frontend

- créer `frontend/src/mon-sujet.test.ts` ;
- utiliser `node:test` ;
- le script `tsx --test src/*.test.ts` le prendra automatiquement ;
- ne pas dépendre d'un DOM complet sans harnais dédié : les tests frontend actuels ciblent des fonctions pures et le client HTTP.

### E2E

- ajouter un `test(...)` dans `e2e/docagent.spec.ts` ;
- utiliser les fixtures et le fournisseur simulé de `scripts/e2e-servers.ts` ;
- privilégier les rôles et libellés accessibles ;
- ne pas dépendre de données utilisateur réelles.

## 13. Vérifications effectuées pour cette documentation

| Vérification | Résultat | Date |
| --- | --- | --- |
| `npm test` | 34 tests backend + 7 tests frontend réussis avec PostgreSQL local | 4 décembre 2026 |
| `npm run build` | vérification TypeScript et build Vite réussis | 4 décembre 2026 |
| `npm run test:e2e` | 10 scénarios réussis avec PostgreSQL local et fournisseur Groq simulé | 4 décembre 2026 |
| `npm run test:groq` | non relancé : clé et quota réel nécessaires | 4 décembre 2026 |
| Render/Vercel | non déployés ni testés, URL et services de l'utilisateur requis | 4 décembre 2026 |

### Limites de cette vérification

- La base Render réelle et le routage HTTPS Vercel → Render ne peuvent être vérifiés sans les services et URL de l'utilisateur.
- Les tests navigateur utilisent un fournisseur Groq simulé ; les réponses réelles du fournisseur n'ont pas été retestées pendant la migration.

## 14. Dépannage

| Symptôme | Cause probable | Action |
| --- | --- | --- |
| `EADDRINUSE` sur 3001 | Backend déjà lancé | Arrêter l'instance ou changer `PORT` |
| Vite refuse de démarrer | Port 5173 occupé (`strictPort`) | Libérer le port |
| `BACKEND_UNREACHABLE` | Backend arrêté ou mauvaise cible | Lancer `npm run dev`, vérifier `DOCAGENT_BACKEND_URL` |
| Backend ne démarre pas | `DATABASE_URL` absente ou PostgreSQL inaccessible | Démarrer Compose et vérifier la connexion configurée |
| `403 Origine non autorisée` | `Origin` absent ou différent | Ajouter l'origine exacte à `APP_ORIGIN`, redémarrer |
| Cookie non conservé | `NODE_ENV=production` sans HTTPS | Utiliser HTTPS ou développement |
| `503 GROQ_CONFIG` | Clé ou modèle vide | Compléter `backend/.env` |
| `502` IA | Modèle incompatible JSON, réponse invalide | Vérifier `GROQ_MODEL` et réessayer |
| `429` IA | Quota Groq ou limite 6/min | Attendre |
| `429 IMPORT_BUSY` | Deux imports déjà en cours | Réessayer |
| `ExperimentalWarning` pendant la migration | `node:sqlite` lit uniquement l'ancien fichier | Avertissement attendu pour cet outil |
| `@fontsource` introuvable | `node_modules` obsolète | `npm install` |
| E2E ne trouve pas Chrome | Canal `chrome` absent | Installer Chrome ou adapter la configuration |
| Base de tests inaccessible | PostgreSQL local arrêté ou `TEST_DATABASE_URL` incorrecte | Démarrer Compose ou vérifier l'instance de test |

## 15. Fichiers sources

- [`../package.json`](../package.json)
- [`../backend/package.json`](../backend/package.json)
- [`../frontend/package.json`](../frontend/package.json)
- [`../backend/.env.example`](../backend/.env.example)
- [`../backend/env.ts`](../backend/env.ts)
- [`../playwright.config.ts`](../playwright.config.ts)
- [`../scripts/e2e-servers.ts`](../scripts/e2e-servers.ts)
- [`../e2e/docagent.spec.ts`](../e2e/docagent.spec.ts)
- [`../backend/live-groq.ts`](../backend/live-groq.ts)

Voir aussi [02-backend.md](02-backend.md), [03-frontend.md](03-frontend.md) et [08-securite.md](08-securite.md).
