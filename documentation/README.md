# Documentation technique — DocAgent

> Documentation de référence du projet **DocAgent**, destinée aux développeurs, architectes, relecteurs techniques et futurs contributeurs.
>
> Dernière vérification du dépôt : **4 décembre 2026** — branche `main`.

## 1. Présentation

DocAgent est un **assistant documentaire multi-agents avec validation humaine**. Il permet de saisir ou d'importer un document, de le faire analyser par plusieurs fonctions spécialisées, puis de n'appliquer les modifications proposées qu'après acceptation explicite de l'utilisateur.

Le parcours central est le suivant :

**saisir ou importer → analyser → proposer → valider → exporter**

Le projet est le rendu du défi « DocAgent » de la Nuit de l'Info, dont l'énoncé est conservé dans [`../defi.md`](../defi.md). Le plan de cadrage historique est disponible dans [`../PLAN.md`](../PLAN.md). Certaines de ses hypothèses ont évolué ; les écarts sont signalés dans la présente documentation.

## 2. Ce que fait réellement l'application

| Fonction | Action API | Comportement |
| --- | --- | --- |
| Analyser | `analyze` | Sujet, intention, langue, sections existantes et faits clés avec citations |
| Améliorer | `correct` | Suggestions de correction, reformulation ou simplification, sans modifier les faits |
| Vérifier | `verify` | Contradictions, ambiguïtés et informations manquantes, avec extraits justificatifs |
| Structurer | `structure` | Proposition de rapport organisé, soumise à validation comme une suggestion |
| Synthétiser | `summarize` | Vue d'ensemble, points clés, décisions, suites et incertitudes |
| Converser | `chat` | Réponse documentaire avec un contexte limité aux quatre derniers échanges de la même version |
| Simplifier | `simplify` | Action backend disponible, mais **sans bouton dédié** dans l'interface actuelle ; la simplification passe par la consigne de « Améliorer » |

L'application gère également :

- les comptes utilisateurs et les sessions par cookie ;
- l'isolation des documents par utilisateur ;
- l'historique des versions et la restauration sous forme d'une nouvelle version ;
- 16 formats d'import et 16 formats d'export côté serveur, plus un export JSON côté navigateur ;
- les interfaces française, anglaise et arabe avec prise en charge RTL ;
- un design visuel unique (design n° 4), sans sélecteur de thème dans l'interface ;
- des exports Markdown et JSON distincts pour chaque résultat IA.

## 3. Stack technique en un coup d'œil

| Domaine | Technologie | Usage |
| --- | --- | --- |
| Langage | TypeScript `^5.8` | Frontend, backend et code partagé |
| Runtime | Node.js `>=22.13` | Serveur, SQLite natif, sous-processus d'import |
| Frontend | React `^19.1`, Vite `^6.3` | SPA, bundling, proxy de développement |
| Backend | Express `^5.1` | API REST, middlewares, fichiers statiques |
| Base de données | `node:sqlite` | Persistance locale, mode WAL |
| IA | `groq-sdk` `^0.26` | Appels au fournisseur Groq |
| Validation | Zod `^4.6.7` | Contrats HTTP et résultats IA |
| Sécurité | `helmet`, `express-rate-limit`, `bcryptjs` | En-têtes, limitation de débit, mots de passe |
| Fichiers | `multer`, `mammoth`, `pdf-parse`, `xlsx`, `docx`, `pdfkit`, `pptxgenjs`, etc. | Imports et exports documentaires |
| Tests | `node:test` via `tsx`, Playwright | Tests déterministes, navigateur et Groq réel |

Versions déclarées dans les `package.json` ; les versions installées peuvent être plus récentes dans les limites des plages SemVer.

## 4. Architecture en résumé

```mermaid
flowchart LR
  U[Navigateur] -->|HTTP same-origin| F[SPA React + Vite]
  F -->|/api JSON et cookie| B[API Express]
  B --> DB[(SQLite)]
  B --> G[API Groq]
  B -->|sous-processus borné| W[Extraction des imports]
  F -.-> S[shared/]
  B -.-> S
```

Le dépôt est un **monorepo npm workspaces** organisé en trois zones :

- `frontend/` : interface React, client HTTP, traductions, styles, exemples fictifs ;
- `backend/` : API Express, accès SQLite, orchestration IA, imports/exports, tests ;
- `shared/` : types, formats et utilitaires utilisés par les deux côtés.

Le frontend et le backend ne partagent pas de processus : ils communiquent exclusivement par HTTP. En développement, Vite transmet `/api` au backend. En production, Express sert lui-même le build statique du frontend et l'API sur la même origine ; aucun proxy applicatif distinct n'est nécessaire.

## 5. Parcours de lecture recommandé

| Vous êtes… | Commencez par… | Puis… |
| --- | --- | --- |
| Nouveau développeur | Ce README, puis [10-developpement-tests.md](10-developpement-tests.md) | [01-architecture.md](01-architecture.md) |
| Développeur backend | [02-backend.md](02-backend.md) | [05-api.md](05-api.md), [04-base-de-donnees.md](04-base-de-donnees.md) |
| Développeur frontend | [03-frontend.md](03-frontend.md) | [09-workflows.md](09-workflows.md) |
| Architecte / relecteur | [01-architecture.md](01-architecture.md) | [08-securite.md](08-securite.md), [06-pipeline-ia.md](06-pipeline-ia.md) |
| Intégrateur | [05-api.md](05-api.md) | [07-imports-exports.md](07-imports-exports.md), [08-securite.md](08-securite.md) |

## 6. Sommaire de la documentation

1. [01-architecture.md](01-architecture.md) — architecture logicielle, organisation du monorepo, flux d'une requête.
2. [02-backend.md](02-backend.md) — modules Express, middlewares, routes, auth, erreurs et accès base.
3. [03-frontend.md](03-frontend.md) — composant React, état, client API, i18n, RTL, accessibilité.
4. [04-base-de-donnees.md](04-base-de-donnees.md) — schéma SQLite, relations, transactions, versionnement.
5. [05-api.md](05-api.md) — référence complète des routes, corps, réponses, statuts et codes d'erreur.
6. [06-pipeline-ia.md](06-pipeline-ia.md) — prompts, contrats JSON, validation, grounding, réparation.
7. [07-imports-exports.md](07-imports-exports.md) — formats, parseurs, limites et génération des fichiers.
8. [08-securite.md](08-securite.md) — protections réellement implémentées et limites identifiées.
9. [09-workflows.md](09-workflows.md) — parcours fonctionnels de bout en bout.
10. [10-developpement-tests.md](10-developpement-tests.md) — installation, scripts, tests, dépannage, limites.

Documents existants à ne pas confondre avec cette documentation :

- [`../README.md`](../README.md) — présentation générale et guide d'utilisation ;
- [`../PLAN.md`](../PLAN.md) — plan de réalisation initial ;
- [`../defi.md`](../defi.md) — énoncé du défi ;
- [`../docs/CONFORMITE_DEFI.md`](../docs/CONFORMITE_DEFI.md) — correspondance avec l'énoncé ;
- [`../docs/VERIFICATION_SITE.md`](../docs/VERIFICATION_SITE.md) — rapport de vérification ;
- [`../docs/GROQ_TESTS.md`](../docs/GROQ_TESTS.md) — résultats des appels Groq réels.

## 7. Démarrage rapide

### Prérequis

- Node.js **22.13 ou supérieur** (nécessaire pour `node:sqlite` et les API utilisées) ;
- npm ;
- une clé Groq et un identifiant de modèle **uniquement pour les actions IA** ;
- Google Chrome installé **uniquement pour les tests e2e** (`channel: "chrome"`).

### Installation

Depuis la racine du dépôt :

```bash
npm install
cp backend/.env.example backend/.env
```

Renseigner ensuite les **noms** de variables suivants dans `backend/.env`, sans jamais versionner leurs valeurs :

```dotenv
GROQ_API_KEY=
GROQ_MODEL=
```

Les autres variables ont des valeurs par défaut utilisables en local : `PORT=3001`, `APP_ORIGIN=http://localhost:5173,http://127.0.0.1:5173`, `DATABASE_PATH=./data/docagent.sqlite`, `NODE_ENV=development`.

### Lancement en développement

```bash
npm run dev
```

- Frontend : <http://127.0.0.1:5173>
- Backend : `http://127.0.0.1:3001`
- Santé : `GET /api/health` renvoie `{"status":"ok","groqConfigured":true|false}` sans révéler la clé.

Sans clé Groq, les comptes, imports, versions et exports fonctionnent ; les actions IA renvoient une erreur explicite `GROQ_CONFIG` (HTTP 503).

### Production

```bash
npm run build
npm start
```

`npm run build` vérifie TypeScript et construit `frontend/dist/`. `npm start` lance Express, qui sert ce dossier s'il existe. Définir alors `NODE_ENV=production`, une origine HTTPS exacte dans `APP_ORIGIN` et un reverse proxy TLS.

## 8. Points à connaître avant de contribuer

- **Mode Plan / documentation** : cette documentation est descriptive. Elle ne constitue pas une demande de refactor.
- **Design fixe** : l'interface utilise le design n° 4. Il n'existe plus de sélecteur de thème ni de commande `/n` dans le code actuel.
- **`simplify`** : l'action existe côté backend et dans les prompts, mais l'interface ne l'expose pas comme bouton. La simplification se demande via la consigne de « Améliorer » ou via la conversation.
- **Export JSON** : il est généré dans le navigateur, pas par `POST /api/export`. Les 16 autres formats passent par le backend.
- **SQLite expérimental** : `node:sqlite` affiche un avertissement `ExperimentalWarning` au démarrage. C'est attendu avec les versions de Node utilisées.
- **Pas de Docker, CI, ESLint ni Prettier** dans le dépôt actuel.
- **Pas de RAG, pas d'OCR, pas de recherche externe** : la vérification porte sur la cohérence interne du document.
- **Validation humaine** : aucune suggestion IA n'est appliquée automatiquement.

## 9. État de vérification au 4 décembre 2026

| Vérification | Résultat |
| --- | --- |
| `npm test` | 33 tests backend + 7 tests frontend réussis |
| `tsc --noEmit` (backend et frontend) | Réussi |
| `npm run build` | Documenté et vérifié lors des campagnes précédentes ; non rejoué ici pour ne pas créer d'artefacts |
| `npm run test:e2e` | Non rejoué dans cet environnement : Chrome absent et `node_modules` antérieur à l'ajout des polices `@fontsource`. Le rapport [`../docs/VERIFICATION_SITE.md`](../docs/VERIFICATION_SITE.md) atteste 10 scénarios réussis lors de la campagne du 3 décembre 2026 |
| `npm run test:groq` | Non rejoué : consomme un quota réel et nécessite une clé. Résultats dans [`../docs/GROQ_TESTS.md`](../docs/GROQ_TESTS.md) |

Les tests déterministes ne prouvent pas la qualité sémantique d'un modèle distant. Les appels Groq réels restent à relire humainement.
