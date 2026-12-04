# DocAgent

Application web d'édition de documents : saisie ou import, analyse, corrections proposées avec validation humaine, vérification de cohérence, synthèse, historique et export. Interface en français, anglais et arabe (RTL).

Le frontend React et l'API Express peuvent être installés **ensemble pour le développement** ou **séparément pour le déploiement**. La clé Groq reste exclusivement côté backend.

## Démarrer le projet en local

Prérequis : **Node.js 22.13 ou plus récent**, npm, Docker pour PostgreSQL local et trois ports libres (5173 pour le site, 3001 pour l'API, 55432 pour PostgreSQL).

```bash
npm ci
docker compose -f backend/compose.yaml up -d --wait
cp backend/.env.example backend/.env
```

Si `backend/.env` existe déjà, remplacer `DATABASE_PATH` par `DATABASE_URL=postgresql://docagent:docagent_dev_only@127.0.0.1:55432/docagent`. Ce mot de passe est **réservé au PostgreSQL local de développement**. Dans `backend/.env`, renseigner `GROQ_API_KEY` et `GROQ_MODEL` avec une clé et un modèle disponibles dans votre compte Groq. Ne jamais mettre une vraie clé ou une URL de production dans Git. Sans Groq, l'édition, les imports et les exports fonctionnent, mais les actions assistées ne sont pas disponibles.

```bash
npm run dev
```

Ouvrir **http://localhost:5173**, créer un compte, puis saisir un document ou essayer un exemple fictif. Vite transmet automatiquement les requêtes `/api` au backend local. Pour utiliser un backend sur un autre port, créer `frontend/.env` à partir de `frontend/.env.example` et modifier `DOCAGENT_BACKEND_URL`.

## Structure

```text
DocAgent/
├── frontend/              Application React/Vite autonome
│   ├── src/               Interface, traductions, styles et types de l'API
│   ├── examples/          Exemples fictifs utilisés par l'interface
│   ├── package.json
│   └── package-lock.json
├── backend/               API Express autonome
│   ├── shared/            Types et utilitaires du contrat avec le frontend
│   ├── assets/fonts/      Police nécessaire aux exports PDF
│   ├── compose.yaml        PostgreSQL local pour les tests et le développement
│   ├── .env.example       Variables serveur à configurer
│   ├── package.json
│   └── package-lock.json
├── e2e/                   Tests navigateur
├── scripts/               Infrastructure des tests
├── documentation/         Documentation technique
├── documentation/         Documentation détaillée du projet
└── package.json           Commandes communes (workspaces npm)
```

Le frontend possède aussi ses propres types dans `frontend/src/shared/` : chaque application peut ainsi être déployée sans copier l'autre dossier. `npm run check:shared` vérifie que les copies du contrat restent identiques. Les fichiers `.env`, les anciennes bases SQLite, `node_modules/`, les builds `dist/` et les résultats de tests sont ignorés par Git.

## Pourquoi ces technologies ?

| Technologie | Rôle et raison du choix |
| --- | --- |
| **React + TypeScript** | Interface interactive pour éditer le document, examiner les propositions et contrôler les données échangées avec l'API. |
| **Vite** | Développement local rapide et compilation d'un site statique déployable indépendamment du serveur. |
| **Express + Node.js** | API pour l'authentification, les fichiers et les appels Groq ; les secrets restent sur le serveur. |
| **PostgreSQL (`pg`)** | Base relationnelle indépendante du service Render : comptes, sessions, documents, versions et résultats persistent lors des redéploiements du backend. |
| **Groq** | Fournisseur des traitements documentaires ; les réponses sont vérifiées avant de proposer une modification, jamais appliquée sans validation. |
| **Playwright** | Vérification des parcours complets dans un navigateur, en complément des tests unitaires. |

## Déployer le frontend et le backend séparément

**Backend** — choisir `backend/` comme dossier racine du service Node :

```bash
npm ci --omit=dev
npm start
```

Créer une instance PostgreSQL gérée sur Render et définir dans le service backend sa **`DATABASE_URL` interne** (secret), ainsi que `GROQ_API_KEY`, `GROQ_MODEL`, `NODE_ENV=production` et `APP_ORIGIN=https://votre-site.example` (origine exacte du site, sans slash final). Le serveur écoute sur `PORT` fourni par l'hébergeur et sur `0.0.0.0` en production. Aucun disque persistant n'est requis pour le service Node, **mais la base PostgreSQL doit elle-même être durable et sauvegardée**. L'API expose `/api/health` et refuse de démarrer si la connexion à PostgreSQL échoue.

**Frontend** — choisir `frontend/` comme dossier racine de la compilation :

```bash
npm ci
npm run build
```

Sur Vercel, définir le répertoire racine `frontend`, la sortie `dist` et la variable `RENDER_BACKEND_ORIGIN=https://votre-service.onrender.com` (URL **publique HTTPS** du backend, sans `/api`). `frontend/vercel.mjs` réécrit `/api/*` vers Render et les routes SPA vers `index.html`. Le navigateur reste sur la même origine HTTPS, indispensable aux sessions par cookie `SameSite=Strict`. Le proxy Vite est réservé au développement.

Instructions spécifiques : [`frontend/README.md`](frontend/README.md) et [`backend/README.md`](backend/README.md). La configuration Vercel nécessite l'URL publique réelle du backend et le backend nécessite l'origine HTTPS réelle du frontend ; aucun déploiement distant n'a été testé ici.

## Vérifier le projet

Depuis la racine :

```bash
npm test
npm run build
npm run test:e2e
```

`npm test` vérifie les contrats, imports, exports et parcours serveur/client ; `npm run test:e2e` exécute les parcours dans Chrome avec un fournisseur simulé, **sans utiliser une vraie clé Groq**. Les appels réels dépendent d'une clé et du quota du compte ; `npm run test:groq` est séparé et consomme du quota.

Les tests HTTP et navigateur créent puis suppriment **leurs propres bases PostgreSQL** sur l'instance locale du `compose.yaml` ; ils ne touchent pas `DATABASE_URL` de l'application. Une autre instance de test peut être choisie avec `TEST_DATABASE_URL`. L'ancien fichier SQLite n'est **pas supprimé**. Si vous souhaitez transférer son contenu vers une base PostgreSQL **vide**, faire une sauvegarde puis lancer depuis `backend/` : `npm run migrate:sqlite -- /chemin/absolu/docagent.sqlite`. La migration est transactionnelle et refuse d'écraser une base non vide.

## Limites à connaître

- Les fichiers importés sont exploités comme du texte : pas d'OCR pour les PDF scannés ni de reproduction exacte des images, graphiques et mises en page Office.
- Le contrôle de cohérence porte sur le contenu fourni, pas sur une recherche ou une vérification de faits externes. Relire les propositions avant acceptation.
- L'application ne chiffre pas elle-même les documents avant stockage : vérifier les protections, sauvegardes et droits de la base PostgreSQL hébergée. Ce dépôt reste une **démonstration du défi**, pas une plateforme auditée pour des documents sensibles.
