# 01 — Architecture logicielle

## 1. Vue d'ensemble

DocAgent adopte une architecture **client-serveur classique**, composée d'une **single-page application (SPA) React** et d'une **API REST Express**. Le dépôt est un **monorepo npm workspaces** qui regroupe le frontend, le backend et des contrats partagés.

Le style architectural réel est une **architecture en couches pragmatique**, et non un MVC, une architecture hexagonale ou une Clean Architecture formalisés :

- pas de couche « repository » ni d'ORM ;
- pas d'injection de dépendances ;
- les routes Express, la validation et l'orchestration cohabitent dans `backend/index.ts` ;
- le frontend est concentré dans un composant principal, avec un composant de rendu extrait.

Cette simplicité est adaptée à un prototype de défi, mais elle constitue la principale dette structurelle du projet.

```mermaid
flowchart TB
  subgraph Navigateur
    UI[Interface React]
    API[Client HTTP api.ts]
  end

  subgraph Serveur
    EX[Express]
    MW[Middlewares sécurité / session]
    RT[Routes et orchestration]
    AG[agents.ts]
    DB[(SQLite)]
    IMP[imports.ts → sous-processus]
    EXP[export.ts]
  end

  subgraph Externe
    GROQ[API Groq]
  end

  UI --> API
  API -->|fetch same-origin| EX
  EX --> MW --> RT
  RT --> DB
  RT --> AG --> GROQ
  RT --> IMP
  RT --> EXP
```

## 2. Organisation du monorepo

```text
DocAgent/
├── frontend/                 # SPA React + Vite
│   ├── src/
│   │   ├── DocAgent.tsx      # composant principal (état, workflows)
│   │   ├── RunResult.tsx     # rendu des résultats IA
│   │   ├── api.ts            # client HTTP typé
│   │   ├── i18n.ts           # traductions fr/en/ar
│   │   ├── document-title.ts # génération de titre
│   │   ├── style.css         # design n° 4
│   │   └── *.test.ts
│   ├── examples/             # documents fictifs fr/en/ar
│   └── vite.config.ts
├── backend/                  # API Express + IA + fichiers
│   ├── index.ts              # application HTTP complète
│   ├── db.ts                 # schéma SQLite et connexion
│   ├── env.ts                # chargement de backend/.env
│   ├── agents.ts             # orchestration Groq
│   ├── prompts.ts            # prompts système par action
│   ├── text.ts               # contrats Zod et validation
│   ├── extract.ts            # extraction multi-format
│   ├── imports.ts            # isolation des imports
│   ├── import-worker.ts      # processus d'extraction
│   ├── archive.ts            # validation ZIP
│   ├── office.ts             # OOXML / OLE / tableurs
│   ├── markup.ts             # XML / HTML / encodages
│   ├── docx-markdown.ts      # DOCX → Markdown
│   ├── export.ts             # génération des 16 formats
│   ├── fixtures.ts           # réponses simulées
│   ├── live-groq.ts          # tests réseau réels
│   └── *.test.ts
├── shared/                   # types, formats, rapports, texte
├── scripts/e2e-servers.ts    # orchestration des tests navigateur
├── e2e/docagent.spec.ts      # scénarios Playwright
├── docs/                     # rapports existants (ne pas écraser)
├── documentation/            # la présente documentation
├── package.json              # scripts et workspaces
├── playwright.config.ts
├── README.md
├── PLAN.md
└── defi.md
```

### Workspaces et partage de code

Le `package.json` racine déclare deux workspaces : `frontend` et `backend`. Le dossier `shared/` **n'est pas un workspace** : il est inclus directement dans les compilations TypeScript et importé par chemins relatifs (`../shared/types.js`, `../../shared/types`).

Conséquences :

- un seul `package-lock.json` à la racine ;
- `npm install` depuis la racine installe les dépendances des deux workspaces ;
- `shared/` doit rester compatible avec les deux environnements (pas d'API Node ou DOM spécifiques) ;
- les imports TypeScript du backend utilisent l'extension `.js`, cohérente avec la compilation ESM et `tsx`.

## 3. Rôles des trois zones

| Zone | Responsabilités | Ne fait pas |
| --- | --- | --- |
| `frontend/` | Affichage, état de l'interface, saisie, sélection, appels HTTP, i18n, export JSON local, presse-papiers, aperçu PDF | Accès direct à SQLite, appels Groq, extraction de fichiers |
| `backend/` | Authentification, autorisation par propriétaire, persistance, orchestration IA, imports/exports, limitation de débit | Rendu de l'interface, stockage du cookie côté client |
| `shared/` | Types du domaine, listes de formats, limites, génération Markdown des rapports, recherche d'occurrence unique | Effets de bord, accès réseau, accès base |

Le backend **ne s'exécute jamais dans le navigateur**. Aucune variable Groq n'est injectée dans le bundle : `vite.config.ts` ne lit que `PORT` depuis `backend/.env`, et le commentaire du fichier le précise explicitement.

## 4. Couches du backend

| Couche | Fichiers | Rôle |
| --- | --- | --- |
| HTTP / routage | `backend/index.ts` | Déclaration des routes, statuts, en-têtes, service statique |
| Middlewares | `backend/index.ts` | Helmet, JSON, cookies, rate limiting, contrôle d'origine, session |
| Validation | `backend/index.ts`, `backend/text.ts` | Schémas Zod des requêtes et des résultats IA |
| Orchestration métier | `backend/agents.ts`, `backend/extract.ts`, `backend/export.ts` | Pipeline IA, extraction, génération de fichiers |
| Accès aux données | `backend/db.ts` | SQL brut via `node:sqlite` |
| Contrats partagés | `shared/types.ts`, `shared/formats.ts`, `shared/reports.ts`, `shared/text.ts` | Types, limites, formatage |

Il n'existe pas de séparation physique entre contrôleurs, services et repositories. `backend/index.ts` joue à la fois le rôle de routeur, de contrôleur, de validateur et d'orchestrateur. Les fonctions métier sont néanmoins identifiables dans des modules dédiés.

## 5. Flux d'une requête HTTP

Exemple en développement : chargement de la liste des documents.

```mermaid
sequenceDiagram
  participant N as Navigateur
  participant V as Vite (développement)
  participant E as Express
  participant M as Middlewares
  participant D as SQLite

  N->>V: GET /api/documents (cookie)
  V->>E: proxy /api
  E->>M: helmet, rate-limit, origine, cookie
  M->>M: session valide ?
  alt session absente
    M-->>N: 401 JSON
  else session valide
    M->>D: SELECT ... WHERE user_id = ?
    D-->>M: lignes
    M-->>N: 200 JSON
  end
```

En production, Express sert le frontend et l'API : le navigateur appelle directement Express, sans proxy Vite.

Ordre réel des middlewares dans `backend/index.ts` :

1. `helmet()` ;
2. `express.json({ limit: '1mb' })` ;
3. `cookieParser()` ;
4. limitation globale `/api` : 120 requêtes/minute ;
5. route publique `GET /api/health` ;
6. `Cache-Control: no-store` sur `/api` et contrôle d'origine sur les méthodes d'écriture ;
7. routes `POST /api/auth/register` et `/login` avec limitation d'authentification ;
8. middleware de session sur `/api` ;
9. routes authentifiées (documents, IA, import, export) ;
10. 404 API ;
11. service statique du frontend si `frontend/dist` existe ;
12. gestionnaire d'erreurs central.

Le détail est documenté dans [02-backend.md](02-backend.md) et [05-api.md](05-api.md).

## 6. Communication frontend ↔ backend

- **Transport** : HTTP/JSON en même origine.
- **Authentification** : cookie `docagent_session`, `HttpOnly`, `SameSite=strict`, `Secure` en production.
- **Développement** : Vite expose le frontend sur `5173` et transmet `/api` à `http://127.0.0.1:${PORT}`. En cas de backend absent, le proxy renvoie un JSON 503 avec le code `BACKEND_UNREACHABLE`.
- **Production** : Express sert `frontend/dist` et renvoie `index.html` pour les routes SPA.
- **Import** : `multipart/form-data`, champ `file`.
- **Export** : réponse binaire avec `Content-Disposition`, `X-DocAgent-Format` et `X-DocAgent-Converted`.
- **Pas de CORS** : aucune dépendance `cors` n'est utilisée. L'intégration doit se faire en même origine, via le proxy Vite en développement ou le service statique Express en production.
- **Contrôle d'origine** : toute méthode autre que `GET`, `HEAD` ou `OPTIONS` doit porter un en-tête `Origin` figurant dans `APP_ORIGIN`.

## 7. Flux de données principal

```mermaid
flowchart LR
  A[Saisie ou import] --> B[(documents)]
  B --> C[Action IA]
  C --> D[(runs)]
  C --> E[Proposition affichée]
  E -->|Accepter| F[Texte courant modifié]
  F -->|Enregistrer| B
  B --> G[(versions)]
  F --> H[Export]
  D --> I[Export du résultat]
```

- Le **document courant** est stocké dans `documents` (une ligne par document).
- Chaque sauvegarde crée un **snapshot** dans `versions`.
- Chaque action IA crée une ligne dans `runs`, liée à la version du document au moment de l'analyse.
- Les suggestions ne modifient jamais la base : elles sont appliquées dans l'état React après acceptation, puis persistées par un `PUT`.
- Les résultats IA ne sont pas des documents : ils sont exportables séparément.

## 8. Architecture de l'interface

Le frontend ne comporte **ni routeur, ni gestionnaire d'état externe, ni framework CSS**. Il s'appuie sur :

- un composant principal `DocAgent.tsx` (633 lignes) qui porte l'état et les workflows ;
- un composant de présentation `RunResult.tsx` (78 lignes) ;
- des utilitaires (`api.ts`, `document-title.ts`, `i18n.ts`) ;
- une feuille de style unique `style.css` ;
- des polices empaquetées localement via `@fontsource` dans `main.tsx`.

L'application tient dans une seule page : écran d'authentification, espace documentaire, éditeur et panneau assistant. Les « onglets » et la modale d'historique sont des états locaux, pas des routes.

## 9. Cohérence entre architecture et énoncé

| Attente de l'énoncé | Réalisation architecturale |
| --- | --- |
| Frontend/backend séparés | Deux workspaces, communication HTTP uniquement |
| Architecture multi-agents encouragée | Cinq fonctions spécialisées + chat, même modèle Groq, prompts distincts |
| Validation humaine | Suggestions et rapports non appliqués avant acceptation |
| Intégration dans un projet hôte | Composant React avec prop `apiBase`, backend séparé à proxyfier |
| Persistance | SQLite local, sans serveur externe |
| Multi-utilisateurs | Comptes et isolation par `user_id` |

## 10. Écarts avec `PLAN.md`

`PLAN.md` est un document de cadrage historique. Certaines de ses hypothèses ne décrivent plus l'implémentation actuelle :

| `PLAN.md` | Implémentation actuelle |
| --- | --- |
| Tailwind CSS | CSS maison dans `frontend/src/style.css` |
| Bibliothèque de diff | Aucune dépendance de diff ; comparaison avant/après par affichage `del`/`ins` |
| Imports limités à TXT, PDF texte et DOCX | 16 extensions |
| Exports limités à TXT, Markdown et JSON | 16 formats serveur + JSON client |
| Design non précisé | Design n° 4 fixe, sans sélecteur |

Le [`../README.md`](../README.md) actuel est plus proche du code que `PLAN.md`.

## 11. Points forts

- Séparation nette entre interface, API, contrats partagés et accès base.
- Validation Zod systématique aux frontières HTTP et IA.
- Pipeline IA explicite, avec contrats par action et vérification des citations.
- Imports isolés dans un sous-processus borné, sans exécution de macros ni de scripts.
- Transactions SQLite pour les créations et mises à jour de documents.
- Client HTTP qui distingue erreurs réseau, proxy, HTML inattendu, 429 et JSON applicatif.
- Aucun secret Groq dans le bundle frontend.
- Tests déterministes couvrant les contrats, les parseurs et les parcours HTTP.

## 12. Limites architecturales

- `backend/index.ts` est monolithique : routes, middlewares, validation et orchestration.
- `frontend/src/DocAgent.tsx` concentre un grand nombre d'états et de workflows.
- Pas de couche repository ni de migrations versionnées.
- Pas d'injection de dépendances : les tests injectent parfois une fonction de complétion, mais l'application câble directement Groq.
- Verrou d'analyse (`running`) et limitations de débit en mémoire : non partagés entre instances.
- `node:sqlite` est expérimental et synchrone.
- Pas de Docker, CI, lint ni formatage automatisé dans le dépôt.
- Aucun mécanisme de reprise ou de file d'attente pour les appels IA longs.
- Le frontend n'a pas de tests de composants ; les tests navigateur couvrent les parcours.

Ces limites sont détaillées dans [08-securite.md](08-securite.md) et [10-developpement-tests.md](10-developpement-tests.md).
