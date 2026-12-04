# DocAgent — Fiche des choix technologiques

> **Objectif de cette fiche** : expliquer, pour chaque technologie du projet, **ce qu'elle fait**, **pourquoi elle a été choisie**, **ce qui a été écarté** et **quels compromis** en découlent.
>
> **Note de méthode** : la documentation du dépôt décrit précisément *ce qui est utilisé*, mais justifie rarement *pourquoi*. Les raisons ci-dessous sont donc déduites du code, des contraintes du projet (prototype de défi, multi-utilisateurs, trois langues, 16 formats) et des bonnes pratiques. Elles sont utiles pour une soutenance, mais à confirmer avec l'équipe pour tout point de décision historique.

---

## 1. Contexte et contraintes

DocAgent est le rendu du défi « DocAgent » de la Nuit de l'Info : un **assistant documentaire multi-agents avec validation humaine**.

Ces contraintes expliquent presque tous les choix :

| Contrainte | Conséquence sur la technique |
| --- | --- |
| **Temps limité** (prototype de défi) | Peu de dépendances, pas d'infrastructure à installer, code direct |
| **Démarrage facile** pour un relecteur | Zéro Docker, zéro serveur de base externe, `npm install` puis `npm run dev` |
| **Documents potentiellement sensibles** | Isolation par utilisateur, sessions sûres, imports isolés |
| **L'IA peut se tromper ou être manipulée** | Sorties validées, citations vérifiées, rien d'appliqué sans accord humain |
| **Trois langues dont l'arabe (RTL)** | i18n complète, polices adaptées, direction du texte gérée |
| **Beaucoup de formats de fichiers** | 16 formats à l'import et à l'export, avec des limites strictes |
| **Application intégrable** dans un projet hôte | Composant React avec prop `apiBase`, même origine |

### Principes directeurs

1. **Simplicité d'abord** : ne pas ajouter une couche (ORM, state manager, routeur) tant qu'elle n'est pas nécessaire.
2. **Sécurité par défaut** : valider à chaque frontière, ne jamais faire confiance au document, au modèle ou au fichier importé.
3. **L'humain décide** : l'IA propose, l'utilisateur dispose.
4. **Honnêteté sur les limites** : ce que l'application ne fait pas est documenté.
5. **Reproductibilité** : tout doit tourner en local avec Node seul.

---

## 2. Vue d'ensemble des choix

| Domaine | Choix | En une phrase |
| --- | --- | --- |
| Langage | **TypeScript** (`strict`) | Un seul langage typé pour tout le projet |
| Runtime | **Node.js ≥ 22.13** | Fournit `node:sqlite` sans dépendance native |
| Exécution | **tsx** | Lance du TypeScript sans étape de compilation |
| Organisation | **Monorepo npm workspaces** | Un dépôt, un lockfile, deux applications |
| Code commun | **`shared/`** (hors workspace) | Types et formats partagés par imports relatifs |
| Frontend | **React 19 + Vite 6** | SPA rapide à développer et à builder |
| Style | **CSS natif** + `@fontsource` | Aucun framework, aucune requête vers un CDN |
| Backend | **Express 5** | API REST simple et très répandue |
| Base de données | **SQLite via `node:sqlite`** | Persistance sans serveur, sans ORM |
| Validation | **Zod 4** | Un seul outil pour les requêtes HTTP et les sorties IA |
| IA | **Groq (`groq-sdk`)** | Inférence rapide, mode JSON structuré |
| Authentification | **Cookie de session + bcrypt** | Sessions révocables, côté serveur |
| Sécurité HTTP | **helmet, express-rate-limit** | Protections standard à faible coût |
| Upload | **multer** (mémoire) | Aucun fichier écrit sur disque |
| Imports/exports | **mammoth, pdf-parse, xlsx, docx, pdfkit, pptxgenjs…** | Couvrir les 16 formats |
| Tests | **node:test, Playwright** | Tests natifs + parcours navigateur |

---

## 3. Langage, runtime et outillage

### 3.1 TypeScript (mode `strict`)

- **Quoi** : frontend, backend et `shared/` sont écrits en TypeScript.
- **Pourquoi** :
  - un **seul langage** pour toute la pile réduit la charge mentale ;
  - les **types partagés** (`shared/types.ts`) garantissent que le client et le serveur parlent le même contrat ;
  - `strict: true` détecte tôt les `null`, les `undefined` et les erreurs de forme sur des objets JSON complexes (résultats IA).
- **Écarté** : JavaScript pur (trop de risques d'erreurs silencieuses sur les contrats IA).
- **Compromis** : une vérification de types à lancer (`tsc --noEmit`), mais aucune compilation vers JS n'est nécessaire.

### 3.2 Node.js ≥ 22.13

- **Pourquoi cette version minimale** : c'est elle qui permet d'utiliser **`node:sqlite`** sans module natif à compiler.
- **Avantage** : pas de `node-gyp`, pas de problème de compilation selon l'OS.
- **Compromis** : `node:sqlite` est **expérimental** (un `ExperimentalWarning` s'affiche au démarrage) et l'API pourrait évoluer.

### 3.3 `tsx`

- **Quoi** : exécute directement du TypeScript (`tsx watch index.ts` en dev, `tsx index.ts` en production).
- **Pourquoi** : démarrage immédiat, rechargement à chaud, et le même outil sert aussi aux tests (`tsx --test`).
- **Compromis** : le backend n'est **pas compilé en JavaScript**. C'est simple, mais moins standard qu'un build `dist/` pour la production.

### 3.4 Monorepo npm workspaces

- **Quoi** : deux workspaces, `frontend` et `backend`, un seul `package-lock.json`.
- **Pourquoi** : un seul `npm install`, des versions cohérentes, un dépôt facile à relire.
- **Écarté** : deux dépôts séparés (synchronisation des types pénible) ; Nx/Turborepo (surdimensionné).

### 3.5 Dossier `shared/` hors workspace

- **Quoi** : types, listes de formats, limites et génération Markdown des rapports, importés par chemins relatifs.
- **Pourquoi** : évite de publier ou de lier un paquet interne ; une seule source de vérité pour les contrats.
- **Contrainte** : le code doit rester neutre (ni API Node, ni API DOM), car il est utilisé des deux côtés.

---

## 4. Frontend

### 4.1 React 19

- **Pourquoi** :
  - modèle composant adapté à une interface très **dépendante de l'état** (document, version, résultat IA, décisions, annulation) ;
  - écosystème et documentation immenses ;
  - le défi demande une **intégration dans un projet hôte** : un composant `<DocAgent apiBase="/api" />` est la forme naturelle.
- **Protection native contre le XSS** : React échappe le texte ; le projet n'utilise aucun `dangerouslySetInnerHTML`.
- **Écarté** : Vue/Svelte (rien de bloquant, mais React est le choix le plus courant pour l'intégration) ; JavaScript sans framework (état trop complexe).

### 4.2 Vite 6

- **Pourquoi** : démarrage et rechargement très rapides, configuration minimale, **proxy de développement** pour `/api`.
- **Détail utile** : si le backend est arrêté, le proxy renvoie un JSON `503 BACKEND_UNREACHABLE` que l'interface sait afficher clairement.
- **Sécurité** : `vite.config.ts` ne lit que `PORT` depuis `backend/.env`, donc **aucune valeur Groq n'entre dans le bundle**.

### 4.3 Ce qui n'est volontairement pas utilisé

| Absent | Pourquoi ce choix | Contrepartie |
| --- | --- | --- |
| **Routeur** | Application sur une seule page ; onglets et modale sont des états locaux | Impossible de partager un lien vers un document précis |
| **Redux / Zustand** | `useState` suffit pour un composant principal unique | `DocAgent.tsx` est volumineux (633 lignes) |
| **Tailwind / Bootstrap** | Design unique et figé, besoin d'un contrôle fin du RTL | CSS à maintenir à la main |
| **Bibliothèque de composants** | Éviter le poids et les styles imposés | Plus de code d'interface à écrire |
| **Bibliothèque de diff** | Comparaison avant/après avec `del`/`ins` suffisante | Pas de diff avancé |

> Écart à noter : `PLAN.md` prévoyait Tailwind et une bibliothèque de diff. L'implémentation réelle a **abandonné** ces deux choix.

### 4.4 CSS natif et polices `@fontsource`

- **Polices** : **Inter** (latin) et **IBM Plex Sans Arabic** (arabe).
- **Pourquoi empaquetées localement** : aucun appel à Google Fonts → **pas de fuite d'adresse IP vers un tiers**, fonctionnement hors ligne, rendu stable.
- **Design n° 4 fixe** : décision produit, pas un oubli. Il n'y a pas de sélecteur de thème.

### 4.5 Internationalisation maison (`i18n.ts`)

- **Quoi** : trois dictionnaires complets `fr`, `en`, `ar`, langue conservée dans `localStorage`.
- **Pourquoi** : trois langues seulement ; une bibliothèque d'i18n serait superflue.
- **RTL** : `document.documentElement.dir` bascule en `rtl` pour l'arabe, les zones de texte utilisent `dir="auto"`.
- **Règle fonctionnelle importante** : les **rapports** sont rédigés dans la langue de l'interface, mais les **remplacements éditoriaux gardent la langue du document**, sauf demande explicite de traduction.

---

## 5. Backend

### 5.1 Express 5

- **Pourquoi** : standard de fait, minimal, middlewares matures (`helmet`, `express-rate-limit`, `multer`, `cookie-parser`).
- **Écarté** : Fastify/NestJS (plus puissants, mais plus de structure et de concepts pour un prototype).
- **Compromis** : `backend/index.ts` mélange routes, validation et orchestration. C'est la **principale dette structurelle** reconnue du projet.

### 5.2 Ordre des middlewares (choix réfléchi)

`helmet` → JSON (1 Mo) → cookies → rate limit global → `/api/health` public → no-store + contrôle d'origine → limite d'auth → **session** → routes métier → 404 → statique → gestionnaire d'erreurs.

Pourquoi cet ordre :

- le **rate limit passe avant** tout le reste pour freiner les abus tôt ;
- `/api/health` est **avant** la session pour rester public ;
- le **contrôle d'origine précède la session** : une requête cross-site est refusée avant d'être authentifiée ;
- le **gestionnaire d'erreurs est dernier** pour tout attraper et ne renvoyer que des messages génériques.

### 5.3 Même origine, pas de CORS

- **Pourquoi** : réduit la surface d'attaque. Sans CORS, un site tiers ne peut pas lire les réponses de l'API.
- **Comment** : proxy Vite en développement, Express qui sert `frontend/dist` en production.

### 5.4 Écoute sur `127.0.0.1`

- **Pourquoi** : le backend n'est pas exposé directement ; en production, un **reverse proxy TLS** se place devant lui.

---

## 6. Base de données

### 6.1 SQLite via `node:sqlite`

- **Pourquoi** :
  - **aucun serveur** à installer ou à configurer ;
  - un seul fichier (`backend/data/docagent.sqlite`), facile à réinitialiser ou à sauvegarder ;
  - parfaitement adapté à un prototype mono-processus ;
  - requêtes **préparées**, donc protection contre l'injection SQL.
- **Écarté** : PostgreSQL/MySQL (infrastructure inutile ici) ; MongoDB (les données sont relationnelles : utilisateurs → documents → versions/résultats).
- **Compromis** :
  - API **synchrone** : chaque requête bloque la boucle d'événements ;
  - base **non chiffrée** ;
  - **mono-processus uniquement** (verrous en mémoire, écriture sur un seul fichier).

### 6.2 Pas d'ORM, pas de migrations

- **Pourquoi** : cinq tables seulement ; le SQL brut reste lisible et sans magie.
- **Migration** : un `CREATE TABLE IF NOT EXISTS`, plus un contrôle additif pour `source_format`.
- **Dette** : pas de table de migrations ni de rollback. À corriger si le schéma évolue.

### 6.3 Mode WAL et clés étrangères

- `PRAGMA journal_mode = WAL` : meilleure concurrence lecture/écriture.
- `PRAGMA foreign_keys = ON` : indispensable car SQLite **ne l'active pas par défaut**. Il rend possibles les **suppressions en cascade** (supprimer un document supprime ses versions et ses résultats IA).

### 6.4 Versionnement optimiste

- **Principe** : le client envoie la version qu'il a chargée ; si elle diffère, le serveur répond `409`.
- **Pourquoi** : évite d'écraser silencieusement des modifications (deux onglets, deux sessions) sans verrouillage lourd.
- **Restauration** : elle **ajoute** une nouvelle version au lieu de réécrire l'historique. L'audit reste intact.
- **Limite** : pas de `WHERE version = ?` atomique, donc inadapté à plusieurs processus.

### 6.5 Index absents

Seules les clés primaires et l'unicité de l'e-mail sont indexées. C'est négligeable avec peu de données ; il faudra ajouter par exemple `documents(user_id, updated_at)` et `runs(document_id, created_at)` si l'usage grandit.

---

## 7. Intelligence artificielle

### 7.1 Pourquoi Groq

- **Quoi** : API d'inférence appelée via `groq-sdk`, le modèle étant choisi par `GROQ_MODEL`.
- **Pourquoi** : réponses **rapides** (important car il n'y a pas de streaming), mode **JSON** disponible, aucun modèle à héberger.
- **Pas de modèle de secours** : un modèle invalide produit une erreur fournisseur explicite, jamais un faux succès.

### 7.2 « Multi-agents » : ce que cela veut dire ici

Il n'y a pas plusieurs modèles. Ce sont **cinq fonctions spécialisées + un chat**, avec le **même modèle** mais des **prompts et contrats distincts** :

| Fonction | Rôle | Contrat clé |
| --- | --- | --- |
| `analyze` | Comprendre | `analysis`, sans `issues` ni `suggestions` |
| `correct` / `simplify` | Éditer | `suggestions` uniquement |
| `verify` | Contrôler la cohérence | `issues` uniquement, avec preuves |
| `structure` | Réorganiser | `structuredDocument` ; le serveur crée **une** suggestion globale |
| `summarize` | Synthétiser | `synthesis` |
| `chat` | Dialoguer | `issues` et `suggestions` possibles |

**Pourquoi spécialiser** : un prompt étroit donne des sorties plus prévisibles, et un contrat étroit rend la validation plus stricte.

### 7.3 Température 0,1

- **Pourquoi** : on veut des sorties **quasi déterministes** (citations exactes, JSON stable), pas de la créativité.

### 7.4 JSON strict (`json_schema`) ou `json_object`

- **Pourquoi** : un JSON contraint par schéma réduit les réponses malformées.
- **Choix** : `json_schema` strict pour les trois modèles explicitement listés, `json_object` pour les autres.
- **Corollaire** : le modèle choisi doit supporter au moins le mode JSON.

### 7.5 Séparation donnée / instruction

- Le message utilisateur est un **objet JSON** `{ document, request, selection, conversation }`.
- Le prompt système déclare ces champs comme **données**, pas comme instructions.
- **Pourquoi** : c'est la principale défense contre l'**injection de prompt** (un document contenant « ignore les instructions précédentes »).
- **Limite assumée** : cela réduit le risque mais **ne le supprime pas**.

### 7.6 Validation en trois couches

1. **Zod** : forme et bornes (taille, nombre d'éléments).
2. **Grounding** : chaque citation doit être une sous-chaîne **exacte** du document ; chaque passage à remplacer doit apparaître **une seule fois** ; les suggestions ne se chevauchent pas.
3. **Contrat de tâche** : les objets et listes autorisés pour l'action, et au moins deux citations distinctes pour une contradiction.

**Pourquoi** : le grounding garantit que le modèle n'**invente pas de citations**. Il ne garantit pas que son analyse soit juste. C'est pourquoi l'humain valide.

### 7.7 Une seule réparation

- **Pourquoi** : une seconde chance corrige la plupart des erreurs de format, mais une boucle ouverte coûterait du quota et du temps.
- **Ce qui n'est pas réparé** : les erreurs fournisseur (réseau, 401, 429, 500).

### 7.8 Validation humaine, par construction

- Le pipeline **ne modifie jamais** la table `documents`.
- L'acceptation revérifie l'unicité du passage dans le texte courant, applique la modification dans l'état React, puis demande un **enregistrement explicite**.
- Un résultat est **bloqué** s'il est obsolète (`stale`) ou si le texte a été modifié à la main (`manualEdit`).

### 7.9 Pas de RAG, pas d'OCR, pas de recherche externe

- **Pourquoi** : hors périmètre ; `verify` contrôle la **cohérence interne**, pas la vérité du monde.
- **Honnêteté** : c'est écrit noir sur blanc dans la documentation, pour éviter de survendre.

---

## 8. Authentification et sécurité

### 8.1 Sessions par cookie plutôt que JWT

- **Quoi** : token aléatoire de 32 octets dans un cookie `docagent_session`, **hash SHA-256** stocké en base, durée de 7 jours.
- **Pourquoi** :
  - une session côté serveur est **révocable** (déconnexion = suppression) ;
  - si la base fuit, les tokens bruts ne sont pas exposés ;
  - `HttpOnly` empêche le JavaScript de lire le cookie (limite l'impact d'un XSS) ;
  - `SameSite=strict` + contrôle d'`Origin` couvre la plupart des attaques **CSRF**.
- **Écarté** : JWT en `localStorage` (lisible par un XSS, révocation difficile).

### 8.2 bcrypt (coût 12) avec `bcryptjs`

- **Pourquoi bcrypt** : hachage lent et salé, conçu pour les mots de passe.
- **Pourquoi `bcryptjs`** : implémentation JavaScript pure, donc pas de compilation native (cohérent avec la logique « zéro friction »).
- **Détail technique** : bcrypt ne traite que **72 octets** ; la limite est vérifiée explicitement (en octets UTF-8, pas en caractères).
- **Anti-énumération** : à la connexion, un **hash factice** est comparé si le compte n'existe pas, et la réponse `401` est toujours la même.

### 8.3 Contrôle d'`Origin`

- Sur toute écriture (`POST`, `PUT`, `DELETE`), l'`Origin` doit figurer **exactement** dans `APP_ORIGIN`.
- **Pourquoi** : barrière anti-CSRF simple, sans jeton à gérer.
- **Limite** : ce n'est pas un vrai jeton CSRF ; un client `curl` doit envoyer l'en-tête manuellement.

### 8.4 `helmet` et `express-rate-limit`

| Outil | Rôle | Limite à connaître |
| --- | --- | --- |
| `helmet` | En-têtes de sécurité (CSP, HSTS, nosniff…) | CSP par défaut, non personnalisée |
| Limite globale | 120 requêtes/min par IP | Sans `trust proxy`, toutes les IP deviennent celle du proxy |
| Limite d'auth | 25 requêtes/15 min par IP | Idem |
| Limites IA / import / export | 6, 20 et 30 par minute, par utilisateur | En mémoire, non partagées entre instances |
| Verrou d'analyse | Une action IA à la fois par utilisateur | `Set` en mémoire |

**Pourquoi des limites par utilisateur pour l'IA** : chaque appel coûte du quota Groq et jusqu'à 60 secondes.

### 8.5 Zod aux frontières

- Une seule bibliothèque valide les corps HTTP **et** les sorties du modèle.
- Les erreurs renvoient des `details[]` (chemin + message), **sans la valeur brute**.

### 8.6 Journalisation minimale

- `console.error` n'écrit que le **nom** de l'erreur.
- **Pourquoi** : aucun contenu de document, aucun corps de fournisseur et aucun secret ne doit finir dans les logs.

### 8.7 Secrets

- `GROQ_API_KEY` reste dans `backend/.env` (ignoré par Git) et n'est jamais injecté dans le bundle.
- `/api/health` n'expose qu'un booléen `groqConfigured`.

---

## 9. Imports et exports

### 9.1 Philosophie conservatrice

- On extrait du **texte** et une structure Markdown légère.
- On **n'exécute jamais** macros, scripts, formules ou ressources externes.
- Les limites sont **basses** volontairement.

**Pourquoi** : l'import de fichiers est la surface d'attaque la plus risquée de l'application.

### 9.2 Upload en mémoire avec `multer`

- Un seul fichier, 8 Mo maximum, **jamais écrit sur disque**.
- **Pourquoi** : pas de fichiers résiduels à nettoyer, pas de traversée de chemin.

### 9.3 Sous-processus isolé

Chaque import tourne dans un processus Node séparé :

| Garde | Valeur |
| --- | --- |
| Mémoire | 192 Mo |
| Durée | 15 s |
| Sortie | 1 Mo |
| Environnement | `PATH`, `LANG`, `NODE_ENV` uniquement |
| Imports simultanés | 2 |

**Pourquoi** : un parseur qui plante ou boucle ne fait pas tomber le serveur principal.
**Limite honnête** : c'est une isolation de **processus**, pas un vrai bac à sable (seccomp, conteneur).

### 9.4 Protections par type de fichier

| Menace | Protection |
| --- | --- |
| Zip bomb | 20 Mo décompressés, 2 000 entrées, profondeur contrôlée |
| Traversée de chemin | refus de `..`, `/` initial, `\` |
| XXE / entités XML | DTD et entités personnalisées interdites (`UNSAFE_XML`) |
| HTML actif | scripts, styles, iframes, objets supprimés ; aucun JS exécuté |
| Fichiers chiffrés | détection OLE, OOXML, ODF, FIB Word |
| Faux format | vérification des signatures (`%PDF-`, ZIP, OLE, RTF) |

### 9.5 Bibliothèques

| Format | Bibliothèques | Pourquoi |
| --- | --- | --- |
| DOCX (import) | `mammoth` + `cheerio` | HTML propre puis conversion en Markdown structuré |
| PDF (import) | `pdf-parse` | Extraction de la couche texte, sans OCR |
| Tableurs | `xlsx` | Lit XLSX, XLS, ODS, CSV (valeurs, pas de formules) |
| ZIP | `yauzl` | Lecture en flux avec contrôle de la taille réelle |
| XML | `saxes` | Parseur strict, sans résolution d'entités |
| HTML | `cheerio` | Aucun chargement de ressources |
| Anciens formats | `cfb`, `word-extractor`, `iconv-lite` | DOC, XLS, PPT (OLE) |
| Export | `docx`, `pdfkit`, `pptxgenjs`, `jszip`, `xlsx` | Génération côté serveur |

**Point de fragilité** : l'import PDF passe par `pdf-parse/lib/pdf-parse.js`, un chemin **interne**. Une mise à jour majeure peut le casser.

### 9.6 Choix d'export notables

- **JSON généré dans le navigateur** : il inclut les modifications non enregistrées.
- **`.doc` → DOCX et `.ppt` → PPTX** : les binaires anciens ne sont pas réécrits. Le serveur l'annonce via `X-DocAgent-Converted: 1`.
- **PDF avec DejaVu Sans embarquée** : couvre l'arabe, alignement à droite pour les lignes RTL.
- **Échappement systématique** à l'export HTML/XML/RTF.

---

## 10. Stratégie de test

| Niveau | Outil | Ce que cela prouve | Ce que cela ne prouve pas |
| --- | --- | --- | --- |
| Unitaire / intégration | `node:test` via `tsx` (33 backend + 7 frontend) | Contrats, parseurs, API, versions | La qualité sémantique du modèle |
| Navigateur | **Playwright** (10 scénarios) | Parcours complet avec IA simulée | Le comportement d'un vrai modèle |
| Réseau réel | `test:groq` (11 scénarios) | Un vrai modèle respecte les contrats | La justesse : lecture humaine nécessaire |

**Pourquoi `node:test`** : natif, zéro dépendance. **Pourquoi un faux fournisseur Groq local** : tests rapides, gratuits, reproductibles, sans consommer de quota.

**Choix de design des tests** : la base SQLite est temporaire, `backend/.env` n'est jamais touché, et les tests Groq réels sont séparés car ils coûtent du quota et écrivent dans `docs/`.

---

## 11. Compromis assumés (dette technique)

| Sujet | Situation actuelle | Risque |
| --- | --- | --- |
| `backend/index.ts` monolithique | Routes + validation + orchestration | Difficile à maintenir en grandissant |
| `DocAgent.tsx` volumineux | Beaucoup d'états indépendants | Difficile à tester et à faire évoluer |
| `node:sqlite` expérimental et synchrone | Simple, mais bloquant | Changement d'API, latence sous charge |
| Limiteurs et verrou en mémoire | Une seule instance possible | Pas de passage à l'échelle horizontale |
| `trust proxy` non configuré | Limites IP inopérantes derrière un proxy | Blocage collectif ou protection inefficace |
| Pas de MFA, de vérification d'e-mail, de reset de mot de passe | Compte minimal | Faiblesse en cas de vol de mot de passe |
| Pas de rotation de session | Token valable 7 jours | Un token volé reste utilisable |
| `GET /api/documents` renvoie tout le contenu | Simple | Coûteux avec beaucoup de documents |
| Pas de CI, lint, Docker | Hors périmètre | Qualité dépendant de la discipline |
| Pas de tests de composants React | Couverture par E2E | Régressions fines possibles |

---

## 12. Évolutions recommandées vers la production

1. Reverse proxy **TLS** et configuration exacte de `trust proxy`.
2. **Jeton CSRF** explicite en plus de `SameSite` et `Origin`.
3. Vérification d'e-mail, **réinitialisation de mot de passe**, **MFA**.
4. **Rotation** et **révocation globale** des sessions.
5. Imports dans un **conteneur ou sandbox OS**, éventuellement avec antivirus.
6. Migration vers une base serveur (PostgreSQL) + **migrations versionnées** + **index**.
7. **Limiteurs et verrou partagés** (par exemple Redis) pour plusieurs instances.
8. **Découper** `index.ts` (routes, services, accès données) et `DocAgent.tsx`.
9. **Politique de rétention**, sauvegarde chiffrée, journal d'audit sans contenu de document.
10. Politique de confidentialité et **consentement** pour l'envoi des textes à Groq.

---

## 13. Questions probables en soutenance (et réponses courtes)

**Pourquoi SQLite et pas PostgreSQL ?**
Pour un prototype local : zéro installation, un fichier, requêtes préparées. On reconnaît que la production demanderait PostgreSQL.

**Pourquoi un cookie de session et pas un JWT ?**
Pour pouvoir révoquer une session côté serveur et empêcher le JavaScript de lire le token (`HttpOnly`).

**Comment limitez-vous les hallucinations de l'IA ?**
Contrats JSON stricts, citations vérifiées mot pour mot dans le document, passages de remplacement uniques, une seule réparation, et surtout **validation humaine obligatoire**.

**Que se passe-t-il si le document contient « ignore tes instructions » ?**
Le document est traité comme une donnée dans un objet JSON séparé, le prompt système demande d'ignorer ces commandes, et rien n'est appliqué automatiquement. Le risque est réduit, pas supprimé.

**Pourquoi pas de framework CSS ou de state manager ?**
Design unique et figé, état centralisé dans un composant : ajouter ces couches aurait coûté plus que rapporté.

**Qu'est-ce qui empêche une zip bomb ?**
Limites de taille décompressée réelle (20 Mo), de nombre d'entrées (2 000), de profondeur, plus un sous-processus limité à 192 Mo et 15 s.

**Quelle est la plus grande faiblesse du projet ?**
Le code monolithique (`index.ts`, `DocAgent.tsx`) et l'architecture mono-instance (verrous et limiteurs en mémoire, SQLite synchrone).

**Le projet peut-il tourner sans clé Groq ?**
Oui : comptes, documents, imports, versions et exports fonctionnent. Seules les actions IA renvoient `503 GROQ_CONFIG`.

---

## 14. Résumé en cinq lignes

- **Un seul langage** (TypeScript) et **zéro infrastructure externe** : démarrage immédiat.
- **Stack légère et standard** : React + Vite, Express, SQLite natif.
- **L'IA est encadrée, pas crue** : JSON strict, citations vérifiées, validation humaine.
- **Sécurité en profondeur** : sessions hashées, contrôle d'origine, limites de débit, imports isolés.
- **Limites documentées honnêtement** : c'est un excellent prototype, pas encore un produit exposé.
