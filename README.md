# DocAgent

Application web d'édition de documents : saisie ou import, analyse, corrections proposées avec validation humaine, vérification de cohérence, synthèse, historique et export. Interface en français, anglais et arabe (RTL).

Le frontend React et l'API Express peuvent être installés **ensemble pour le développement** ou **séparément pour le déploiement**. La clé Groq reste exclusivement côté backend.

## Démarrer le projet en local

Prérequis : **Node.js 22.13 ou plus récent**, npm et deux ports libres (5173 pour le site, 3001 pour l'API).

```bash
npm ci
cp backend/.env.example backend/.env
```

Dans `backend/.env`, renseigner `GROQ_API_KEY` et `GROQ_MODEL` avec une clé et un modèle disponibles dans votre compte Groq. Ne jamais mettre la clé dans le frontend ni dans Git. Sans ces variables, l'édition, les imports et les exports fonctionnent, mais les actions assistées ne sont pas disponibles.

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
│   ├── .env.example       Variables serveur à configurer
│   ├── package.json
│   └── package-lock.json
├── e2e/                   Tests navigateur
├── scripts/               Infrastructure des tests
├── docs/                  Rapports de vérification du défi
├── documentation/         Documentation détaillée du projet
└── package.json           Commandes communes (workspaces npm)
```

Le frontend possède aussi ses propres types dans `frontend/src/shared/` : chaque application peut ainsi être déployée sans copier l'autre dossier. `npm run check:shared` vérifie que les copies du contrat restent identiques. Les fichiers `.env`, les bases SQLite, `node_modules/`, les builds `dist/` et les résultats de tests sont ignorés par Git.

## Pourquoi ces technologies ?

| Technologie | Rôle et raison du choix |
| --- | --- |
| **React + TypeScript** | Interface interactive pour éditer le document, examiner les propositions et contrôler les données échangées avec l'API. |
| **Vite** | Développement local rapide et compilation d'un site statique déployable indépendamment du serveur. |
| **Express + Node.js** | API pour l'authentification, les fichiers et les appels Groq ; les secrets restent sur le serveur. Node.js 22 fournit SQLite sans serveur de base supplémentaire. |
| **SQLite** | Stockage simple des comptes, documents, versions et résultats pour cette démonstration ; un volume persistant est nécessaire en hébergement. |
| **Groq** | Fournisseur des traitements documentaires ; les réponses sont vérifiées avant de proposer une modification, jamais appliquée sans validation. |
| **Playwright** | Vérification des parcours complets dans un navigateur, en complément des tests unitaires. |

## Déployer le frontend et le backend séparément

**Backend** — choisir `backend/` comme dossier racine du service Node :

```bash
npm ci --omit=dev
npm start
```

Configurer dans les secrets de l'hébergeur `GROQ_API_KEY`, `GROQ_MODEL`, `NODE_ENV=production` et `APP_ORIGIN=https://votre-site.example` (origine exacte du site, sans slash final). Le serveur écoute sur `PORT` fourni par l'hébergeur et sur `0.0.0.0` en production. Monter un **volume persistant** pour `backend/data/` ou définir `DATABASE_PATH` vers un volume persistant : les comptes et documents seraient perdus si la base restait sur un disque éphémère. L'API expose `/api/health`.

**Frontend** — choisir `frontend/` comme dossier racine de la compilation :

```bash
npm ci
npm run build
```

Publier **`frontend/dist/`** sur l'hébergeur statique et prévoir une réécriture des routes du site vers `index.html`. Configurer un **reverse proxy `/api/*` vers le backend sous le même domaine HTTPS que le frontend**. C'est indispensable aux sessions par cookie `SameSite=Strict` : une adresse d'API distincte utilisée directement par le navigateur ne suffit pas. Le proxy Vite est réservé au développement et ne fonctionne pas dans le site statique compilé.

Instructions spécifiques : [`frontend/README.md`](frontend/README.md) et [`backend/README.md`](backend/README.md). Le dépôt ne fournit pas une configuration automatique pour un hébergeur particulier.

## Vérifier le projet

Depuis la racine :

```bash
npm test
npm run build
npm run test:e2e
```

`npm test` vérifie les contrats, imports, exports et parcours serveur/client ; `npm run test:e2e` exécute les parcours dans Chrome avec un fournisseur simulé, **sans utiliser une vraie clé Groq**. Les appels réels dépendent d'une clé et du quota du compte. Consulter les rapports historiques dans `docs/` pour distinguer les deux types de tests.

## Limites à connaître

- Les fichiers importés sont exploités comme du texte : pas d'OCR pour les PDF scannés ni de reproduction exacte des images, graphiques et mises en page Office.
- Le contrôle de cohérence porte sur le contenu fourni, pas sur une recherche ou une vérification de faits externes. Relire les propositions avant acceptation.
- Les données SQLite ne sont pas chiffrées par l'application. Ce dépôt est une **démonstration du défi**, pas une plateforme auditée pour l'hébergement de documents sensibles.
